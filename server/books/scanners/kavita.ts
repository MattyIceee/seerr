import KavitaAPI, {
  KAVITA_PAGE_SIZE,
  type KavitaSeries,
  type KavitaVolume,
} from '@server/books/api/kavita';
import ScriptoriumAPI, {
  type ScriptoriumEdition,
} from '@server/books/api/scriptorium';
import {
  filterBookLibraries,
  kavitaConfigured,
} from '@server/books/lib/kavitaSettings';
import { recordBookAdded, refreshBookStatus } from '@server/books/lib/status';
import { booksEnabled } from '@server/books/lib/switch';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { randomUUID } from 'crypto';
import { IsNull } from 'typeorm';

const LABEL = 'Kavita Scanner';
/** Look-back for the first incremental run after a restart. */
const INITIAL_LOOKBACK_MS = 1000 * 60 * 60;
/** Overlap with the previous run so series added during it are not missed. */
const LOOKBACK_OVERLAP_MS = 1000 * 60 * 10;
const ISBN_PATTERN = /^(\d{13}|\d{9}[\dX])$/;

export interface KavitaScanStatus {
  running: boolean;
  progress: number;
  total: number;
  currentLibrary: { id: number; name: string } | null;
  matched: number;
  unrecognized: number;
}

export interface KavitaScanClients {
  kavita: Pick<
    KavitaAPI,
    'getLibraries' | 'getRecentlyAddedSeries' | 'getLibrarySeries' | 'getVolumes'
  >;
  scriptorium: Pick<ScriptoriumAPI, 'lookup' | 'getEdition' | 'getBook'>;
}

const defaultClients = (): KavitaScanClients => {
  const settings = getSettings();
  return {
    kavita: new KavitaAPI(settings.books.kavita),
    scriptorium: new ScriptoriumAPI(settings.books.scriptorium),
  };
};

const leafFolderName = (folderPath: string): string | undefined =>
  folderPath.replace(/\\/g, '/').split('/').filter(Boolean).at(-1);

export type KavitaFolderToken =
  | { kind: 'edition'; editionId: number }
  | { kind: 'book'; bookId: number };

/**
 * Reads a book-availability token from a series folder. `[hc-<editionId>]`
 * identifies a specific edition; `[hcb-<bookId>]` identifies the book when no
 * edition is linked. Only the series' own folder is checked.
 */
export const parseKavitaFolderToken = (
  folderPath: string
): KavitaFolderToken | undefined => {
  const leaf = leafFolderName(folderPath);
  if (!leaf) {
    return undefined;
  }

  const editionMatch = leaf.match(/\[hc-(\d+)\]/i);
  if (editionMatch) {
    const id = Number(editionMatch[1]);
    return Number.isInteger(id) && id > 0
      ? { kind: 'edition', editionId: id }
      : undefined;
  }

  const bookMatch = leaf.match(/\[hcb-(\d+)\]/i);
  if (bookMatch) {
    const id = Number(bookMatch[1]);
    return Number.isInteger(id) && id > 0
      ? { kind: 'book', bookId: id }
      : undefined;
  }

  return undefined;
};

export const parseKavitaEditionId = (folderPath: string): number | undefined => {
  const token = parseKavitaFolderToken(folderPath);
  return token?.kind === 'edition' ? token.editionId : undefined;
};

/** The edition token from `folderPath`, then `lowestFolderPath`. */
export const getKavitaEditionId = (
  series: Pick<KavitaSeries, 'folderPath' | 'lowestFolderPath'>
): number | undefined =>
  (series.folderPath && parseKavitaEditionId(series.folderPath)) ||
  (series.lowestFolderPath && parseKavitaEditionId(series.lowestFolderPath)) ||
  undefined;

/** The availability token from `folderPath`, then `lowestFolderPath`. */
export const getKavitaFolderToken = (
  series: Pick<KavitaSeries, 'folderPath' | 'lowestFolderPath'>
): KavitaFolderToken | undefined =>
  (series.folderPath && parseKavitaFolderToken(series.folderPath)) ||
  (series.lowestFolderPath && parseKavitaFolderToken(series.lowestFolderPath)) ||
  undefined;

/** Strips separators and accepts a well-formed ISBN-10 or ISBN-13. */
export const normalizeIsbn = (value?: string | null): string | undefined => {
  const cleaned = value?.replace(/[\s-]/g, '').toUpperCase();
  return cleaned && ISBN_PATTERN.test(cleaned) ? cleaned : undefined;
};

export const findSeriesIsbn = (volumes: KavitaVolume[]): string | undefined => {
  for (const volume of volumes) {
    for (const chapter of volume.chapters ?? []) {
      const isbn = normalizeIsbn(chapter.isbn);
      if (isbn) {
        return isbn;
      }
    }
  }

  return undefined;
};

/** Kavita sends UTC times, sometimes without saying so. */
const getAddedAt = (series: KavitaSeries): Date | undefined => {
  const value = series.lastChapterAddedUtc;
  if (!value) {
    return undefined;
  }

  const added = new Date(/(Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
  return added.getTime() > 0 ? added : undefined;
};

class KavitaScanner {
  private running = false;
  private sessionId: string | undefined;
  private progress = 0;
  private total = 0;
  private matched = 0;
  private unrecognized = 0;
  private currentLibrary: { id: number; name: string } | null = null;
  /** Start time of the last successful incremental scan, per library. */
  private lastRecentScanAt = new Map<number, number>();

  constructor(
    private readonly isRecentOnly = false,
    private readonly scannerName = isRecentOnly
      ? 'Kavita Recently Added Scan'
      : 'Kavita Full Library Scan',
    private readonly createClients: () => KavitaScanClients = defaultClients
  ) {}

  public status(): KavitaScanStatus {
    return {
      running: this.running,
      progress: this.progress,
      total: this.total,
      currentLibrary: this.currentLibrary,
      matched: this.matched,
      unrecognized: this.unrecognized,
    };
  }

  public cancel(): void {
    this.running = false;
  }

  public async run(): Promise<void> {
    if (this.running) {
      logger.info(`${this.scannerName} is already running`, { label: LABEL });
      return;
    }

    if (!booksEnabled()) {
      logger.debug(`${this.scannerName} skipped because books are disabled`, {
        label: LABEL,
      });
      return;
    }

    const settings = getSettings();
    if (!kavitaConfigured(settings.books.kavita)) {
      logger.debug('Kavita is not configured. Skipping scan.', { label: LABEL });
      return;
    }

    this.running = true;
    this.sessionId = randomUUID();
    this.progress = 0;
    this.total = 0;
    this.matched = 0;
    this.unrecognized = 0;
    const sessionId = this.sessionId;
    const startedAt = Date.now();

    try {
      const { kavita, scriptorium } = this.createClients();
      const selectedIds = new Set(settings.books.kavita.libraryIds);
      const libraries = filterBookLibraries(await kavita.getLibraries()).filter(
        (library) => selectedIds.has(library.id)
      );

      if (libraries.length === 0) {
        logger.debug('No Kavita book libraries selected', { label: LABEL });
        return;
      }

      for (const library of libraries) {
        if (!this.shouldContinue(sessionId)) {
          break;
        }

        this.currentLibrary = library;
        if (this.isRecentOnly) {
          await this.scanRecentlyAdded(library.id, kavita, scriptorium, sessionId);
          if (this.shouldContinue(sessionId)) {
            this.lastRecentScanAt.set(library.id, startedAt);
          }
        } else {
          await this.scanFull(library.id, kavita, scriptorium, sessionId);
        }
      }

      logger.info(`${this.scannerName} complete`, {
        label: LABEL,
        matched: this.matched,
        unrecognized: this.unrecognized,
      });
    } catch (e) {
      logger.error(`${this.scannerName} failed`, {
        label: LABEL,
        errorMessage: e.message,
      });
    } finally {
      this.running = false;
    }
  }

  private shouldContinue(sessionId: string): boolean {
    return this.running && this.sessionId === sessionId && booksEnabled();
  }

  private async scanRecentlyAdded(
    libraryId: number,
    kavita: KavitaScanClients['kavita'],
    scriptorium: KavitaScanClients['scriptorium'],
    sessionId: string
  ): Promise<void> {
    const cutoff =
      this.lastRecentScanAt.get(libraryId) ??
      Date.now() - INITIAL_LOOKBACK_MS;
    const since = cutoff - LOOKBACK_OVERLAP_MS;
    this.progress = 0;
    this.total = 0;

    for (let page = 1; this.shouldContinue(sessionId); page += 1) {
      const series = await kavita.getRecentlyAddedSeries(
        libraryId,
        page,
        KAVITA_PAGE_SIZE
      );
      if (series.length === 0) {
        return;
      }

      let reachedOlder = false;
      for (const item of series) {
        if (!this.shouldContinue(sessionId)) {
          return;
        }
        if (item.libraryId !== libraryId) {
          continue;
        }

        const addedAt = item.lastChapterAddedUtc
          ? Date.parse(item.lastChapterAddedUtc)
          : Number.NaN;
        if (!Number.isNaN(addedAt) && addedAt < since) {
          reachedOlder = true;
          continue;
        }

        this.total += 1;
        await this.processSeries(item, kavita, scriptorium);
        this.progress += 1;
      }

      if (reachedOlder || series.length < KAVITA_PAGE_SIZE) {
        return;
      }
    }
  }

  private async scanFull(
    libraryId: number,
    kavita: KavitaScanClients['kavita'],
    scriptorium: KavitaScanClients['scriptorium'],
    sessionId: string
  ): Promise<void> {
    this.progress = 0;
    this.total = 0;

    for (let page = 1; this.shouldContinue(sessionId); page += 1) {
      const series = await kavita.getLibrarySeries(
        libraryId,
        page,
        KAVITA_PAGE_SIZE
      );
      if (series.length === 0) {
        return;
      }

      for (const item of series) {
        if (!this.shouldContinue(sessionId)) {
          return;
        }
        this.total += 1;
        await this.processSeries(item, kavita, scriptorium);
        this.progress += 1;
      }

      if (series.length < KAVITA_PAGE_SIZE) {
        return;
      }
    }
  }

  private async processSeries(
    series: KavitaSeries,
    kavita: KavitaScanClients['kavita'],
    scriptorium: KavitaScanClients['scriptorium']
  ): Promise<void> {
    try {
      const folderToken = getKavitaFolderToken(series);
      if (folderToken?.kind === 'book') {
        await this.markBookAvailable(series, folderToken.bookId, scriptorium);
        return;
      }

      let editionId = folderToken?.editionId;
      let knownEdition: ScriptoriumEdition | undefined;

      if (!editionId) {
        // Fallback: an ISBN from the series' chapters, resolved by scriptorium.
        const volumes = await kavita.getVolumes(series.id);
        const isbn = findSeriesIsbn(volumes);
        if (!isbn) {
          this.markUnrecognized(series);
          return;
        }

        const lookup = await scriptorium.lookup({ scheme: 'isbn', value: isbn });
        if (!lookup.found || !lookup.edition) {
          this.markUnrecognized(series);
          return;
        }

        knownEdition = lookup.edition;
        editionId = lookup.edition.id;
      }

      await this.markEditionAvailable(
        series,
        editionId,
        scriptorium,
        knownEdition
      );
    } catch (e) {
      logger.error('Failed to process Kavita series', {
        label: LABEL,
        series: series.name,
        seriesId: series.id,
        errorMessage: e.message,
      });
    }
  }

  private markUnrecognized(series: KavitaSeries): void {
    this.unrecognized += 1;
    logger.debug('Skipping unrecognized Kavita series', {
      label: LABEL,
      series: series.name,
      seriesId: series.id,
    });
  }

  private async markEditionAvailable(
    series: KavitaSeries,
    hardcoverEditionId: number,
    scriptorium: KavitaScanClients['scriptorium'],
    knownEdition?: ScriptoriumEdition
  ): Promise<void> {
    const mediaRepository = getRepository(Media);
    const editionRepository = getRepository(Edition);

    let edition = await editionRepository.findOne({
      where: { hardcoverEditionId },
      relations: { media: true },
    });

    if (edition && edition.format !== 'ebook') {
      this.markUnrecognized(series);
      return;
    }

    let media = edition ? await edition.media : null;

    if (!media) {
      const scriptoriumEdition =
        knownEdition ?? (await scriptorium.getEdition(hardcoverEditionId));
      if (
        !scriptoriumEdition ||
        scriptoriumEdition.format !== 'ebook' ||
        !scriptoriumEdition.bookId
      ) {
        this.markUnrecognized(series);
        return;
      }

      media = await mediaRepository.findOne({
        where: {
          hardcoverId: scriptoriumEdition.bookId,
          mediaType: MediaType.BOOK,
        },
      });

      if (!media) {
        media = new Media({
          hardcoverId: scriptoriumEdition.bookId,
          mediaType: MediaType.BOOK,
          status: MediaStatus.UNKNOWN,
          mediaAddedAt: getAddedAt(series),
        });
        await mediaRepository.save(media);
      }
    }

    if (!edition) {
      edition = new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId,
        format: 'ebook',
        status: MediaStatus.AVAILABLE,
        kavitaSeriesId: series.id,
      });
      await editionRepository.save(edition);
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
        changed = true;
      }
      if (edition.kavitaSeriesId !== series.id) {
        edition.kavitaSeriesId = series.id;
        changed = true;
      }
      if (changed) {
        await editionRepository.save(edition);
      }
    }

    this.matched += 1;
    await recordBookAdded(media, getAddedAt(series));
    await refreshBookStatus(media.id);
  }

  private async markBookAvailable(
    series: KavitaSeries,
    hardcoverBookId: number,
    scriptorium: KavitaScanClients['scriptorium']
  ): Promise<void> {
    const book = await scriptorium.getBook(hardcoverBookId);
    if (!book) {
      this.markUnrecognized(series);
      return;
    }

    const mediaRepository = getRepository(Media);
    const editionRepository = getRepository(Edition);

    let media = await mediaRepository.findOne({
      where: {
        hardcoverId: hardcoverBookId,
        mediaType: MediaType.BOOK,
      },
    });

    if (!media) {
      media = new Media({
        hardcoverId: hardcoverBookId,
        mediaType: MediaType.BOOK,
        status: MediaStatus.UNKNOWN,
        mediaAddedAt: getAddedAt(series),
      });
      await mediaRepository.save(media);
    }

    let edition = await editionRepository.findOne({
      where: {
        media: { id: media.id },
        format: 'ebook',
        hardcoverEditionId: IsNull(),
      },
      relations: { media: true },
    });

    if (!edition) {
      edition = new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId: null,
        format: 'ebook',
        status: MediaStatus.AVAILABLE,
        kavitaSeriesId: series.id,
      });
      await editionRepository.save(edition);
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
        changed = true;
      }
      if (edition.kavitaSeriesId !== series.id) {
        edition.kavitaSeriesId = series.id;
        changed = true;
      }
      if (changed) {
        await editionRepository.save(edition);
      }
    }

    this.matched += 1;
    await recordBookAdded(media, getAddedAt(series));
    await refreshBookStatus(media.id);
  }
}

export const kavitaRecentScanner = new KavitaScanner(true);
export const kavitaFullScanner = new KavitaScanner(false);

export default KavitaScanner;
