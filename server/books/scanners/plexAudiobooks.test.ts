import NabusAPI from '@server/books/api/nabus';
import ScriptoriumAPI from '@server/books/api/scriptorium';
import PlexAPI, { type PlexLibraryItem, type PlexMetadata } from '@server/api/plexapi';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import PlexAudiobooksScanner, {
  getAlbumFilePath,
  parsePlexAudiobookEditionId,
  parsePlexAudiobookToken,
} from './plexAudiobooks';

setupTestDb();

const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalPlexLibraries = structuredClone(settings.plex.libraries);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

let getLibraryContentsImpl: (
  id: string,
  opts: { offset?: number; size?: number; type?: number }
) => Promise<{ totalSize: number; items: PlexLibraryItem[] }> = async () => ({
  totalSize: 0,
  items: [],
});
let getRecentlyAddedImpl: (
  id: string,
  opts: { addedAt: number },
  mediaType: string
) => Promise<PlexLibraryItem[]> = async () => [];
let getChildrenMetadataImpl: (key: string) => Promise<PlexMetadata[]> = async () => [];
let getEditionImpl: (
  id: number
) => Promise<Awaited<ReturnType<ScriptoriumAPI['getEdition']>>> = async () =>
  null;
let getBookImpl: (
  id: number
) => Promise<Awaited<ReturnType<ScriptoriumAPI['getBook']>>> = async () =>
  null as Awaited<ReturnType<ScriptoriumAPI['getBook']>>;

Object.defineProperty(PlexAPI.prototype, 'getLibraryContents', {
  get() {
    return async (id: string, opts: { offset?: number; size?: number }) =>
      getLibraryContentsImpl(id, opts);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(PlexAPI.prototype, 'getRecentlyAdded', {
  get() {
    return async (
      id: string,
      opts: { addedAt: number },
      mediaType: string
    ) => getRecentlyAddedImpl(id, opts, mediaType);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(PlexAPI.prototype, 'getChildrenMetadata', {
  get() {
    return async (key: string) => getChildrenMetadataImpl(key);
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

beforeEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.books.enabled = true;
  settings.books.plexAudiobookLibraryIds = ['lib-audio'];
  settings.plex.libraries = [
    { id: 'lib-audio', name: 'Audiobooks', enabled: true, type: 'artist' },
    { id: 'lib-movies', name: 'Movies', enabled: true, type: 'movie' },
  ];
  getLibraryContentsImpl = async () => ({ totalSize: 0, items: [] });
  getRecentlyAddedImpl = async () => [];
  getChildrenMetadataImpl = async () => [];
  getEditionImpl = async () => null;
  getBookImpl = async () => null;
  setForceDisabled(undefined);
  mock.restoreAll();
  // Reapply prototype stubs after restoreAll
  Object.defineProperty(PlexAPI.prototype, 'getLibraryContents', {
    get() {
      return async (id: string, opts: { offset?: number; size?: number }) =>
        getLibraryContentsImpl(id, opts);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(PlexAPI.prototype, 'getRecentlyAdded', {
    get() {
      return async (
        id: string,
        opts: { addedAt: number },
        mediaType: string
      ) => getRecentlyAddedImpl(id, opts, mediaType);
    },
    set() {},
    configurable: true,
  });
  Object.defineProperty(PlexAPI.prototype, 'getChildrenMetadata', {
    get() {
      return async (key: string) => getChildrenMetadataImpl(key);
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
  settings.plex.libraries = structuredClone(originalPlexLibraries);
  setForceDisabled(originalForceDisabled);
});

describe('parsePlexAudiobookEditionId', () => {
  it('parses hc token from album folder', () => {
    assert.equal(
      parsePlexAudiobookEditionId(
        '/audiobooks/Author/2024 - Title [hc-123]/01-track.m4b'
      ),
      123
    );
  });

  it('parses token with series folder and double space before brackets', () => {
    assert.equal(
      parsePlexAudiobookEditionId(
        '/audiobooks/Author/Series/2024 - Title [Series 1]  [hc-456]/track.m4b'
      ),
      456
    );
  });

  it('returns undefined when token is missing', () => {
    assert.equal(
      parsePlexAudiobookEditionId('/audiobooks/Author/2024 - Title/track.m4b'),
      undefined
    );
  });

  it('returns undefined for hcb book-level token', () => {
    assert.equal(
      parsePlexAudiobookEditionId(
        '/audiobooks/Author/2024 - Title [hcb-123]/01-track.m4b'
      ),
      undefined
    );
  });
});

describe('parsePlexAudiobookToken', () => {
  it('parses hcb book-level token', () => {
    assert.deepEqual(
      parsePlexAudiobookToken(
        '/audiobooks/Author/2024 - Title [hcb-789]/01-track.m4b'
      ),
      { kind: 'book', bookId: 789 }
    );
  });
});

describe('getAlbumFilePath', () => {
  it('prefers track file paths', () => {
    assert.equal(
      getAlbumFilePath(
        { ratingKey: '1', title: 'Album', guid: '', addedAt: 0, updatedAt: 0, type: 'album', Media: [] } as unknown as PlexLibraryItem,
        [
          {
            ratingKey: '2',
            title: 'Track',
            guid: '',
            addedAt: 0,
            updatedAt: 0,
            type: 'track',
            Media: [{ Part: [{ file: '/a/2024 - T [hc-1]/01.m4b' }] }],
          } as unknown as PlexLibraryItem,
        ]
      ),
      '/a/2024 - T [hc-1]/01.m4b'
    );
  });
});

describe('PlexAudiobooksScanner', () => {
  it('asks Plex for albums and records when one was added', async () => {
    let requestedType: number | undefined;
    getLibraryContentsImpl = async (_id, { type }) => {
      requestedType = type;
      return {
        totalSize: 1,
        items: [
          {
            ratingKey: 'album-1',
            title: 'Book',
            addedAt: 1700000000,
            type: 'album',
            Media: [{ Part: [{ file: '/audio/A/Book [hc-77]/01.m4b' }] }],
          } as unknown as PlexLibraryItem,
        ],
      };
    };
    getEditionImpl = async () => ({
      id: 77,
      bookId: 900,
      format: 'audiobook',
      narrators: [],
      usersCount: 0,
    });

    await new PlexAudiobooksScanner(false, 'test').run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 900 },
    });
    assert.equal(requestedType, 9);
    assert.equal(media.mediaAddedAt.getTime(), 1700000000 * 1000);
  });

  it('creates missing media and marks edition available', async () => {
    getLibraryContentsImpl = async () => ({
      totalSize: 1,
      items: [
        {
          ratingKey: 'album-1',
          title: 'Book',
          guid: '',
          addedAt: 1,
          updatedAt: 1,
          type: 'album',
          Media: [],
        } as unknown as PlexLibraryItem,
      ],
    });
    getChildrenMetadataImpl = async () => [
      {
        ratingKey: 'track-1',
        title: 'Track',
        guid: '',
        addedAt: 1,
        updatedAt: 1,
        type: 'track',
        Media: [
          { Part: [{ file: '/audio/Author/2024 - Book [hc-77]/01.m4b' }] },
        ],
      } as unknown as PlexMetadata,
    ];
    getEditionImpl = async () => ({
      id: 77,
      bookId: 900,
      format: 'audiobook',
      narrators: [],
      usersCount: 0,
    });

    const scanner = new PlexAudiobooksScanner(false, 'test');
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
    assert.equal(edition.ratingKey, 'album-1');
    assert.equal(scanner.status().matched, 1);
    assert.equal(scanner.status().unrecognized, 0);
  });

  it('marks a book-level hcb token as audiobook available', async () => {
    getLibraryContentsImpl = async () => ({
      totalSize: 1,
      items: [
        {
          ratingKey: 'album-hcb',
          title: 'Book',
          guid: '',
          addedAt: 1,
          updatedAt: 1,
          type: 'album',
          Media: [],
        } as unknown as PlexLibraryItem,
      ],
    });
    getChildrenMetadataImpl = async () => [
      {
        ratingKey: 'track-hcb',
        title: 'Track',
        guid: '',
        addedAt: 1,
        updatedAt: 1,
        type: 'track',
        Media: [
          { Part: [{ file: '/audio/Author/2024 - Book [hcb-900]/01.m4b' }] },
        ],
      } as unknown as PlexMetadata,
    ];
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

    const scanner = new PlexAudiobooksScanner(false, 'test');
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
    assert.equal(editions[0].ratingKey, 'album-hcb');
    assert.equal(media.status, MediaStatus.AVAILABLE);
    assert.equal(scanner.status().matched, 1);
    assert.equal(scanner.status().unrecognized, 0);
  });

  it('re-scans an hcb album idempotently', async () => {
    getLibraryContentsImpl = async () => ({
      totalSize: 1,
      items: [
        {
          ratingKey: 'album-hcb-2',
          title: 'Book',
          guid: '',
          addedAt: 1,
          updatedAt: 1,
          type: 'album',
          Media: [],
        } as unknown as PlexLibraryItem,
      ],
    });
    getChildrenMetadataImpl = async () => [
      {
        ratingKey: 'track-hcb-2',
        title: 'Track',
        guid: '',
        addedAt: 1,
        updatedAt: 1,
        type: 'track',
        Media: [
          { Part: [{ file: '/audio/Author/2024 - Book [hcb-901]/01.m4b' }] },
        ],
      } as unknown as PlexMetadata,
    ];
    getBookImpl = async (id: number) =>
      (id === 901
        ? {
            id: 901,
            title: 'Book',
            authors: [],
            usersCount: 0,
            hasAudiobook: true,
            hasEbook: false,
            series: [],
          }
        : null) as Awaited<ReturnType<ScriptoriumAPI['getBook']>>;

    const scanner = new PlexAudiobooksScanner(false, 'test');
    await scanner.run();
    await scanner.run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 901, mediaType: MediaType.BOOK },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });
    assert.equal(editions.length, 1);
    assert.equal(editions[0].hardcoverEditionId, null);
    assert.equal(editions[0].status, MediaStatus.AVAILABLE);
  });

  it('skips unrecognized albums without hc token', async () => {
    getLibraryContentsImpl = async () => ({
      totalSize: 1,
      items: [
        {
          ratingKey: 'album-2',
          title: 'No Token',
          guid: '',
          addedAt: 1,
          updatedAt: 1,
          type: 'album',
          Media: [],
        },
      ],
    });
    getChildrenMetadataImpl = async () => [
      {
        ratingKey: 'track-2',
        title: 'Track',
        guid: '',
        addedAt: 1,
        updatedAt: 1,
        type: 'track',
        Media: [{ Part: [{ file: '/audio/Author/Book/01.m4b' }] }],
      } as unknown as PlexMetadata,
    ];

    const scanner = new PlexAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(await getRepository(Media).count(), 0);
    assert.equal(await getRepository(Edition).count(), 0);
    assert.equal(scanner.status().matched, 0);
    assert.equal(scanner.status().unrecognized, 1);
  });

  it('tolerates an empty recently-added response', async () => {
    getRecentlyAddedImpl = async () =>
      undefined as unknown as Awaited<ReturnType<typeof getRecentlyAddedImpl>>;

    const scanner = new PlexAudiobooksScanner(true, 'test');
    await scanner.run();

    assert.equal(await getRepository(Media).count(), 0);
    assert.equal(scanner.status().running, false);
  });

  it('does nothing when books are disabled', async () => {
    settings.books.enabled = false;
    getLibraryContentsImpl = async () => {
      throw new Error('should not be called');
    };

    const scanner = new PlexAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(scanner.status().running, false);
  });

  it('scans the other libraries when one is gone from Plex', async () => {
    settings.books.plexAudiobookLibraryIds = ['lib-gone', 'lib-audio'];
    settings.plex.libraries = [
      { id: 'lib-gone', name: 'Old test', enabled: false, type: 'artist' },
      { id: 'lib-audio', name: 'Audiobooks', enabled: true, type: 'artist' },
    ];
    getLibraryContentsImpl = async (id) => {
      if (id === 'lib-gone') {
        throw new Error('Request failed with status code 404');
      }
      return {
        totalSize: 1,
        items: [
          {
            ratingKey: 'album-9',
            title: 'Book',
            addedAt: 1700000000,
            type: 'album',
            Media: [{ Part: [{ file: '/audio/A/Book [hc-78]/01.m4b' }] }],
          } as unknown as PlexLibraryItem,
        ],
      };
    };
    getEditionImpl = async () => ({
      id: 78,
      bookId: 901,
      format: 'audiobook',
      narrators: [],
      usersCount: 0,
    });

    const scanner = new PlexAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(scanner.status().matched, 1);
    assert.equal(scanner.status().running, false);
    const [gone, audio] = settings.plex.libraries;
    assert.equal(gone.lastScan, undefined, 'a failed library was not scanned');
    assert.ok(audio.lastScan);
  });

  it('pauses once per 20 albums, across pages, and not at the end', async () => {
    const albums = Array.from(
      { length: 60 },
      (_, index) =>
        ({
          ratingKey: `album-${index}`,
          title: `Book ${index}`,
          type: 'album',
          Media: [{ Part: [{ file: `/audio/A/Book ${index}/01.m4b` }] }],
        }) as unknown as PlexLibraryItem
    );
    getLibraryContentsImpl = async (_id, { offset = 0, size = 50 }) => ({
      totalSize: albums.length,
      items: albums.slice(offset, offset + size),
    });
    const pausedAt: number[] = [];
    class CountingScanner extends PlexAudiobooksScanner {
      protected async sleep(): Promise<void> {
        pausedAt.push(this.status().progress);
      }
    }

    const scanner = new CountingScanner(false, 'test');
    await scanner.run();

    assert.deepEqual(pausedAt, [20, 40]);
    assert.equal(scanner.status().unrecognized, 60);
  });

  describe('with nabus', () => {
    const nabusServer = {
      id: 0,
      name: 'nabus',
      hostname: 'localhost',
      port: 8780,
      useSsl: false,
      apiKey: 'key',
      isDefault: true,
      syncEnabled: true,
      audiobookProfileId: 1,
      audiobookRootFolder: '/data/audio',
      ebookProfileId: 2,
      ebookRootFolder: '/data/books',
    };
    const album = (ratingKey: string, file: string) =>
      ({
        ratingKey,
        title: 'Book',
        type: 'album',
        Media: [{ Part: [{ file }] }],
      }) as unknown as PlexLibraryItem;
    const asins = async () =>
      (
        await getRepository(Edition).find({ order: { ratingKey: 'ASC' } })
      ).map(({ hardcoverEditionId, asin }) => [hardcoverEditionId, asin]);

    beforeEach(() => {
      settings.books.nabus = [nabusServer];
      getLibraryContentsImpl = async () => ({
        totalSize: 2,
        items: [
          album('1', '/plex/audio/A/2024 - Book [hc-32]/Book (2024).m4b'),
          album('2', '/plex/audio/B/2021 - Other [hcb-55]/Other (2021).m4b'),
        ],
      });
      getEditionImpl = async (id) => ({
        id,
        bookId: 900,
        format: 'audiobook',
        narrators: [],
        usersCount: 0,
      });
      getBookImpl = async (id) =>
        ({ id }) as Awaited<ReturnType<ScriptoriumAPI['getBook']>>;
    });

    it('saves which recording each file is, also on editions it already knew', async () => {
      const library = mock.method(
        NabusAPI.prototype,
        'getLibraryAudiobooks',
        async () => []
      );
      await new PlexAudiobooksScanner(false, 'test').run();
      assert.deepEqual(await asins(), [
        [32, null],
        [null, null],
      ]);

      library.mock.mockImplementation(async () => [
        {
          hardcoverBookId: 900,
          hardcoverEditionId: 32,
          asin: 'B0FRY',
          path: '/data/media/audio/A/2024 - Book [hc-32]/Book (2024).m4b',
        },
        {
          hardcoverBookId: 55,
          hardcoverEditionId: null,
          asin: 'B0JACK',
          path: '/data/media/audio/B/2021 - Other [hcb-55]/Other (2021).m4b',
        },
      ]);
      await new PlexAudiobooksScanner(false, 'test').run();
      assert.deepEqual(await asins(), [
        [32, 'B0FRY'],
        [null, 'B0JACK'],
      ]);
      assert.equal(library.mock.callCount(), 2, 'asked once per scan');
    });

    it('scans without nabus and keeps the recordings it knows', async () => {
      const media = await getRepository(Media).save(
        new Media({
          mediaType: MediaType.BOOK,
          hardcoverId: 900,
          status: MediaStatus.AVAILABLE,
        })
      );
      await getRepository(Edition).save(
        new Edition({
          media: Promise.resolve(media),
          hardcoverEditionId: 32,
          asin: 'B0FRY',
          format: 'audiobook',
          status: MediaStatus.AVAILABLE,
          ratingKey: '1',
        })
      );
      mock.method(NabusAPI.prototype, 'getLibraryAudiobooks', async () => {
        throw new Error('connect ECONNREFUSED');
      });

      const scanner = new PlexAudiobooksScanner(false, 'test');
      await scanner.run();

      assert.equal(scanner.status().matched, 2);
      assert.deepEqual(await asins(), [
        [32, 'B0FRY'],
        [null, null],
      ]);
    });
  });
});
