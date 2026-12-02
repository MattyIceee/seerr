import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import ScriptoriumAPI, {
  type ScriptoriumPagedResponse,
  type ScriptoriumSearchResult,
} from '@server/books/api/scriptorium';
import { searchBooks } from '@server/books/lib/search';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import request from 'supertest';
import bookRoutes from './index';
import { createBookSearchRoutes } from './search';

const searchMock = mock.fn<ScriptoriumAPI['search']>();

Object.defineProperty(ScriptoriumAPI.prototype, 'search', {
  get() {
    return searchMock;
  },
  set() {},
  configurable: true,
});

const page = (
  results: ScriptoriumSearchResult[]
): ScriptoriumPagedResponse<ScriptoriumSearchResult> => ({
  page: 1,
  totalPages: 1,
  totalResults: results.length,
  results,
});

const app = express();
app.use('/api/v1/book', bookRoutes);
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

const settings = getSettings();
const originalBooks = structuredClone(settings.books);

setupTestDb();

beforeEach(() => {
  settings.books = {
    ...structuredClone(originalBooks),
    enabled: true,
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'test-key' },
  };
  searchMock.mock.resetCalls();
  searchMock.mock.mockImplementation(async () =>
    page([
      {
        mediaType: 'book',
        id: 7,
        title: 'Example Book',
        subtitle: null,
        authors: [{ id: 1, name: 'Example Author' }],
        releaseYear: 2026,
        coverUrl: null,
        rating: 4,
        usersCount: 3,
        hasAudiobook: true,
        hasEbook: false,
        series: [],
      },
    ])
  );
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
});

describe('GET /api/v1/book/search', () => {
  it('returns book results and queries books only', async () => {
    const res = await request(app)
      .get('/api/v1/book/search')
      .query({ query: 'example', page: 2 });

    assert.equal(res.status, 200);
    assert.equal(res.body.results.length, 1);
    assert.equal(res.body.results[0].mediaType, 'book');
    assert.equal(res.body.results[0].id, 7);
    assert.deepEqual(searchMock.mock.calls[0].arguments, [
      'example',
      { type: 'book', page: 2 },
    ]);
  });

  it('returns authors and series for kind=related', async () => {
    const res = await request(app)
      .get('/api/v1/book/search')
      .query({ query: 'example', kind: 'related' });

    assert.equal(res.status, 200);
    assert.deepEqual(
      searchMock.mock.calls.map((call) => call.arguments[1]?.type),
      ['author', 'series']
    );
  });

  it('returns 400 for a missing query or unknown kind', async () => {
    const missing = await request(app).get('/api/v1/book/search');
    const kind = await request(app)
      .get('/api/v1/book/search')
      .query({ query: 'x', kind: 'all' });

    assert.equal(missing.status, 400);
    assert.equal(kind.status, 400);
    assert.equal(searchMock.mock.callCount(), 0);
  });

  it('returns a sanitized 500 when scriptorium fails', async () => {
    searchMock.mock.mockImplementation(async () => {
      throw new Error('scriptorium unavailable');
    });

    const res = await request(app)
      .get('/api/v1/book/search')
      .query({ query: 'example' });

    assert.equal(res.status, 500);
    assert.deepEqual(res.body, {
      message: 'Unable to retrieve book search results.',
    });
  });

  it('returns 404 without calling scriptorium when books are disabled', async () => {
    settings.books.enabled = false;

    const res = await request(app)
      .get('/api/v1/book/search')
      .query({ query: 'example' });

    assert.equal(res.status, 404);
    assert.equal(searchMock.mock.callCount(), 0);
  });

  it('returns a sanitized 500 when scriptorium times out', async () => {
    searchMock.mock.mockImplementation(() => new Promise(() => {}));
    const shortApp = express();
    shortApp.use(
      '/api/v1/book/search',
      createBookSearchRoutes((query, pageNumber, user, kind) =>
        searchBooks(query, pageNumber, user, kind, 20)
      )
    );
    shortApp.use(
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

    const res = await request(shortApp)
      .get('/api/v1/book/search')
      .query({ query: 'example' });

    assert.equal(res.status, 500);
    assert.equal(res.body.message, 'Unable to retrieve book search results.');
  });
});
