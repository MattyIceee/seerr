import ScriptoriumAPI from '@server/books/api/scriptorium';
import { isNotFound } from '@server/books/lib/bookAvailabilitySync';
import {
  loadOwnedAsins,
  type AsinLookup,
} from '@server/books/lib/ownedAudiobooks';
import JellyfinAPI from '@server/api/jellyfin';
import type {
  JellyfinLibraryItem,
  JellyfinLibraryItemExtended,
} from '@server/api/jellyfin';
import { booksEnabled } from '@server/books/lib/switch';
import { recordBookAdded, refreshBookStatus } from '@server/books/lib/status';
import { parsePlexAudiobookToken } from '@server/books/scanners/plexAudiobooks';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import type { Library } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { getHostname } from '@server/utils/getHostname';
import { randomUUID } from 'crypto';
import { IsNull } from 'typeorm';

const UPDATE_RATE = 4000;
/** Albums between two pauses, as in the movie and TV scanners. */
const ALBUMS_PER_PAUSE = 20;

export type JellyfinAudiobookScanStatus = {
  running: boolean;
  progress: number;
  total: number;
  currentLibrary: Library;
  libraries: Library[];
  matched: number;
  unrecognized: number;
};

export const getJellyfinAlbumFilePath = async (
  album: JellyfinLibraryItem,
  jfClient: JellyfinAPI
): Promise<string | undefined> => {
  const details = await jfClient.getItemData(album.Id);
  const directPath = details?.MediaSources?.[0]?.Path;
  if (directPath) {
    return directPath;
  }

  const tracks = await jfClient.getAlbumTracks(album.Id);
  for (const track of tracks) {
    const trackDetails = await jfClient.getItemData(track.Id);
    const file = trackDetails?.MediaSources?.[0]?.Path;
    if (file) {
      return file;
    }
  }

  return undefined;
};

/** Only some Jellyfin responses carry the date. */
const getAddedAt = (album: JellyfinLibraryItem): Date | undefined => {
  const { DateCreated } = album as Partial<JellyfinLibraryItemExtended>;
  return DateCreated ? new Date(DateCreated) : undefined;
};

class JellyfinAudiobooksScanner {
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
      ? 'Jellyfin Audiobooks Recently Added Scan'
      : 'Jellyfin Audiobooks Full Library Scan'
  ) {}

  public status(): JellyfinAudiobookScanStatus {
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
        label: 'Jellyfin Audiobooks Scanner',
      });
      return;
    }

    if (!booksEnabled()) {
      logger.debug(`${this.scannerName} skipped because books are disabled`, {
        label: 'Jellyfin Audiobooks Scanner',
      });
      return;
    }

    const settings = getSettings();
    const selectedIds = new Set(settings.books.jellyfinAudiobookLibraryIds);
    this.libraries = settings.jellyfin.libraries.filter(
      (library) => library.type === 'artist' && selectedIds.has(library.id)
    );

    if (this.libraries.length === 0) {
      logger.debug('No Jellyfin audiobook libraries selected', {
        label: 'Jellyfin Audiobooks Scanner',
      });
      return;
    }

    const admin = await getRepository(User).findOne({
      select: { id: true, jellyfinUserId: true, jellyfinDeviceId: true },
      where: { id: 1 },
    });

    if (!admin?.jellyfinUserId) {
      logger.warn('No admin Jellyfin user configured. Skipping audiobook scan.', {
        label: 'Jellyfin Audiobooks Scanner',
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
    const jfClient = new JellyfinAPI(
      getHostname(),
      settings.jellyfin.apiKey,
      admin.jellyfinDeviceId
    );
    jfClient.setUserId(admin.jellyfinUserId);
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
            await this.scanRecentlyAdded(library, jfClient, scriptorium, sessionId);
          } else {
            await this.scanFull(library, jfClient, scriptorium, sessionId);
          }
        } catch (e) {
          failedLibraries.push(library.name);
          this.logLibraryFailure(library, e);
          continue;
        }

        const newLibraries = getSettings().jellyfin.libraries.map((lib) =>
          lib.id === library.id ? { ...lib, lastScan: Date.now() } : lib
        );
        getSettings().jellyfin.libraries = newLibraries;
        await getSettings().save();
      }
      logger.info(`${this.scannerName} complete`, {
        label: 'Jellyfin Audiobooks Scanner',
        matched: this.matched,
        unrecognized: this.unrecognized,
        ...(failedLibraries.length > 0 && { failedLibraries }),
      });
    } catch (e) {
      logger.error(`${this.scannerName} failed`, {
        label: 'Jellyfin Audiobooks Scanner',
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
        `Jellyfin has no library "${library.name}" any more; skipped. Turn it off in Settings > Books.`,
        { label: 'Jellyfin Audiobooks Scanner', libraryId: library.id }
      );
      return;
    }

    logger.error(`${this.scannerName} could not scan "${library.name}"`, {
      label: 'Jellyfin Audiobooks Scanner',
      libraryId: library.id,
      errorMessage: error.message,
    });
  }

  private shouldContinue(sessionId: string): boolean {
    return this.running && this.sessionId === sessionId && booksEnabled();
  }

  private async scanRecentlyAdded(
    library: Library,
    jfClient: JellyfinAPI,
    scriptorium: ScriptoriumAPI,
    sessionId: string
  ): Promise<void> {
    const response = await jfClient.getRecentlyAdded(library.id);
    const albums = (response ?? []).filter(
      (item) => item.Type === 'MusicAlbum'
    );
    this.total = albums.length;
    this.progress = 0;

    for (const album of albums) {
      await this.pace();
      if (!this.shouldContinue(sessionId)) {
        return;
      }
      await this.processAlbum(album, jfClient, scriptorium);
      this.progress += 1;
    }
  }

  private async scanFull(
    library: Library,
    jfClient: JellyfinAPI,
    scriptorium: ScriptoriumAPI,
    sessionId: string
  ): Promise<void> {
    const response = await jfClient.getMusicAlbums(library.id);
    this.total = response.length;
    this.progress = 0;

    for (const album of response) {
      await this.pace();
      if (!this.shouldContinue(sessionId)) {
        return;
      }
      await this.processAlbum(album, jfClient, scriptorium);
      this.progress += 1;
    }
  }

  private async processAlbum(
    album: JellyfinLibraryItem,
    jfClient: JellyfinAPI,
    scriptorium: ScriptoriumAPI
  ): Promise<void> {
    try {
      const filePath = await getJellyfinAlbumFilePath(album, jfClient);
      if (!filePath) {
        this.unrecognized += 1;
        logger.debug('Skipping Jellyfin audiobook album without file path', {
          label: 'Jellyfin Audiobooks Scanner',
          album: album.Name,
          id: album.Id,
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
      logger.error('Failed to process Jellyfin audiobook album', {
        label: 'Jellyfin Audiobooks Scanner',
        album: album.Name,
        id: album.Id,
        errorMessage: e.message,
      });
    }
  }

  private async markEditionAvailable(
    album: JellyfinLibraryItem,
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
        logger.debug('Skipping unrecognized Jellyfin audiobook edition token', {
          label: 'Jellyfin Audiobooks Scanner',
          hardcoverEditionId,
          album: album.Name,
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
      });
      await editionRepository.save(edition);
      this.matched += 1;
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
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
    album: JellyfinLibraryItem,
    hardcoverBookId: number,
    asin: string | undefined,
    scriptorium: ScriptoriumAPI
  ): Promise<void> {
    const book = await scriptorium.getBook(hardcoverBookId);
    if (!book) {
      this.unrecognized += 1;
      logger.debug('Skipping unrecognized Jellyfin audiobook book token', {
        label: 'Jellyfin Audiobooks Scanner',
        hardcoverBookId,
        album: album.Name,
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
      });
      await editionRepository.save(edition);
      this.matched += 1;
    } else {
      let changed = false;
      if (edition.status !== MediaStatus.AVAILABLE) {
        edition.status = MediaStatus.AVAILABLE;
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

export const jellyfinAudiobooksFullScanner = new JellyfinAudiobooksScanner(
  false
);
export const jellyfinAudiobooksRecentScanner = new JellyfinAudiobooksScanner(
  true
);

export default JellyfinAudiobooksScanner;
