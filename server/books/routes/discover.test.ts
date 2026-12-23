import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  ScriptoriumError,
  type ScriptoriumBookSummary,
  type ScriptoriumDiscoverParams,
  type ScriptoriumDiscoverVocabulary,
  type ScriptoriumPagedResponse,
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
import { createBookDiscoverRoutes } from './discover';

const BOOK: ScriptoriumBookSummary = {
  id: 123,
  title: 'Test Book',
  subtitle: null,
  authors: [{ id: 1, name: 'Test Author' }],
  releaseYear: 2020,
  coverUrl: 'https://covers.test/123.jpg',
  rating: 4.5,
  usersCount: 10,
  hasAudiobook: true,
  hasEbook: true,
  series: [],
};

const VOCABULARY: ScriptoriumDiscoverVocabulary = {
  genres: [{ key: 'fantasy', label: 'Fantasy' }],
  moods: [{ key: 'dark', label: 'Dark' }],
};

const settings = getSettings();
const originalBooks = structuredClone(settings.books);

let actingUser: User | undefined;
let discoverCalls: ScriptoriumDiscoverParams[];
let vocabularyCalls: number;
let discoverError: Error | undefined;
let page: ScriptoriumPagedResponse<ScriptoriumBookSummary>;

const client = {
  discover: async (params: ScriptoriumDiscoverParams) => {
    discoverCalls.push(params);
    if (discoverError) {
      throw discoverError;
    }
    return structuredClone(page);
  },
  getDiscoverVocabulary: async () => {
    vocabularyCalls += 1;
    return structuredClone(VOCABULARY);
  },
};

const createApp = (router: express.Router, prefix: string) => {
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

let app: express.Express;

setupTestDb();

beforeEach(async () => {
  settings.books = {
    ...structuredClone(originalBooks),
    enabled: true,
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'test-key' },
  };
  actingUser = await getRepository(User).findOneByOrFail({
    email: 'admin@seerr.dev',
  });
  discoverCalls = [];
  vocabularyCalls = 0;
  discoverError = undefined;
  page = {
    page: 1,
    totalPages: 3,
    totalResults: 60,
    results: [BOOK, { ...BOOK, id: 456, title: 'Other Book' }],
  };
  // A fresh router per test, so the vocabulary cache starts empty.
  app = createApp(
    createBookDiscoverRoutes(() => client),
    '/api/v1/book/discover'
  );
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
});

describe('GET /api/v1/book/discover', () => {
  it('forwards validated filters and attaches local media info', async () => {
    const media = await getRepository(Media).save(
      new Media({
        hardcoverId: BOOK.id,
        mediaType: MediaType.BOOK,
        status: MediaStatus.AVAILABLE,
      })
    );

    const res = await request(app).get(
      '/api/v1/book/discover?genres=fantasy,science-fiction&moods=dark&format=audiobook' +
        '&yearFrom=2015&yearTo=2020&ratingMin=3.5&ratingsMin=100&pagesMax=400' +
        '&audioHoursMin=5&includeComics=true&sort=rating&page=2'
    );

    assert.equal(res.status, 200);
    assert.deepEqual(discoverCalls, [
      {
        genres: ['fantasy', 'science-fiction'],
        moods: ['dark'],
        format: 'audiobook',
        yearFrom: 2015,
        yearTo: 2020,
        ratingMin: 3.5,
        ratingsMin: 100,
        pagesMax: 400,
        audioHoursMin: 5,
        includeComics: true,
        sort: 'rating',
        page: 2,
      },
    ]);
    assert.equal(res.body.totalPages, 3);
    assert.equal(res.body.totalResults, 60);
    assert.equal(res.body.results.length, 2);
    assert.equal(res.body.results[0].mediaType, 'book');
    assert.equal(res.body.results[0].mediaInfo.id, media.id);
    assert.equal(res.body.results[0].mediaInfo.status, MediaStatus.AVAILABLE);
    assert.equal(res.body.results[1].mediaInfo, undefined);
  });

  it('defaults to page one with no filters', async () => {
    const res = await request(app).get('/api/v1/book/discover');

    assert.equal(res.status, 200);
    assert.deepEqual(discoverCalls, [{ page: 1 }]);
  });

  it('rejects unknown and invalid filters before calling scriptorium', async () => {
    for (const query of [
      'genres=Fantasy',
      'genres=fantasy,,horror',
      'format=paperback',
      'ratingMin=4.2',
      'yearFrom=99',
      'includeComics=yes',
      'sort=title',
      'page=0',
      'unknown=1',
    ]) {
      const res = await request(app).get(`/api/v1/book/discover?${query}`);
      assert.equal(res.status, 400, query);
      assert.deepEqual(res.body, { message: 'Invalid book filters.' });
    }
    assert.equal(discoverCalls.length, 0);
  });

  it('maps a scriptorium validation error to 400 and other failures to 500', async () => {
    discoverError = new ScriptoriumError(400, 'bad');
    const invalid = await request(app).get(
      '/api/v1/book/discover?genres=nope'
    );
    assert.equal(invalid.status, 400);

    discoverError = new Error('upstream failure');
    const failed = await request(app).get('/api/v1/book/discover');
    assert.equal(failed.status, 500);
    assert.deepEqual(failed.body, { message: 'Unable to retrieve books.' });
  });

  it('is unavailable while books are disabled', async () => {
    settings.books.enabled = false;
    const guarded = createApp(bookRoutes, '/api/v1/book');

    const res = await request(guarded).get('/api/v1/book/discover');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Books are disabled' });
  });
});

describe('GET /api/v1/book/discover/vocabulary', () => {
  it('returns the vocabulary and caches it', async () => {
    const first = await request(app).get('/api/v1/book/discover/vocabulary');
    const second = await request(app).get('/api/v1/book/discover/vocabulary');

    assert.equal(first.status, 200);
    assert.deepEqual(first.body, VOCABULARY);
    assert.deepEqual(second.body, VOCABULARY);
    assert.equal(vocabularyCalls, 1);
  });
});
