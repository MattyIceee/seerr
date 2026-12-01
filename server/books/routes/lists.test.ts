import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import type {
  ScriptoriumBookSummary,
  ScriptoriumListPage,
  ScriptoriumListSummary,
} from '@server/books/api/scriptorium';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import request from 'supertest';
import bookRoutes from './index';
import { createBookListRoutes } from './lists';

const BOOK: ScriptoriumBookSummary = {
  id: 123,
  title: 'Test Book',
  subtitle: null,
  authors: [{ id: 1, name: 'Test Author' }],
  releaseYear: 2026,
  coverUrl: null,
  rating: 4.5,
  usersCount: 10,
  hasAudiobook: true,
  hasEbook: false,
  series: [],
};

const LISTS: ScriptoriumListSummary[] = [
  {
    slug: 'hardcover-trending',
    name: 'Trending on Hardcover',
    kind: 'trending',
    formatScope: 'any',
    source: 'hardcover',
    refreshedAt: '2026-11-29T00:00:00Z',
    attribution: null,
  },
  {
    slug: 'nyt-audio-fiction',
    name: 'Audio Fiction',
    kind: 'bestseller',
    formatScope: 'audiobook',
    source: 'nyt',
    refreshedAt: '2026-11-29T00:00:00Z',
    attribution: 'Data provided by The New York Times',
  },
];

const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

let actingUser: User | undefined;
let listsResult: ScriptoriumListSummary[];
let listResult: ScriptoriumListPage | null;
let listError: Error | undefined;
let getListsCalls: number;
let getListCalls: { slug: string; page: number }[];

const client = {
  getLists: async (): Promise<ScriptoriumListSummary[]> => {
    getListsCalls += 1;
    return structuredClone(listsResult);
  },
  getList: async (
    slug: string,
    page = 1
  ): Promise<ScriptoriumListPage | null> => {
    getListCalls.push({ slug, page });
    if (listError) {
      throw listError;
    }
    return listResult === null ? null : structuredClone(listResult);
  },
};

const createApp = (router: express.Router, prefix = '/api/v1/book') => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = actingUser;
    next();
  });
  app.use(prefix, router);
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
  return app;
};

const app = createApp(
  createBookListRoutes(() => client),
  '/api/v1/book/lists'
);
const guardedApp = createApp(bookRoutes);

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

setupTestDb();

beforeEach(async () => {
  settings.books = {
    ...structuredClone(originalBooks),
    enabled: true,
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'test-key' },
  };
  setForceDisabled(undefined);
  actingUser = await getRepository(User).findOneByOrFail({
    email: 'admin@seerr.dev',
  });
  listsResult = structuredClone(LISTS);
  listResult = {
    ...LISTS[1],
    page: 2,
    totalPages: 3,
    totalResults: 2,
    results: [
      { rank: 1, ...BOOK },
      { rank: 4, ...BOOK, id: 456, title: 'Other Book' },
    ],
  };
  listError = undefined;
  getListsCalls = 0;
  getListCalls = [];
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
  setForceDisabled(originalForceDisabled);
});

describe('GET /api/v1/book/lists', () => {
  it('returns the lists and attribution supplied by scriptorium', async () => {
    const res = await request(app).get('/api/v1/book/lists');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, LISTS);
    assert.equal(getListsCalls, 1);
  });

  it('returns 404 without calling scriptorium when books are off', async () => {
    settings.books.enabled = false;

    const lists = await request(guardedApp).get('/api/v1/book/lists');
    const list = await request(guardedApp).get(
      '/api/v1/book/lists/hardcover-trending'
    );

    assert.equal(lists.status, 404);
    assert.deepEqual(lists.body, { message: 'Books are disabled' });
    assert.equal(list.status, 404);
    assert.deepEqual(list.body, { message: 'Books are disabled' });
    assert.equal(getListsCalls, 0);
    assert.equal(getListCalls.length, 0);
  });
});

describe('GET /api/v1/book/lists/:slug', () => {
  it('forwards the page and returns books with matching local media info', async () => {
    const media = await getRepository(Media).save(
      new Media({
        hardcoverId: BOOK.id,
        mediaType: MediaType.BOOK,
        status: MediaStatus.AVAILABLE,
      })
    );

    const res = await request(app).get(
      '/api/v1/book/lists/hardcover-trending?page=2'
    );

    assert.equal(res.status, 200);
    assert.deepEqual(getListCalls, [{ slug: 'hardcover-trending', page: 2 }]);
    assert.equal(res.body.page, 2);
    assert.equal(res.body.totalPages, 3);
    assert.equal(res.body.totalResults, 2);
    assert.equal(res.body.attribution, 'Data provided by The New York Times');
    assert.equal(res.body.slug, 'nyt-audio-fiction');
    assert.equal(res.body.results.length, 2);
    assert.equal(res.body.results[0].rank, 1);
    assert.equal(res.body.results[1].rank, 4);
    assert.equal(res.body.results[1].mediaInfo, undefined);
    assert.equal(res.body.results[0].id, BOOK.id);
    assert.equal(res.body.results[0].mediaType, 'book');
    assert.equal(res.body.results[0].mediaInfo.id, media.id);
    assert.equal(res.body.results[0].mediaInfo.hardcoverId, BOOK.id);
    assert.equal(res.body.results[0].mediaInfo.status, MediaStatus.AVAILABLE);
  });

  it('defaults to page one', async () => {
    const res = await request(app).get('/api/v1/book/lists/hardcover-trending');

    assert.equal(res.status, 200);
    assert.deepEqual(getListCalls, [{ slug: 'hardcover-trending', page: 1 }]);
    assert.equal(res.body.results.length, 2);
    assert.equal(res.body.results[0].mediaInfo, undefined);
  });

  it('rejects invalid pages before calling scriptorium', async () => {
    const res = await request(app).get(
      '/api/v1/book/lists/hardcover-trending?page=0'
    );

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { message: 'Invalid page number.' });
    assert.equal(getListCalls.length, 0);
  });

  it('returns 404 when scriptorium does not know the list', async () => {
    listResult = null;

    const res = await request(app).get('/api/v1/book/lists/missing');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Book list not found.' });
  });

  it('returns a sanitized error when scriptorium fails', async () => {
    listError = new Error('upstream failure');

    const res = await request(app).get('/api/v1/book/lists/hardcover-trending');

    assert.equal(res.status, 500);
    assert.deepEqual(res.body, {
      message: 'Unable to retrieve the book list.',
    });
  });
});
