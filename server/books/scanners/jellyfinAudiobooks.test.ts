import ScriptoriumAPI from '@server/books/api/scriptorium';
import JellyfinAPI, {
  type JellyfinLibraryItem,
  type JellyfinLibraryItemExtended,
} from '@server/api/jellyfin';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import Edition from '@server/entity/books/Edition';
import { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import JellyfinAudiobooksScanner, {
  getJellyfinAlbumFilePath,
} from './jellyfinAudiobooks';

setupTestDb();

const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalJellyfinLibraries = structuredClone(settings.jellyfin.libraries);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

let getMusicAlbumsImpl: (id: string) => Promise<JellyfinLibraryItem[]> =
  async () => [];
let getRecentlyAddedImpl: (id: string) => Promise<JellyfinLibraryItem[]> =
  async () => [];
let getItemDataImpl: (
  id: string
) => Promise<JellyfinLibraryItemExtended | undefined> = async () => undefined;
let getAlbumTracksImpl: (id: string) => Promise<JellyfinLibraryItem[]> =
  async () => [];
let getEditionImpl: (
  id: number
) => Promise<Awaited<ReturnType<ScriptoriumAPI['getEdition']>>> = async () =>
  null;
let getBookImpl: (
  id: number
) => Promise<Awaited<ReturnType<ScriptoriumAPI['getBook']>>> = async () =>
  null as Awaited<ReturnType<ScriptoriumAPI['getBook']>>;

Object.defineProperty(JellyfinAPI.prototype, 'getMusicAlbums', {
  get() {
    return async (id: string) => getMusicAlbumsImpl(id);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(JellyfinAPI.prototype, 'getRecentlyAdded', {
  get() {
    return async (id: string) => getRecentlyAddedImpl(id);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(JellyfinAPI.prototype, 'getItemData', {
  get() {
    return async (id: string) => getItemDataImpl(id);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(JellyfinAPI.prototype, 'getAlbumTracks', {
  get() {
    return async (id: string) => getAlbumTracksImpl(id);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(ScriptoriumAPI.prototype, 'getEdition', {
  get() {
    return async (id: number) => getEditionImpl(id);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(ScriptoriumAPI.prototype, 'getBook', {
  get() {
    return async (id: number) => getBookImpl(id);
  },
  set() {},
  configurable: true,
});

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

beforeEach(async () => {
  settings.books = structuredClone(originalBooks);
  settings.books.enabled = true;
  settings.books.jellyfinAudiobookLibraryIds = ['lib-audio'];
  settings.jellyfin.libraries = [
    { id: 'lib-audio', name: 'Audiobooks', enabled: true, type: 'artist' },
    { id: 'lib-movies', name: 'Movies', enabled: true, type: 'movie' },
  ];
  const admin = await getRepository(User).findOneOrFail({ where: { id: 1 } });
  admin.jellyfinUserId = 'admin-jf';
  admin.jellyfinDeviceId = 'dev';
  await getRepository(User).save(admin);
  getMusicAlbumsImpl = async () => [];
  getRecentlyAddedImpl = async () => [];
  getItemDataImpl = async () => undefined;
  getAlbumTracksImpl = async () => [];
  getEditionImpl = async () => null;
  getBookImpl = async () => null;
  setForceDisabled(undefined);
  mock.restoreAll();
  Object.defineProperty(JellyfinAPI.prototype, 'getMusicAlbums', {
    get() {
      return async (id: string) => getMusicAlbumsImpl(id);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(JellyfinAPI.prototype, 'getRecentlyAdded', {
    get() {
      return async (id: string) => getRecentlyAddedImpl(id);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(JellyfinAPI.prototype, 'getItemData', {
    get() {
      return async (id: string) => getItemDataImpl(id);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(JellyfinAPI.prototype, 'getAlbumTracks', {
    get() {
      return async (id: string) => getAlbumTracksImpl(id);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(ScriptoriumAPI.prototype, 'getEdition', {
    get() {
      return async (id: number) => getEditionImpl(id);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(ScriptoriumAPI.prototype, 'getBook', {
    get() {
      return async (id: number) => getBookImpl(id);
    },
    set() {},
    configurable: true,
  });
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.jellyfin.libraries = structuredClone(originalJellyfinLibraries);
  setForceDisabled(originalForceDisabled);
});

describe('getJellyfinAlbumFilePath', () => {
  it('prefers direct album media source path', async () => {
    getItemDataImpl = async () =>
      ({
        Id: 'album-1',
        Name: 'Album',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
        MediaSources: [{ Path: '/audio/Author/Book [hc-1]/track.m4b' }],
      }) as unknown as JellyfinLibraryItemExtended;

    const path = await getJellyfinAlbumFilePath(
      { Id: 'album-1', Name: 'Album', Type: 'MusicAlbum' } as JellyfinLibraryItem,
      new JellyfinAPI('http://localhost', 'token', 'dev')
    );

    assert.equal(path, '/audio/Author/Book [hc-1]/track.m4b');
  });

  it('falls back to track file path', async () => {
    getItemDataImpl = async (id: string) => {
      if (id === 'album-1') {
        return {
          Id: 'album-1',
          Name: 'Album',
          Type: 'MusicAlbum',
          LocationType: 'FileSystem',
          MediaSources: [],
        } as unknown as JellyfinLibraryItemExtended;
      }
      return {
        Id: id,
        Name: 'Track',
        Type: 'Audio',
        LocationType: 'FileSystem',
        MediaSources: [{ Path: '/audio/Author/Book [hc-2]/01.m4b' }],
      } as unknown as JellyfinLibraryItemExtended;
    };
    getAlbumTracksImpl = async () => [
      { Id: 'track-1', Name: 'Track', Type: 'Audio' } as JellyfinLibraryItem,
    ];

    const path = await getJellyfinAlbumFilePath(
      { Id: 'album-1', Name: 'Album', Type: 'MusicAlbum' } as JellyfinLibraryItem,
      new JellyfinAPI('http://localhost', 'token', 'dev')
    );

    assert.equal(path, '/audio/Author/Book [hc-2]/01.m4b');
  });
});

describe('JellyfinAudiobooksScanner', () => {
  it('creates missing media and marks edition available', async () => {
    getMusicAlbumsImpl = async () => [
      {
        Id: 'album-1',
        Name: 'Book',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
      } as JellyfinLibraryItem,
    ];
    getItemDataImpl = async () =>
      ({
        Id: 'album-1',
        Name: 'Book',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
        MediaSources: [{ Path: '/audio/Author/2024 - Book [hc-77]/01.m4b' }],
      }) as unknown as JellyfinLibraryItemExtended;
    getEditionImpl = async () => ({
      id: 77,
      bookId: 900,
      format: 'audiobook',
      narrators: [],
      usersCount: 0,
    });

    const scanner = new JellyfinAudiobooksScanner(false, 'test');
    await scanner.run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 900, mediaType: MediaType.BOOK },
    });
    const edition = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 77 },
    });

    assert.equal(media.mediaType, MediaType.BOOK);
    assert.equal(edition.format, 'audiobook');
    assert.equal(edition.status, MediaStatus.AVAILABLE);
    assert.equal(scanner.status().matched, 1);
    assert.equal(scanner.status().unrecognized, 0);
  });

  it('marks a book-level hcb token as audiobook available', async () => {
    getMusicAlbumsImpl = async () => [
      {
        Id: 'album-hcb',
        Name: 'Book',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
      } as JellyfinLibraryItem,
    ];
    getItemDataImpl = async () =>
      ({
        Id: 'album-hcb',
        Name: 'Book',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
        MediaSources: [{ Path: '/audio/Author/2024 - Book [hcb-900]/01.m4b' }],
      }) as unknown as JellyfinLibraryItemExtended;
    getBookImpl = async (id: number) =>
      (id === 900
        ? {
            id: 900,
            title: 'Book',
            authors: [],
            usersCount: 0,
            hasAudiobook: true,
            hasEbook: false,
            series: [],
          }
        : null) as Awaited<ReturnType<ScriptoriumAPI['getBook']>>;

    const scanner = new JellyfinAudiobooksScanner(false, 'test');
    await scanner.run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 900, mediaType: MediaType.BOOK },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });

    assert.equal(editions.length, 1);
    assert.equal(editions[0].hardcoverEditionId, null);
    assert.equal(editions[0].format, 'audiobook');
    assert.equal(editions[0].status, MediaStatus.AVAILABLE);
    assert.equal(media.status, MediaStatus.AVAILABLE);
  });

  it('skips unrecognized albums without hc token', async () => {
    getMusicAlbumsImpl = async () => [
      {
        Id: 'album-2',
        Name: 'No Token',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
      } as JellyfinLibraryItem,
    ];
    getItemDataImpl = async () =>
      ({
        Id: 'album-2',
        Name: 'No Token',
        Type: 'MusicAlbum',
        LocationType: 'FileSystem',
        MediaSources: [{ Path: '/audio/Author/Book/01.m4b' }],
      }) as unknown as JellyfinLibraryItemExtended;

    const scanner = new JellyfinAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(await getRepository(Media).count(), 0);
    assert.equal(await getRepository(Edition).count(), 0);
    assert.equal(scanner.status().matched, 0);
    assert.equal(scanner.status().unrecognized, 1);
  });

  it('does nothing when books are disabled', async () => {
    settings.books.enabled = false;
    getMusicAlbumsImpl = async () => {
      throw new Error('should not be called');
    };

    const scanner = new JellyfinAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(scanner.status().running, false);
  });

  it('skips a library that is gone and pauses once per 20 albums', async () => {
    const [library] = settings.jellyfin.libraries;
    settings.jellyfin.libraries = [
      { ...library, id: 'lib-gone', name: 'Old test' },
      library,
    ];
    settings.books.jellyfinAudiobookLibraryIds = ['lib-gone', library.id];
    getMusicAlbumsImpl = async (id) => {
      if (id === 'lib-gone') {
        throw new Error('Request failed with status code 404');
      }
      return Array.from(
        { length: 41 },
        (_, index) =>
          ({
            Id: `album-${index}`,
            Name: `Book ${index}`,
            Type: 'MusicAlbum',
            LocationType: 'FileSystem',
          }) as JellyfinLibraryItem
      );
    };
    const pausedAt: number[] = [];
    class CountingScanner extends JellyfinAudiobooksScanner {
      protected async sleep(): Promise<void> {
        pausedAt.push(this.status().progress);
      }
    }

    const scanner = new CountingScanner(false, 'test');
    await scanner.run();

    assert.deepEqual(pausedAt, [20, 40]);
    assert.equal(scanner.status().unrecognized, 41);
    assert.equal(scanner.status().running, false);
  });
});
