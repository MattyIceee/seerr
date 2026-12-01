import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import KavitaAPI from '@server/books/api/kavita';
import PlexAPI from '@server/api/plexapi';
import { booksEnabled } from '@server/books/lib/switch';
import { MediaStatus, MediaType } from '@server/constants/media';
import { MediaServerType } from '@server/constants/server';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';

import bookAvailabilitySync from './bookAvailabilitySync';

setupTestDb();

const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalMain = structuredClone(settings.main);
const originalJellyfin = structuredClone(settings.jellyfin);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

let getMetadataImpl: (key: string) => Promise<unknown> = async () => ({});
let getSeriesImpl: (sid: number) => Promise<unknown> = async (sid) => ({ id: sid });

Object.defineProperty(PlexAPI.prototype, 'getMetadata', {
  get() {
    return async (key: string) => getMetadataImpl(key);
  },
  set() {},
  configurable: true,
});

Object.defineProperty(KavitaAPI.prototype, 'getSeries', {
  get() {
    return async (sid: number) => getSeriesImpl(sid);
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

const saveAdmin = async (plexToken = 'plex-token'): Promise<void> => {
  await getRepository(User).save(
    getRepository(User).create({
      id: 1,
      email: 'admin@example.com',
      plexToken,
      permissions: 2,
    })
  );
};

const saveBookEdition = async (overrides: Partial<Edition> = {}) => {
  const media = await getRepository(Media).save(
    new Media({
      mediaType: MediaType.BOOK,
      hardcoverId: overrides.hardcoverEditionId ?? 100,
      status: MediaStatus.AVAILABLE,
    })
  );

  const edition = await getRepository(Edition).save(
    new Edition({
      media: Promise.resolve(media),
      hardcoverEditionId: 100,
      format: 'audiobook',
      status: MediaStatus.AVAILABLE,
      ...overrides,
    })
  );

  return { media, edition };
};

beforeEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.books.enabled = true;
  settings.books.kavita = {
    url: 'http://kavita.test',
    apiKey: 'kavita-key',
    libraryIds: [2],
  };
  settings.main = structuredClone(originalMain);
  settings.main.mediaServerType = MediaServerType.PLEX;
  settings.jellyfin = structuredClone(originalJellyfin);
  setForceDisabled(undefined);
  getMetadataImpl = async () => ({ ratingKey: 'rk' });
  getSeriesImpl = async (id: number) => ({ id, name: 'Series' });
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.main = structuredClone(originalMain);
  settings.jellyfin = structuredClone(originalJellyfin);
  setForceDisabled(originalForceDisabled);
});

describe('bookAvailabilitySync', () => {
  it('marks an edition removed from Plex as DELETED and rolls up status', async () => {
    await saveAdmin();
    const { media } = await saveBookEdition({
      ratingKey: 'plex-rk-1',
      kavitaSeriesId: null,
    });
    getMetadataImpl = async () => {
      throw new Error('404 Not Found');
    };

    await bookAvailabilitySync.run();

    const updatedMedia = await getRepository(Media).findOneOrFail({
      where: { id: media.id },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });
    assert.equal(editions[0].status, MediaStatus.DELETED);
    assert.equal(updatedMedia.status, MediaStatus.UNKNOWN);
  });

  it('marks a book-level edition removed from Plex as DELETED', async () => {
    await saveAdmin();
    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 910,
        status: MediaStatus.AVAILABLE,
      })
    );
    await getRepository(Edition).save(
      new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId: null,
        format: 'audiobook',
        status: MediaStatus.AVAILABLE,
        ratingKey: 'plex-hcb-rk',
      })
    );
    getMetadataImpl = async () => {
      throw new Error('404 Not Found');
    };

    await bookAvailabilitySync.run();

    const updatedMedia = await getRepository(Media).findOneOrFail({
      where: { id: media.id },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });
    assert.equal(editions[0].status, MediaStatus.DELETED);
    assert.equal(updatedMedia.status, MediaStatus.UNKNOWN);
  });

  it('marks an edition removed from Kavita as DELETED', async () => {
    settings.main.mediaServerType = MediaServerType.JELLYFIN;
    const { media } = await saveBookEdition({
      hardcoverEditionId: 101,
      format: 'ebook',
      ratingKey: null,
      kavitaSeriesId: 55,
    });
    getSeriesImpl = async () => null;

    await bookAvailabilitySync.run();

    const updated = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 101 },
    });
    const updatedMedia = await getRepository(Media).findOneOrFail({
      where: { id: media.id },
    });
    assert.equal(updated.status, MediaStatus.DELETED);
    assert.equal(updatedMedia.status, MediaStatus.UNKNOWN);
  });

  it('leaves edition unchanged when a server is unreachable', async () => {
    await saveAdmin();
    const { media } = await saveBookEdition({
      hardcoverEditionId: 102,
      ratingKey: 'plex-rk-2',
      kavitaSeriesId: null,
    });
    getMetadataImpl = async () => {
      throw new Error('ECONNREFUSED');
    };

    await bookAvailabilitySync.run();

    const updated = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 102 },
    });
    const updatedMedia = await getRepository(Media).findOneOrFail({
      where: { id: media.id },
    });
    assert.equal(updated.status, MediaStatus.AVAILABLE);
    assert.equal(updatedMedia.status, MediaStatus.AVAILABLE);
  });

  it('does nothing when books are disabled', async () => {
    await saveAdmin();
    settings.books.enabled = false;
    const { media } = await saveBookEdition({
      hardcoverEditionId: 103,
      ratingKey: 'plex-rk-3',
      kavitaSeriesId: null,
    });
    getMetadataImpl = async () => {
      throw new Error('404 Not Found');
    };

    await bookAvailabilitySync.run();

    const updated = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 103 },
    });
    const updatedMedia = await getRepository(Media).findOneOrFail({
      where: { id: media.id },
    });
    assert.equal(updated.status, MediaStatus.AVAILABLE);
    assert.equal(updatedMedia.status, MediaStatus.AVAILABLE);
    assert.equal(booksEnabled(), false);
  });
});
