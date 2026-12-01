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
} from './plexAudiobooks';

setupTestDb();

const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalPlexLibraries = structuredClone(settings.plex.libraries);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

let getLibraryContentsImpl: (
  id: string,
  opts: { offset?: number; size?: number }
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
let getEditionImpl: (id: number) => Promise<Awaited<ReturnType<ScriptoriumAPI['getEdition']>>> = async () => null;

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

  it('does nothing when books are disabled', async () => {
    settings.books.enabled = false;
    getLibraryContentsImpl = async () => {
      throw new Error('should not be called');
    };

    const scanner = new PlexAudiobooksScanner(false, 'test');
    await scanner.run();

    assert.equal(scanner.status().running, false);
  });
});
