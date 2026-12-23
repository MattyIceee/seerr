import type {
  KavitaLibrary,
  KavitaSeries,
  KavitaVolume,
} from '@server/books/api/kavita';
import type { ScriptoriumEdition } from '@server/books/api/scriptorium';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import KavitaScanner, {
  findSeriesIsbn,
  getKavitaEditionId,
  getKavitaFolderToken,
  normalizeIsbn,
  parseKavitaEditionId,
  parseKavitaFolderToken,
  type KavitaScanClients,
} from './kavita';

setupTestDb();

const settings = getSettings();
const originalBooks = structuredClone(settings.books);

const EBOOK_EDITION = {
  id: 555,
  bookId: 777,
  format: 'ebook',
  narrators: [],
  usersCount: 0,
} as ScriptoriumEdition;

const AUDIOBOOK_EDITION = {
  ...EBOOK_EDITION,
  id: 556,
  format: 'audiobook',
} as ScriptoriumEdition;

interface Fixture {
  libraries: KavitaLibrary[];
  recentSeries: KavitaSeries[];
  librarySeries: Record<number, KavitaSeries[]>;
  volumes: Record<number, KavitaVolume[]>;
  lookup: (value: string) => Awaited<
    ReturnType<KavitaScanClients['scriptorium']['lookup']>
  >;
  editions: Record<number, ScriptoriumEdition>;
  books?: Record<number, { id: number }>;
}

let fixture: Fixture;
let calls: {
  libraryScans: number[];
  recentScans: number[];
  volumeLookups: number[];
  isbnLookups: string[];
  editionLookups: number[];
};

const buildClients = (): KavitaScanClients => ({
  kavita: {
    getLibraries: async () => fixture.libraries,
    getRecentlyAddedSeries: async (libraryId: number, page: number) => {
      calls.recentScans.push(libraryId);
      return page === 1 ? fixture.recentSeries : [];
    },
    getLibrarySeries: async (libraryId: number, page: number) => {
      calls.libraryScans.push(libraryId);
      return page === 1 ? (fixture.librarySeries[libraryId] ?? []) : [];
    },
    getVolumes: async (seriesId: number) => {
      calls.volumeLookups.push(seriesId);
      return fixture.volumes[seriesId] ?? [];
    },
  } as unknown as KavitaScanClients['kavita'],
  scriptorium: {
    lookup: async ({ value }: { value: string }) => {
      calls.isbnLookups.push(value);
      return fixture.lookup(value);
    },
    getEdition: async (id: number) => {
      calls.editionLookups.push(id);
      return fixture.editions[id] ?? null;
    },
    getBook: async (id: number) => fixture.books?.[id] ?? null,
  } as unknown as KavitaScanClients['scriptorium'],
});

const series = (
  id: number,
  overrides: Partial<KavitaSeries> = {}
): KavitaSeries => ({
  id,
  name: `Series ${id}`,
  libraryId: 2,
  folderPath: '/books/Author/Title [hc-555]',
  lowestFolderPath: null,
  lastChapterAddedUtc: null,
  ...overrides,
});

const scanner = (isRecentOnly = false) =>
  new KavitaScanner(isRecentOnly, 'Test Kavita Scan', buildClients);

beforeEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.books.enabled = true;
  settings.books.kavita = {
    url: 'http://kavita.test',
    apiKey: 'kavita-test-key',
    libraryIds: [2],
  };
  fixture = {
    libraries: [{ id: 2, name: 'Ebooks', type: 2 }],
    recentSeries: [],
    librarySeries: {},
    volumes: {},
    lookup: () => ({
      scheme: 'isbn',
      value: '',
      found: false,
    }),
    editions: { 555: EBOOK_EDITION },
  };
  calls = {
    libraryScans: [],
    recentScans: [],
    volumeLookups: [],
    isbnLookups: [],
    editionLookups: [],
  };
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
});

describe('parseKavitaEditionId', () => {
  it('reads the token from the series folder', () => {
    assert.equal(
      parseKavitaEditionId('/book/Author/2024 - Title [hc-123]'),
      123
    );
  });

  it('is case-insensitive and accepts Windows separators', () => {
    assert.equal(
      parseKavitaEditionId('E:\\book\\Author\\2024 - Title [HC-9]'),
      9
    );
  });

  it('ignores a token that only appears in a parent folder', () => {
    assert.equal(
      parseKavitaEditionId('/book/[hc-1]/Author/Title'),
      undefined
    );
  });

  it('returns undefined when the token is missing', () => {
    assert.equal(parseKavitaEditionId('/book/Author/Title'), undefined);
  });
});

describe('getKavitaEditionId', () => {
  it('falls back to lowestFolderPath', () => {
    assert.equal(
      getKavitaEditionId({
        folderPath: '/book/Author/Series',
        lowestFolderPath: '/book/Author/Series/2024 - Title [hc-42]',
      }),
      42
    );
  });
});

describe('parseKavitaFolderToken', () => {
  it('parses hcb token from series folder', () => {
    assert.deepEqual(parseKavitaFolderToken('/book/Author/Title [hcb-77]'), {
      kind: 'book',
      bookId: 77,
    });
  });

  it('prefers hc token and ignores hcb for edition parser', () => {
    assert.equal(
      parseKavitaEditionId('/book/Author/Title [hcb-77]'),
      undefined
    );
  });
});

describe('getKavitaFolderToken', () => {
  it('falls back to lowestFolderPath', () => {
    assert.deepEqual(
      getKavitaFolderToken({
        folderPath: '/book/Author/Series',
        lowestFolderPath: '/book/Author/Series/2024 - Title [hcb-88]',
      }),
      { kind: 'book', bookId: 88 }
    );
  });
});

describe('ISBN helpers', () => {
  it('normalizes separators and rejects malformed values', () => {
    assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
    assert.equal(normalizeIsbn('0-306-40615-2'), '0306406152');
    assert.equal(normalizeIsbn('12345'), undefined);
    assert.equal(normalizeIsbn(null), undefined);
  });

  it('takes the first valid ISBN across volumes and chapters', () => {
    const isbn = findSeriesIsbn([
      {
        id: 1,
        seriesId: 1,
        chapters: [{ id: 1, isbn: 'not-an-isbn' }, { id: 2 }],
      },
      {
        id: 2,
        seriesId: 1,
        chapters: [{ id: 3, isbn: '978-0-306-40615-7' }],
      },
    ]);

    assert.equal(isbn, '9780306406157');
  });
});

describe('KavitaScanner', () => {
  it('records when Kavita added the book, read as UTC', async () => {
    fixture.librarySeries[2] = [
      series(61, { lastChapterAddedUtc: '2024-05-01T10:00:00' }),
    ];

    await scanner().run();

    const media = await getRepository(Media).findOneOrFail({
      where: { mediaType: MediaType.BOOK },
    });
    assert.equal(media.mediaAddedAt.toISOString(), '2024-05-01T10:00:00.000Z');
  });

  it('matches a [hcb-] token and marks the book ebook availability', async () => {
    fixture.librarySeries[2] = [series(60, { folderPath: '/b/A/T [hcb-777]' })];
    fixture.books = { 777: { id: 777 } };

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 777, mediaType: MediaType.BOOK },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });

    assert.equal(editions.length, 1);
    assert.equal(editions[0].hardcoverEditionId, null);
    assert.equal(editions[0].format, 'ebook');
    assert.equal(editions[0].status, MediaStatus.AVAILABLE);
    assert.equal(editions[0].kavitaSeriesId, 60);
    assert.equal(media.status, MediaStatus.AVAILABLE);
    assert.deepEqual(calls.volumeLookups, []);
    assert.equal(kavitaScanner.status().matched, 1);
  });

  it('re-scans an hcb series idempotently', async () => {
    fixture.librarySeries[2] = [series(61, { folderPath: '/b/A/T [hcb-778]' })];
    fixture.books = { 778: { id: 778 } };

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();
    await kavitaScanner.run();

    const media = await getRepository(Media).findOneOrFail({
      where: { hardcoverId: 778, mediaType: MediaType.BOOK },
    });
    const editions = await getRepository(Edition).find({
      where: { media: { id: media.id } },
    });
    assert.equal(editions.length, 1);
    assert.equal(editions[0].hardcoverEditionId, null);
    assert.equal(editions[0].status, MediaStatus.AVAILABLE);
  });

  it('matches a [hc-] token and marks the ebook edition available', async () => {
    fixture.librarySeries[2] = [series(10, { folderPath: '/b/A/T [hc-555]' })];

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();

    const edition = await getRepository(Edition).findOne({
      where: { hardcoverEditionId: 555 },
      relations: { media: true },
    });
    assert.ok(edition);
    assert.equal(edition.format, 'ebook');
    assert.equal(edition.status, MediaStatus.AVAILABLE);
    assert.equal(edition.kavitaSeriesId, 10);

    const media = await edition.media;
    assert.equal(media.hardcoverId, 777);
    assert.equal(media.mediaType, MediaType.BOOK);
    assert.equal(media.status, MediaStatus.AVAILABLE);
    assert.deepEqual(calls.volumeLookups, []);
    assert.equal(kavitaScanner.status().matched, 1);
  });

  it('falls back to a chapter ISBN when the folder has no token', async () => {
    fixture.librarySeries[2] = [series(11, { folderPath: '/b/A/Untagged' })];
    fixture.volumes[11] = [
      {
        id: 1,
        seriesId: 11,
        chapters: [{ id: 1, isbn: '978-0-306-40615-7' }],
      },
    ];
    fixture.lookup = (value) => ({
      scheme: 'isbn',
      value,
      found: true,
      edition: EBOOK_EDITION,
    });

    await scanner(false).run();

    assert.deepEqual(calls.isbnLookups, ['9780306406157']);
    const edition = await getRepository(Edition).findOne({
      where: { hardcoverEditionId: 555 },
    });
    assert.equal(edition?.kavitaSeriesId, 11);
    assert.equal(edition?.status, MediaStatus.AVAILABLE);
  });

  it('skips a series with neither a token nor an ISBN', async () => {
    fixture.librarySeries[2] = [series(12, { folderPath: '/b/A/Untagged' })];

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();

    assert.deepEqual(calls.isbnLookups, []);
    assert.equal(kavitaScanner.status().unrecognized, 1);
    assert.equal(kavitaScanner.status().matched, 0);
    assert.equal(await getRepository(Edition).count(), 0);
  });

  it('skips a series whose ISBN scriptorium does not know', async () => {
    fixture.librarySeries[2] = [series(13, { folderPath: '/b/A/Untagged' })];
    fixture.volumes[13] = [
      { id: 1, seriesId: 13, chapters: [{ id: 1, isbn: '9780306406157' }] },
    ];
    fixture.lookup = (value) => ({
      scheme: 'isbn',
      value,
      found: false,
    });

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();

    assert.equal(kavitaScanner.status().unrecognized, 1);
    assert.equal(await getRepository(Edition).count(), 0);
  });

  it('skips a token that points at an audiobook edition', async () => {
    fixture.librarySeries[2] = [series(14, { folderPath: '/b/A/T [hc-556]' })];
    fixture.editions[556] = AUDIOBOOK_EDITION;

    const kavitaScanner = scanner(false);
    await kavitaScanner.run();

    assert.equal(kavitaScanner.status().unrecognized, 1);
    assert.equal(await getRepository(Edition).count(), 0);
    assert.equal(await getRepository(Media).count(), 0);
  });

  it('scans only Book libraries that are selected', async () => {
    fixture.libraries = [
      { id: 1, name: 'Manga', type: 0 },
      { id: 2, name: 'Ebooks', type: 2 },
    ];
    settings.books.kavita.libraryIds = [1, 2];
    fixture.librarySeries[2] = [series(15)];
    fixture.librarySeries[1] = [series(16, { libraryId: 1 })];

    await scanner(false).run();

    assert.deepEqual(calls.libraryScans, [2]);
  });

  it('stops an incremental scan at the first series older than the cutoff', async () => {
    const now = new Date().toISOString();
    fixture.recentSeries = [
      series(20, {
        folderPath: '/b/A/New [hc-555]',
        lastChapterAddedUtc: now,
      }),
      series(21, {
        folderPath: '/b/A/Old [hc-999]',
        lastChapterAddedUtc: '2001-01-01T00:00:00Z',
      }),
    ];

    const kavitaScanner = scanner(true);
    await kavitaScanner.run();

    assert.deepEqual(calls.recentScans, [2]);
    const editions = await getRepository(Edition).find();
    assert.deepEqual(
      editions.map((edition) => edition.hardcoverEditionId),
      [555]
    );
  });

  it('does nothing when books are disabled', async () => {
    settings.books.enabled = false;
    fixture.librarySeries[2] = [series(30)];

    await scanner(false).run();

    assert.deepEqual(calls.libraryScans, []);
  });

  it('does nothing when Kavita is not configured', async () => {
    settings.books.kavita = { url: '', apiKey: '', libraryIds: [2] };
    fixture.librarySeries[2] = [series(31)];

    await scanner(false).run();

    assert.deepEqual(calls.libraryScans, []);
  });
});
