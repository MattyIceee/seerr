import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import {
  ScriptoriumError,
  type ScriptoriumAuthor,
  type ScriptoriumBook,
  type ScriptoriumBookSummary,
  type ScriptoriumEdition,
  type ScriptoriumPagedResponse,
  type ScriptoriumSeries,
} from '@server/books/api/scriptorium';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import request from 'supertest';
import { createBookDetailsRoutes, type BookScriptoriumClient } from './details';
import { createBookRoutes } from './index';

const makeSummary = (
  id: number,
  title: string,
  series: ScriptoriumBookSummary['series'] = []
): ScriptoriumBookSummary => ({
  id,
  title,
  subtitle: null,
  authors: [{ id: 1, name: 'Test Author' }],
  releaseYear: 2026,
  coverUrl: null,
  rating: 4.5,
  usersCount: 10,
  hasAudiobook: true,
  hasEbook: true,
  series,
});

const makeEdition = (
  id: number,
  format: ScriptoriumEdition['format']
): ScriptoriumEdition => ({
  id,
  bookId: 123,
  format,
  title: null,
  asin: null,
  isbn13: null,
  isbn10: null,
  audioSeconds: format === 'audiobook' ? 3600 : null,
  pages: format === 'ebook' ? 320 : null,
  language: 'en',
  publisher: 'Test Publisher',
  releaseDate: '2026-01-01',
  editionFormat: null,
  narrators: format === 'audiobook' ? ['Test Narrator'] : [],
  usersCount: 5,
  coverUrl: null,
});

const BOOK: ScriptoriumBook = {
  ...makeSummary(123, 'Test Book', [
    { id: 9, name: 'Test Series', position: 1 },
  ]),
  description: 'A test book.',
  pages: 320,
  audioSeconds: 3600,
  ratingsCount: 4,
  tags: [{ slug: 'fiction', name: 'Fiction', type: 'genre' }],
  similarIds: [456],
  editions: {
    audiobook: [makeEdition(10, 'audiobook'), makeEdition(11, 'audiobook')],
    ebook: [makeEdition(20, 'ebook')],
  },
  preferredEditions: { audiobook: 10, ebook: 20 },
  fetchedAt: '2026-01-01T00:00:00.000Z',
};

const AUTHOR: ScriptoriumAuthor = {
  id: 1,
  name: 'Test Author',
  bio: 'A test author.',
  bornYear: 1980,
  deathYear: null,
  booksCount: 2,
  coverUrl: null,
};

const SERIES: ScriptoriumSeries = {
  id: 9,
  name: 'Test Series',
  authorName: 'Test Author',
  booksCount: 2,
  primaryBooksCount: 2,
  isCompleted: false,
  books: [
    makeSummary(456, 'Second Book', [
      { id: 9, name: 'Test Series', position: 2 },
    ]),
    makeSummary(123, 'First Book', [
      { id: 9, name: 'Test Series', position: 1 },
    ]),
  ],
};

let actingUser: User | undefined;
let client: BookScriptoriumClient;
const getBookClientMock = mock.fn(
  async (): Promise<ScriptoriumBook | null> => BOOK
);
const getBookMock = getBookClientMock.mock;
const getAuthorClientMock = mock.fn(
  async (): Promise<ScriptoriumAuthor | null> => AUTHOR
);
const getAuthorMock = getAuthorClientMock.mock;
const getAuthorBooksClientMock = mock.fn(
  async (): Promise<ScriptoriumPagedResponse<ScriptoriumBookSummary>> => ({
    page: 1,
    totalPages: 1,
    totalResults: 2,
    results: [BOOK, makeSummary(456, 'Second Book')],
  })
);
const getAuthorBooksMock = getAuthorBooksClientMock.mock;
const getSeriesClientMock = mock.fn(
  async (): Promise<ScriptoriumSeries | null> => SERIES
);
const getSeriesMock = getSeriesClientMock.mock;
const getSimilarClientMock = mock.fn(
  async (): Promise<ScriptoriumPagedResponse<ScriptoriumBookSummary>> => ({
    page: 1,
    totalPages: 1,
    totalResults: 1,
    results: [makeSummary(456, 'Second Book')],
  })
);
const getSimilarMock = getSimilarClientMock.mock;

const app = express();
app.use(
  OpenApiValidator.middleware({
    apiSpec: resolve(process.cwd(), 'seerr-api.yml'),
    validateRequests: true,
    validateResponses: false,
  })
);
app.use(express.json());
app.use((req, _res, next) => {
  req.user = actingUser;
  next();
});
app.use(
  '/api/v1/book',
  createBookRoutes(createBookDetailsRoutes(() => client))
);
app.use(
  (
    err: { status?: number; message?: string },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (res.headersSent) {
      return next(err);
    }

    res.status(err.status ?? 500).json({ message: err.message });
  }
);

const get = (path: string) =>
  request(app).get(path).set('X-Api-Key', 'test-api-key');

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

setupTestDb();

beforeEach(async () => {
  settings.books.enabled = true;
  setForceDisabled(undefined);
  actingUser = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
  client = {
    getBook: getBookClientMock,
    getAuthor: getAuthorClientMock,
    getAuthorBooks: getAuthorBooksClientMock,
    getSeries: getSeriesClientMock,
    getSimilar: getSimilarClientMock,
    getBookAudiobooks: mock.fn(async () => []),
  };
  getBookMock.resetCalls();
  getAuthorMock.resetCalls();
  getAuthorBooksMock.resetCalls();
  getSeriesMock.resetCalls();
  getSimilarMock.resetCalls();
  getBookMock.mockImplementation(async () => BOOK);
  getAuthorMock.mockImplementation(async () => AUTHOR);
  getAuthorBooksMock.mockImplementation(
    async (): Promise<ScriptoriumPagedResponse<ScriptoriumBookSummary>> => ({
      page: 1,
      totalPages: 1,
      totalResults: 2,
      results: [BOOK, makeSummary(456, 'Second Book')],
    })
  );
  getSeriesMock.mockImplementation(async () => SERIES);
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setForceDisabled(originalForceDisabled);
});

const seedRequestedBook = async (
  mediaStatus = MediaStatus.PARTIALLY_AVAILABLE,
  audiobookStatus = MediaStatus.AVAILABLE
) => {
  const media = await getRepository(Media).save(
    new Media({
      mediaType: MediaType.BOOK,
      hardcoverId: BOOK.id,
      status: mediaStatus,
    })
  );
  await getRepository(Edition).save([
    new Edition({
      media: Promise.resolve(media),
      hardcoverEditionId: 10,
      format: 'audiobook',
      status: audiobookStatus,
    }),
    new Edition({
      media: Promise.resolve(media),
      hardcoverEditionId: 11,
      format: 'audiobook',
      status: MediaStatus.PENDING,
    }),
  ]);
  const mediaRequest = await getRepository(MediaRequest).save(
    new MediaRequest({
      media,
      type: MediaType.BOOK,
      status: MediaRequestStatus.PENDING,
      requestedBy: actingUser,
    })
  );
  await getRepository(EditionRequest).save(
    new EditionRequest({
      request: mediaRequest,
      format: 'audiobook',
      hardcoverEditionId: 10,
      status: MediaRequestStatus.PENDING,
    })
  );
};

describe('GET /api/v1/book/:hardcoverId/similar', () => {
  it('returns similar book summaries', async () => {
    const res = await get('/api/v1/book/123/similar?page=2');

    assert.equal(res.status, 200);
    assert.deepEqual(getSimilarMock.calls[0].arguments, [123, 2]);
    assert.equal(res.body.results[0].mediaType, 'book');
    assert.equal(res.body.results[0].id, 456);
  });

  it('returns 404 when books are disabled', async () => {
    settings.books.enabled = false;

    const res = await get('/api/v1/book/123/similar');

    assert.equal(res.status, 404);
  });

  it('maps an upstream 404 to 404', async () => {
    getSimilarMock.mockImplementationOnce(async () => {
      throw new ScriptoriumError(404, 'missing');
    });

    const res = await get('/api/v1/book/123/similar');

    assert.equal(res.status, 404);
  });
});

describe('GET /api/v1/book/:hardcoverId/audiobooks', () => {
  const candidates = [
    {
      asin: 'B0MERGED',
      title: 'Merged Audio',
      authors: ['Author'],
      narrators: ['Narrator'],
      hardcoverEditionId: 10,
    },
    {
      asin: 'B0ONLY',
      title: 'Audible Only',
      authors: ['Author'],
      narrators: ['Narrator'],
      runtimeMin: 90,
    },
  ];

  it('links choices to Hardcover editions and carries their local status', async () => {
    await seedRequestedBook();
    client.getBookAudiobooks = mock.fn(async () => candidates);

    const res = await get('/api/v1/book/123/audiobooks');

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.map(
        (choice: {
          asin: string;
          hardcoverEditionId: number | null;
          status?: number;
          audioSeconds: number;
        }) => [
          choice.asin,
          choice.hardcoverEditionId,
          choice.status,
          choice.audioSeconds,
        ]
      ),
      [
        ['B0MERGED', 10, MediaStatus.AVAILABLE, 3600],
        ['B0ONLY', null, undefined, 5400],
      ]
    );
  });

  it("passes on Audible's rating, and copes with a scriptorium without ratings", async () => {
    client.getBookAudiobooks = mock.fn(async () => [
      { ...candidates[0], rating: 4.8, ratingsCount: 98923, titleMatch: true },
      candidates[1],
    ]);

    const res = await get('/api/v1/book/123/audiobooks');

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.map(
        (choice: {
          rating: number | null;
          ratingsCount: number;
          titleMatch: boolean;
        }) => [choice.rating, choice.ratingsCount, choice.titleMatch]
      ),
      [
        [4.8, 98923, true],
        [null, 0, false],
      ]
    );
  });

  const seedAudiobooks = async (
    editions: { hardcoverEditionId: number | null; asin?: string }[]
  ) => {
    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: BOOK.id,
        status: MediaStatus.AVAILABLE,
      })
    );
    await getRepository(Edition).save(
      editions.map(
        (edition) =>
          new Edition({
            ...edition,
            media: Promise.resolve(media),
            format: 'audiobook',
            status: MediaStatus.AVAILABLE,
          })
      )
    );
    client.getBookAudiobooks = mock.fn(async () => candidates);
    const res = await get('/api/v1/book/123/audiobooks');

    return res.body.map(
      (choice: {
        asin: string;
        hardcoverEditionId: number | null;
        status?: number;
      }) => [choice.asin, choice.hardcoverEditionId, choice.status]
    );
  };

  it('marks the recording the library has, not the edition it is filed under', async () => {
    // Filed under edition 10, which Hardcover links to another recording.
    assert.deepEqual(
      await seedAudiobooks([{ hardcoverEditionId: 10, asin: 'B0ONLY' }]),
      [
        ['B0MERGED', 10, undefined],
        ['B0ONLY', 10, MediaStatus.AVAILABLE],
      ]
    );
  });

  it('marks a recording Hardcover does not list at all', async () => {
    assert.deepEqual(
      await seedAudiobooks([{ hardcoverEditionId: null, asin: 'B0ONLY' }]),
      [
        ['B0MERGED', 10, undefined],
        ['B0ONLY', null, MediaStatus.AVAILABLE],
      ]
    );
  });

  it('falls back to the Hardcover edition when its recording is not listed', async () => {
    assert.deepEqual(
      await seedAudiobooks([{ hardcoverEditionId: 10, asin: 'B0DELISTED' }]),
      [
        ['B0MERGED', 10, MediaStatus.AVAILABLE],
        ['B0ONLY', null, undefined],
      ]
    );
  });

  it('returns an empty list when Audible has no candidates', async () => {
    const res = await get('/api/v1/book/123/audiobooks');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  });

  it('returns 503 when the lookup fails', async () => {
    client.getBookAudiobooks = mock.fn(async () => {
      throw new ScriptoriumError(503, 'throttled');
    });

    const res = await get('/api/v1/book/123/audiobooks');

    assert.equal(res.status, 503);
  });

  it('returns 404 for an unknown book', async () => {
    getBookMock.mockImplementationOnce(async () => null);

    const res = await get('/api/v1/book/123/audiobooks');

    assert.equal(res.status, 404);
  });
});

describe('GET /api/v1/book/:hardcoverId', () => {
  it('never waits on Audible: the book is served without its audiobook choices', async () => {
    const getBookAudiobooks = mock.fn(async () => []);
    client.getBookAudiobooks = getBookAudiobooks;

    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 200);
    assert.equal(getBookAudiobooks.mock.callCount(), 0);
    assert.equal(res.body.audioChoices, undefined);
  });

  it('returns grouped editions without local media', async () => {
    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 200);
    assert.equal(res.body.title, BOOK.title);
    assert.equal(res.body.description, BOOK.description);
    assert.deepEqual(res.body.preferredEditions, BOOK.preferredEditions);
    assert.deepEqual(
      res.body.editions.audiobook.map((edition: { id: number }) => edition.id),
      [10, 11]
    );
    assert.deepEqual(
      res.body.editions.ebook.map((edition: { id: number }) => edition.id),
      [20]
    );
    assert.equal(res.body.editions.audiobook[0].status, undefined);
    assert.equal(res.body.mediaInfo, undefined);
  });

  it('merges requested local status', async () => {
    await seedRequestedBook(MediaStatus.PENDING, MediaStatus.PENDING);

    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 200);
    assert.equal(res.body.mediaInfo.status, MediaStatus.PENDING);
    assert.deepEqual(
      res.body.editions.audiobook.map(
        (edition: { status?: number }) => edition.status
      ),
      [MediaStatus.PENDING, MediaStatus.PENDING]
    );
    assert.equal(res.body.mediaInfo.requests.length, 1);
  });

  it('merges local status, requests, editions, and download status', async () => {
    await seedRequestedBook();

    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 200);
    assert.equal(res.body.mediaInfo.hardcoverId, 123);
    assert.equal(res.body.mediaInfo.status, MediaStatus.PARTIALLY_AVAILABLE);
    assert.deepEqual(
      res.body.editions.audiobook.map(
        (edition: { id: number; status?: number }) => [
          edition.id,
          edition.status,
        ]
      ),
      [
        [10, MediaStatus.AVAILABLE],
        [11, MediaStatus.PENDING],
      ]
    );
    assert.equal(res.body.editions.ebook[0].status, undefined);
    assert.equal(res.body.mediaInfo.editions.length, 2);
    assert.deepEqual(res.body.mediaInfo.downloadStatus, []);
    assert.equal(res.body.mediaInfo.requests.length, 1);
    assert.equal(res.body.mediaInfo.requests[0].type, MediaType.BOOK);
    assert.equal(res.body.mediaInfo.requests[0].editionRequests.length, 1);
    assert.equal(
      res.body.mediaInfo.requests[0].editionRequests[0].hardcoverEditionId,
      10
    );
    assert.equal(res.body.mediaInfo.requests[0].requestedBy.email, undefined);
    assert.equal(
      res.body.mediaInfo.requests[0].requestedBy.plexToken,
      undefined
    );
  });

  it('maps a missing book to 404', async () => {
    getBookMock.mockImplementation(async () => null);

    const res = await get('/api/v1/book/999');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Book not found.' });
  });

  it('maps scriptorium failures to 503', async () => {
    getBookMock.mockImplementation(async () => {
      throw new ScriptoriumError(
        503,
        'Unable to communicate with scriptorium.'
      );
    });

    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { message: 'Scriptorium is unavailable.' });
  });

  it('does not call scriptorium when books are disabled', async () => {
    settings.books.enabled = false;

    const res = await get('/api/v1/book/123');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Books are disabled' });
    assert.equal(getBookMock.callCount(), 0);
  });
});

describe('GET /api/v1/book/author/:id', () => {
  it('returns author details', async () => {
    const res = await get('/api/v1/book/author/1');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, AUTHOR);
  });

  it('maps a missing author to 404', async () => {
    getAuthorMock.mockImplementation(async () => null);

    const res = await get('/api/v1/book/author/999');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Author not found.' });
  });
});

describe('GET /api/v1/book/author/:id/books', () => {
  it('returns paged summaries with local media information', async () => {
    await seedRequestedBook();

    const res = await get('/api/v1/book/author/1/books').query({ page: 2 });

    assert.equal(res.status, 200);
    assert.deepEqual(getAuthorBooksMock.calls[0].arguments, [1, 2]);
    assert.equal(res.body.page, 1);
    assert.equal(res.body.totalPages, 1);
    assert.equal(res.body.totalResults, 2);
    assert.equal(res.body.results.length, 2);
    assert.equal(res.body.results[0].mediaType, 'book');
    assert.equal(res.body.results[0].mediaInfo.hardcoverId, 123);
    assert.equal(res.body.results[1].mediaInfo, undefined);
  });

  it('maps scriptorium 404 and unavailable errors', async () => {
    getAuthorBooksMock.mockImplementation(async () => {
      throw new ScriptoriumError(404, 'Not found.');
    });
    const missing = await get('/api/v1/book/author/999/books');
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { message: 'Author not found.' });

    getAuthorBooksMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    const unavailable = await get('/api/v1/book/author/1/books');
    assert.equal(unavailable.status, 503);
    assert.deepEqual(unavailable.body, {
      message: 'Scriptorium is unavailable.',
    });
  });
});

describe('GET /api/v1/book/series/:id', () => {
  it('returns books in series order with local media information', async () => {
    await seedRequestedBook();

    const res = await get('/api/v1/book/series/9');

    assert.equal(res.status, 200);
    assert.equal(res.body.id, 9);
    assert.deepEqual(
      res.body.books.map((book: { id: number; position: number }) => [
        book.id,
        book.position,
      ]),
      [
        [123, 1],
        [456, 2],
      ]
    );
    assert.equal(res.body.books[0].mediaInfo.hardcoverId, 123);
    assert.equal(res.body.books[1].mediaInfo, undefined);
  });

  it('maps a missing series to 404', async () => {
    getSeriesMock.mockImplementation(async () => null);

    const res = await get('/api/v1/book/series/999');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Series not found.' });
  });

  it('maps scriptorium failures to 503', async () => {
    getSeriesMock.mockImplementation(async () => {
      throw new ScriptoriumError(0, 'Unable to communicate with scriptorium.');
    });

    const res = await get('/api/v1/book/series/9');

    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { message: 'Scriptorium is unavailable.' });
  });
});
