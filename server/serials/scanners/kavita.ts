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
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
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

/**
 * Thoth's edition folders, `Vagabond (VIZBIG Edition) [mb-377][ed-5521]` (catalog plan §7): their files carry the
 * series' links like Standard's but are numbered in the edition's own volumes, so they never count as Standard units.
 * Edition availability comes from Thoth's request status instead.
 */
export const isEditionFolder = (
  series: Pick<KavitaSeries, 'folderPath' | 'lowestFolderPath'>
) =>
  [series.folderPath, series.lowestFolderPath].some((path) =>
    /\[ed-[\w-]+\]/i.test(
      path?.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? ''
    )
  );

export const serialTokenOf = (
  series: Pick<KavitaSeries, 'folderPath' | 'lowestFolderPath'>
) =>
  parseSerialToken(series.folderPath) ??
  parseSerialToken(series.lowestFolderPath);

/** A MangaBaka or ComicVine series link in the files' ComicInfo `<Web>` (as Thoth and ComicTagger write it). */
export const serialTokenFromLinks = (
  volumes: KavitaVolume[]
): SerialToken | undefined => {
  for (const volume of volumes) {
    for (const chapter of volume.chapters ?? []) {
      for (const link of (chapter.webLinks ?? '').split(',')) {
        const manga = link.match(/mangabaka\.(?:org|dev)\/(?:manga\/)?(\d+)/i);
        if (manga) {
          return { externalSource: 'mangabaka', externalId: manga[1] };
        }
        const comic = link.match(
          /comicvine\.gamespot\.com\/[^/]+\/4050-(\d+)/i
        );
        if (comic) {
          return { externalSource: 'comicvine', externalId: comic[1] };
        }
      }
    }
  }
  return undefined;
};

/** Numbers compared as Kavita's units spell them (`10.5`, `1`). */
const unitNumber = (value: number | string) => {
  const number = Number(value);
  return Number.isFinite(number) ? text(number) : String(value);
};

/**
 * Whether Kavita holds every released unit (design §8.8): manga, each volume in scriptorium's volume map; comics, each
 * issue in its issue list. `undefined` when it cannot be told (a manga with no volumes yet, or scriptorium failed).
 */
export const holdsEverything = async (
  media: Pick<Media, 'mediaType' | 'externalId'>,
  units: SerialUnit[],
  scriptorium: Pick<SerialsClient, 'getMangaVolumes' | 'getComicIssues'>
): Promise<boolean | undefined> => {
  const id = Number(media.externalId);
  const have = (kind: SerialUnit['kind']) =>
    new Set(
      units.filter((unit) => unit.kind === kind).map((unit) => unit.number)
    );
  if (media.mediaType === MediaType.COMIC) {
    const issues = (await scriptorium.getComicIssues(id))?.issues ?? [];
    if (issues.length === 0) {
      return undefined;
    }
    const held = have('issue');
    return issues.every((issue) => held.has(unitNumber(issue.number)));
  }
  const map = await scriptorium.getMangaVolumes(id);
  if (!map || map.mode !== 'volumes' || map.volumes.length === 0) {
    return undefined;
  }
  const held = have('volume');
  return map.volumes.every((volume) => held.has(unitNumber(volume.volume)));
};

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
  scriptorium?: Pick<SerialsClient, 'getMangaVolumes' | 'getComicIssues'>;
}

/**
 * The manga and comics library scan (job `kavita-serials-scan`), like the Plex scan for TV: every series in Kavita's
 * non-book libraries that it can identify, requested or not, gets a Media row, its held volumes and issues in
 * `media_unit`, and Available when it holds every released unit (scriptorium's volume map or issue list), else
 * Partially Available. A series is identified by Thoth's folder token or, failing that, a MangaBaka or ComicVine link
 * in its ComicInfo `<Web>`; others are skipped. Completing requests stays with Thoth's status sync. Uses the Books
 * Kavita connection.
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
    const scriptorium = clients?.scriptorium ?? createSerialsClient();
    let matched = 0;
    let added = 0;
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
      const libraries = (await kavita.getLibraries()).filter(
        (library) => library.type !== KAVITA_BOOK_LIBRARY_TYPE
      );
      for (const library of libraries) {
        for (let page = 1; !this.cancelled; page++) {
          const series = await kavita.getLibrarySeries(library.id, page);
          for (const item of series) {
            if (isEditionFolder(item)) {
              continue;
            }
            let volumes: KavitaVolume[] | undefined;
            let token = serialTokenOf(item);
            if (!token) {
              volumes = await kavita.getVolumes(item.id);
              token = serialTokenFromLinks(volumes);
            }
            if (!token) {
              continue;
            }
            const mediaType =
              token.externalSource === 'comicvine'
                ? MediaType.COMIC
                : MediaType.MANGA;
            if (
              mediaType === MediaType.COMIC ? !comicsEnabled() : !mangaEnabled()
            ) {
              continue;
            }
            const key = `${token.externalSource}:${token.externalId}`;
            let found = byToken.get(key);
            if (!found) {
              found = await getRepository(Media).save(
                new Media({
                  mediaType,
                  externalSource: token.externalSource,
                  externalId: token.externalId,
                  status: MediaStatus.UNKNOWN,
                })
              );
              byToken.set(key, found);
              added++;
            }
            volumes ??= await kavita.getVolumes(item.id);
            const units = unitsFromVolumes(
              volumes,
              found.mediaType === MediaType.COMIC
            );
            await this.store(found, units, scriptorium);
            matched++;
          }
          if (series.length < KAVITA_PAGE_SIZE) {
            break;
          }
        }
      }
      logger.info(
        `Kavita serials scan complete: ${matched} series matched, ${added} added`,
        { label: LABEL }
      );
    } catch (error) {
      logger.error('Kavita serials scan failed', {
        label: LABEL,
        errorMessage: error.message,
      });
    } finally {
      this.running = false;
    }
  }

  /** Makes the series' stored units and status match Kavita's. */
  private async store(
    media: Media,
    units: SerialUnit[],
    scriptorium: NonNullable<KavitaSerialsClients['scriptorium']>
  ) {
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
    if (units.length === 0) {
      return;
    }
    let complete: boolean | undefined;
    try {
      complete = await holdsEverything(media, units, scriptorium);
    } catch (error) {
      logger.warn('Could not read released units from scriptorium', {
        label: LABEL,
        mediaId: media.id,
        errorMessage: error.message,
      });
    }
    const status =
      complete === true
        ? MediaStatus.AVAILABLE
        : complete === false
          ? MediaStatus.PARTIALLY_AVAILABLE
          : media.status === MediaStatus.AVAILABLE
            ? MediaStatus.AVAILABLE
            : MediaStatus.PARTIALLY_AVAILABLE;
    if (media.status !== status) {
      media.status = status;
      await getRepository(Media).save(media);
    }
  }
}

export const kavitaSerialsScanner = new KavitaSerialsScanner();

export default KavitaSerialsScanner;
