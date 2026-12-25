import ScriptoriumAPI from '@server/books/api/scriptorium';
import { isNotFound } from '@server/books/lib/bookAvailabilitySync';
import {
  loadOwnedAsins,
  type AsinLookup,
} from '@server/books/lib/ownedAudiobooks';
import type { PlexLibraryItem } from '@server/api/plexapi';
import PlexAPI from '@server/api/plexapi';
import { booksEnabled } from '@server/books/lib/switch';
import { recordBookAdded, refreshBookStatus } from '@server/books/lib/status';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import type { Library } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { randomUUID } from 'crypto';
import { IsNull } from 'typeorm';

const BUNDLE_SIZE = 50;
const UPDATE_RATE = 4000;
/** Albums between two pauses, as in the movie and TV scanners. */
const ALBUMS_PER_PAUSE = 20;
/** Without it Plex lists a music library's artists, not its albums. */
const PLEX_ALBUM_TYPE = 9;

export type PlexAudiobookScanStatus = {
  running: boolean;
  progress: number;
  total: number;
  currentLibrary: Library;
  libraries: Library[];
  matched: number;
  unrecognized: number;
};

export type PlexAudiobookToken =
  | { kind: 'edition'; editionId: number }
  | { kind: 'book'; bookId: number };

export const parsePlexAudiobookToken = (
  filePath: string
): PlexAudiobookToken | undefined => {
  const normalized = filePath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const albumFolder = segments.at(-2);

  if (!albumFolder) {
    return undefined;
  }

  const editionMatch = albumFolder.match(/\[hc-(\d+)\]/i);
  if (editionMatch) {
    const id = Number(editionMatch[1]);
    return Number.isInteger(id) && id > 0
      ? { kind: 'edition', editionId: id }
      : undefined;
  }

  const bookMatch = albumFolder.match(/\[hcb-(\d+)\]/i);
  if (bookMatch) {
    const id = Number(bookMatch[1]);
    return Number.isInteger(id) && id > 0
      ? { kind: 'book', bookId: id }
      : undefined;
  }

  return undefined;
};

export const parsePlexAudiobookEditionId = (
  filePath: string
): number | undefined => {
  const token = parsePlexAudiobookToken(filePath);
  return token?.kind === 'edition' ? token.editionId : undefined;
};

export const getAlbumFilePath = (
  album: PlexLibraryItem,
  tracks: PlexLibraryItem[]
): string | undefined => {
  const directPath = album.Media?.[0]?.Part?.[0]?.file;
  if (directPath) {
    return directPath;
  }

  for (const track of tracks) {
    const file = track.Media?.[0]?.Part?.[0]?.file;
    if (file) {
      return file;
    }
  }

  return undefined;
};

const getAddedAt = (album: PlexLibraryItem): Date | undefined =>
  album.addedAt ? new Date(album.addedAt * 1000) : undefined;

class PlexAudiobooksScanner {
  private running = false;
  private sessionId: string | undefined;
  private progress = 0;
  private total = 0;
  private matched = 0;
  private unrecognized = 0;
  private ownedAsins?: Promise<AsinLookup>;
  private libraries: Library[] = [];
  private currentLibrary: Library = {
    id: '',
    name: '',
    enabled: false,
    type: 'artist',
  };

  constructor(
    private readonly isRecentOnly = false,
    private readonly scannerName = isRecentOnly
      ? 'Plex Audiobooks Recently Added Scan'
      : 'Plex Audiobooks Full Library Scan'
  ) {}

  public status(): PlexAudiobookScanStatus {
    return {
      running: this.running,
      progress: this.progress,
      total: this.total,
      currentLibrary: this.currentLibrary,
      libraries: this.libraries,
      matched: this.matched,
      unrecognized: this.unrecognized,
    };
  }

  public cancel(): void {
    this.running = false;
  }

  public async run(): Promise<void> {
    if (this.running) {
      logger.info(`${this.scannerName} is already running`, {
        label: 'Plex Audiobooks Scanner',
      });
      return;
    }

    if (!booksEnabled()) {
      logger.debug(`${this.scannerName} skipped because books are disabled`, {
        label: 'Plex Audiobooks Scanner',
      });
      return;
    }

    const settings = getSettings();
    const selectedIds = new Set(settings.books.plexAudiobookLibraryIds);
    this.libraries = settings.plex.libraries.filter(
      (library) => library.type === 'artist' && selectedIds.has(library.id)
    );

    if (this.libraries.length === 0) {
      logger.debug('No Plex audiobook libraries selected', {
        label: 'Plex Audiobooks Scanner',
      });
      return;
    }

    const admin = await getRepository(User).findOne({
      select: { id: true, plexToken: true },
      where: { id: 1 },
    });

    if (!admin?.plexToken) {
      logger.warn('No admin Plex token configured. Skipping audiobook scan.', {
        label: 'Plex Audiobooks Scanner',
      });
      return;
    }

    this.running = true;
    this.sessionId = randomUUID();
    this.progress = 0;
    this.total = 0;
    this.matched = 0;
    this.unrecognized = 0;
    this.ownedAsins = undefined;
    const sessionId = this.sessionId;
    const plexClient = new PlexAPI({ plexToken: admin.plexToken });
    const scriptorium = new ScriptoriumAPI(settings.books.scriptorium);

    const failedLibraries: string[] = [];

    try {
      for (const library of this.libraries) {
        if (!this.shouldContinue(sessionId)) {
          break;
        }

        this.currentLibrary = library;
        try {
          if (this.isRecentOnly) {
            await this.scanRecentlyAdded(
              library,
              plexClient,
              scriptorium,
              sessionId
            );
          } else {
            await this.scanFull(library, plexClient, scriptorium, sessionId);
          }
        } catch (e) {
          failedLibraries.push(library.name);
          this.logLibraryFailure(library, e);
          continue;
        }

        const newLibraries = getSettings().plex.libraries.map((lib) =>
          lib.id === library.id ? { ...lib, lastScan: Date.now() } : lib
        );
        getSettings().plex.libraries = newLibraries;
        await getSettings().save();
      }
      logger.info(`${this.scannerName} complete`, {
        label: 'Plex Audiobooks Scanner',
        matched: this.matched,
        unrecognized: this.unrecognized,
        ...(failedLibraries.length > 0 && { failedLibraries }),
      });
    } catch (e) {
      logger.error(`${this.scannerName} failed`, {
        label: 'Plex Audiobooks Scanner',
        errorMessage: e.message,
      });
    } finally {
      this.running = false;
    }
  }

  /** One library that cannot be read must not keep the others from a scan. */
  private logLibraryFailure(library: Library, error: Error): void {
    if (isNotFound(error)) {
      logger.warn(
        `Plex has no library "${library.name}" any more; skipped. Turn it off in Settings > Books.`,
        { label: 'Plex Audiobooks Scanner', libraryId: library.id }
      );
      return;
    }

    logger.error(`${this.scannerName} could not scan "${library.name}"`, {
      label: 'Plex Audiobooks Scanner',
      libraryId: library.id,
      errorMessage: error.message,
    });
  }

  private shouldContinue(sessionId: string): boolean {
    return this.running && this.sessionId === sessionId && booksEnabled();
  }

  private async scanRecentlyAdded(
    library: Library,
    plexClient: PlexAPI,
    scriptorium: ScriptoriumAPI,
    sessionId: string
  ): Promise<void> {
    const response = await plexClient.getRecentlyAdded(
      library.id,
      {
        addedAt: library.lastScan
          ? library.lastScan - 1000 * 60 * 10
          : Date.now() - 1000 * 60 * 60,
      },
      'artist'
    );

    const albums = (response ?? []).filter(
      (item) => item.type === 'album'
    );
    this.total = albums.length;
    this.progress = 0;

    for (const album of albums) {
      await this.pace();
      if (!this.shouldContinue(sessionId)) {
        return;
      }
      await this.processAlbum(album, plexClient, scriptorium);
      this.progress += 1;
    }
  }

  private async scanFull(
    library: Library,
    plexClient: PlexAPI,
    scriptorium: ScriptoriumAPI,
    sessionId: string
  ): Promise<void> {
    let offset = 0;
    this.progress = 0;
    this.total = 0;

    while (this.shouldContinue(sessionId)) {
      const response = await plexClient.getLibraryContents(library.id, {
        offset,
        size: BUNDLE_SIZE,
        type: PLEX_ALBUM_TYPE,
      });
      this.total = response.totalSize;
      const albums = response.items.filter((item) => item.type === 'album');

      if (response.items.length === 0) {
        return;
      }

      for (const album of albums) {
        await this.pace();
        if (!this.shouldContinue(sessionId)) {
          return;
        }
        await this.processAlbum(album, plexClient, scriptorium);
        this.progress = Math.min(this.total, this.progress + 1);
      }

      offset += response.items.length;
      if (response.items.length < BUNDLE_SIZE) {
        return;
      }
    }
  }

  private async processAlbum(
    album: PlexLibraryItem,
    plexClient: PlexAPI,
    scriptorium: ScriptoriumAPI
  ): Promise<void> {
    try {
      const tracks = await plexClient.getChildrenMetadata(album.ratingKey);
      const filePath = getAlbumFilePath(album, tracks);
      if (!filePath) {
        this.unrecognized += 1;
        logger.debug('Skipping Plex audiobook album without track file path', {
          label: 'Plex Audiobooks Scanner',
          album: album.title,
          ratingKey: album.ratingKey,
        });
        return;
      }

      const token = parsePlexAudiobookToken(filePath);
      if (!token) {
        this.unrecognized += 1;
        return;
      }

      // Asked once per scan, and only when there is a book to ask about.
      this.ownedAsins ??= loadOwnedAsins();
      const asin = (await this.ownedAsins)(filePath);

      if (token.kind === 'edition') {
        await this.markEditionAvailable(
          album,
          token.editionId,
          asin,
          scriptorium
        );
      } else {
        await this.markBookAvailable(
          album,
          token.bookId,
          asin,
          scriptorium
        );
      }
    } catch (e) {
      logger.error('Failed to process Plex audiobook album', {
        label: 'Plex Audiobooks Scanner',
        album: album.title,
        ratingKey: album.ratingKey,
        errorMessage: e.message,
      });
    }
  }

  private async markEditionAvailable(
    album: PlexLibraryItem,
    hardcoverEditionId: number,
    asin: string | undefined,
    scriptorium: ScriptoriumAPI
  ): Promise<void> {
    const mediaRepository = getRepository(Media);
    const editionRepository = getRepository(Edition);

    let edition = await editionRepository.findOne({
      where: { hardcoverEditionId },
      relations: { media: true },
    });

    let media = edition ? await edition.media : null;

    if (!media) {
      const scriptoriumEdition =
        await scriptorium.getEdition(hardcoverEditionId);
      if (
        !scriptoriumEdition ||
        scriptoriumEdition.format !== 'audiobook' ||
        !scriptoriumEdition.bookId
      ) {
        this.unrecognized += 1;
        logger.debug('Skipping unrecognized Plex audiobook edition token', {
          label: 'Plex Audiobooks Scanner',
          hardcoverEditionId,
          album: album.title,
        });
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
          mediaAddedAt: getAddedAt(album),
        });
        await mediaRepository.save(media);
      }
    }

    if (!edition) {
      edition = new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId,
        asin,
        format: 'audiobook',
        status: MediaStatus.AVAILABLE,
        ratingKey: album.ratingKey,
      });
      await editionRepository.save(edition);
      this.matched += 1;
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
        changed = true;
      }
      if (edition.ratingKey !== album.ratingKey) {
        edition.ratingKey = album.ratingKey;
        changed = true;
      }
      if (asin && edition.asin !== asin) {
        edition.asin = asin;
        changed = true;
      }
      if (changed) {
        await editionRepository.save(edition);
      }
      this.matched += 1;
    }

    await recordBookAdded(media, getAddedAt(album));
    await refreshBookStatus(media.id);
  }

  private async markBookAvailable(
    album: PlexLibraryItem,
    hardcoverBookId: number,
    asin: string | undefined,
    scriptorium: ScriptoriumAPI
  ): Promise<void> {
    const book = await scriptorium.getBook(hardcoverBookId);
    if (!book) {
      this.unrecognized += 1;
      logger.debug('Skipping unrecognized Plex audiobook book token', {
        label: 'Plex Audiobooks Scanner',
        hardcoverBookId,
        album: album.title,
      });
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
        mediaAddedAt: getAddedAt(album),
      });
      await mediaRepository.save(media);
    }

    let edition = await editionRepository.findOne({
      where: {
        media: { id: media.id },
        format: 'audiobook',
        hardcoverEditionId: IsNull(),
      },
      relations: { media: true },
    });

    if (!edition) {
      edition = new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId: null,
        asin,
        format: 'audiobook',
        status: MediaStatus.AVAILABLE,
        ratingKey: album.ratingKey,
      });
      await editionRepository.save(edition);
      this.matched += 1;
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
        changed = true;
      }
      if (edition.ratingKey !== album.ratingKey) {
        edition.ratingKey = album.ratingKey;
        changed = true;
      }
      if (asin && edition.asin !== asin) {
        edition.asin = asin;
        changed = true;
      }
      if (changed) {
        await editionRepository.save(edition);
      }
      this.matched += 1;
    }

    await recordBookAdded(media, getAddedAt(album));
    await refreshBookStatus(media.id);
  }

  /**
   * Pauses before every bundle but the first. Albums stay one after another:
   * two editions of a book scanned at once could both create its media.
   */
  private async pace(): Promise<void> {
    if (this.progress > 0 && this.progress % ALBUMS_PER_PAUSE === 0) {
      await this.sleep();
    }
  }

  protected async sleep(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, UPDATE_RATE));
  }
}

export const plexAudiobooksFullScanner = new PlexAudiobooksScanner(false);
export const plexAudiobooksRecentScanner = new PlexAudiobooksScanner(true);

export default PlexAudiobooksScanner;
