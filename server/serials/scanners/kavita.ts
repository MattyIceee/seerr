import KavitaAPI, {
  KAVITA_BOOK_LIBRARY_TYPE,
  KAVITA_PAGE_SIZE,
  type KavitaSeries,
  type KavitaVolume,
} from '@server/books/api/kavita';
import { kavitaConfigured } from '@server/books/lib/kavitaSettings';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import MediaUnit from '@server/entity/serials/MediaUnit';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { comicsEnabled, mangaEnabled } from '@server/serials/lib/switch';
import { In, IsNull, Not } from 'typeorm';

const LABEL = 'Kavita Serials Scanner';
/** Kavita's number for "no volume" (loose chapters, comic issues) and "no chapter" (a whole volume). */
const KAVITA_NONE = -100000;

export interface SerialUnit {
  kind: 'volume' | 'chapter' | 'issue';
  number: string;
}

export interface SerialToken {
  externalSource: 'mangabaka' | 'comicvine';
  externalId: string;
}

/** Thoth's folder token, `One Piece [mb-377]` or `Absolute Batman (2024) [cv-160294]`, from the series folder. */
export const parseSerialToken = (
  folderPath?: string | null
): SerialToken | undefined => {
  const leaf = folderPath
    ?.replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .at(-1);
  const match = leaf?.match(/\[(mb|cv)-(\d+)\]/i);
  if (!match) {
    return undefined;
  }
  return {
    externalSource: match[1].toLowerCase() === 'mb' ? 'mangabaka' : 'comicvine',
    externalId: match[2],
  };
};

export const serialTokenOf = (
  series: Pick<KavitaSeries, 'folderPath' | 'lowestFolderPath'>
) =>
  parseSerialToken(series.folderPath) ??
  parseSerialToken(series.lowestFolderPath);

const present = (value?: number): value is number =>
  value !== undefined && value !== null && value > 0 && value !== KAVITA_NONE;

const text = (value: number) => String(Number(value.toFixed(2)));

/**
 * The units Kavita holds for a series (design §8.8). Manga and light novels: each numbered volume, plus loose chapters as
 * one `chapter` range row. Comics: each issue (Kavita files issues as chapters).
 */
export const unitsFromVolumes = (
  volumes: KavitaVolume[],
  comic: boolean
): SerialUnit[] => {
  const units = new Map<string, SerialUnit>();
  const loose: number[] = [];
  for (const volume of volumes) {
    const volumeNumber = volume.minNumber ?? Number(volume.name);
    const chapters = (volume.chapters ?? [])
      .filter((chapter) => !chapter.isSpecial)
      .map((chapter) => chapter.minNumber)
      .filter(present);
    if (comic) {
      for (const chapter of chapters) {
        units.set(`issue:${text(chapter)}`, {
          kind: 'issue',
          number: text(chapter),
        });
      }
    } else if (present(volumeNumber)) {
      units.set(`volume:${text(volumeNumber)}`, {
        kind: 'volume',
        number: text(volumeNumber),
      });
    } else {
      loose.push(...chapters);
    }
  }
  if (loose.length > 0) {
    const from = Math.min(...loose);
    const to = Math.max(...loose);
    const number = from === to ? text(from) : `${text(from)}-${text(to)}`;
    units.set('chapter', { kind: 'chapter', number });
  }
  return [...units.values()];
};

export interface KavitaSerialsClients {
  kavita: Pick<KavitaAPI, 'getLibraries' | 'getLibrarySeries' | 'getVolumes'>;
}

/**
 * Reads which volumes and issues of each Thoth series Kavita holds (job `kavita-serials-scan`) into `media_unit`, and
 * marks a requested series Partially Available once any unit is there. Completing requests stays with Thoth's status
 * sync. Series are matched by Thoth's folder token; every non-book Kavita library is read. Uses the Books Kavita
 * connection.
 */
class KavitaSerialsScanner {
  private running = false;
  private cancelled = false;

  public status() {
    return { running: this.running };
  }

  public cancel() {
    this.cancelled = true;
  }

  public async run(clients?: KavitaSerialsClients): Promise<void> {
    const kavitaSettings = getSettings().books.kavita;
    if (
      this.running ||
      (!mangaEnabled() && !comicsEnabled()) ||
      (!clients && !kavitaConfigured(kavitaSettings))
    ) {
      return;
    }
    this.running = true;
    this.cancelled = false;
    const kavita = clients?.kavita ?? new KavitaAPI(kavitaSettings);
    let matched = 0;
    try {
      const media = await getRepository(Media).find({
        where: {
          mediaType: In([MediaType.MANGA, MediaType.COMIC]),
          externalId: Not(IsNull()),
        },
      });
      const byToken = new Map(
        media.map((item) => [`${item.externalSource}:${item.externalId}`, item])
      );
      if (byToken.size === 0) {
        return;
      }
      const libraries = (await kavita.getLibraries()).filter(
        (library) => library.type !== KAVITA_BOOK_LIBRARY_TYPE
      );
      for (const library of libraries) {
        for (let page = 1; !this.cancelled; page++) {
          const series = await kavita.getLibrarySeries(library.id, page);
          for (const item of series) {
            const token = serialTokenOf(item);
            const found =
              token &&
              byToken.get(`${token.externalSource}:${token.externalId}`);
            if (!found) {
              continue;
            }
            const volumes = await kavita.getVolumes(item.id);
            await this.store(
              found,
              unitsFromVolumes(volumes, found.mediaType === MediaType.COMIC)
            );
            matched++;
          }
          if (series.length < KAVITA_PAGE_SIZE) {
            break;
          }
        }
      }
      logger.info(`Kavita serials scan complete: ${matched} series matched`, {
        label: LABEL,
      });
    } catch (error) {
      logger.error('Kavita serials scan failed', {
        label: LABEL,
        errorMessage: error.message,
      });
    } finally {
      this.running = false;
    }
  }

  /** Makes the series' stored units match Kavita's. */
  private async store(media: Media, units: SerialUnit[]) {
    const repository = getRepository(MediaUnit);
    const existing = await repository.find({
      where: { media: { id: media.id } },
    });
    const key = (unit: SerialUnit | MediaUnit) => `${unit.kind}:${unit.number}`;
    const wanted = new Set(units.map(key));
    const stale = existing.filter((row) => !wanted.has(key(row)));
    if (stale.length > 0) {
      await repository.remove(stale);
    }
    const have = new Map(existing.map((row) => [key(row), row]));
    const changed = units.flatMap((unit) => {
      const row = have.get(key(unit));
      if (row?.status === MediaStatus.AVAILABLE) {
        return [];
      }
      return [
        row
          ? Object.assign(row, { status: MediaStatus.AVAILABLE })
          : new MediaUnit({
              media,
              kind: unit.kind,
              number: unit.number,
              status: MediaStatus.AVAILABLE,
            }),
      ];
    });
    if (changed.length > 0) {
      await repository.save(changed);
    }
    if (
      units.length > 0 &&
      media.status !== MediaStatus.AVAILABLE &&
      media.status !== MediaStatus.PARTIALLY_AVAILABLE
    ) {
      media.status = MediaStatus.PARTIALLY_AVAILABLE;
      await getRepository(Media).save(media);
    }
  }
}

export const kavitaSerialsScanner = new KavitaSerialsScanner();

export default KavitaSerialsScanner;
