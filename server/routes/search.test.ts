import assert from 'node:assert/strict';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  mock,
  type MockFunctionContext,
} from 'node:test';

import TheMovieDb from '@server/api/themoviedb';
import type {
  TmdbMovieResult,
  TmdbSearchMultiResponse,
} from '@server/api/themoviedb/interfaces';
import ScriptoriumAPI from '@server/books/api/scriptorium';
import { MediaType } from '@server/constants/media';
import '@server/datasource';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import { mapSearchResults } from '@server/models/Search';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import request from 'supertest';
import searchRoutes from './search';

const movie = (id: number): TmdbMovieResult => ({
  id,
  media_type: 'movie',
  popularity: id,
  poster_path: `/poster-${id}.jpg`,
  backdrop_path: `/backdrop-${id}.jpg`,
  vote_count: id,
  vote_average: 7,
  genre_ids: [18],
  overview: `Movie ${id}`,
  original_language: 'en',
  title: `Movie ${id}`,
  original_title: `Movie ${id}`,
  release_date: '2026-01-01',
  adult: false,
  video: false,
});

const tmdbPage: TmdbSearchMultiResponse = {
  page: 1,
  total_pages: 2,
  total_results: 30,
  results: [movie(101), movie(102)],
};

const searchMultiMock = mock.fn<TheMovieDb['searchMulti']>();
const scriptoriumSearchMock = mock.fn<ScriptoriumAPI['search']>();

Object.defineProperty(TheMovieDb.prototype, 'searchMulti', {
  get() {
    return searchMultiMock;
  },
  set() {},
  configurable: true,
});

Object.defineProperty(ScriptoriumAPI.prototype, 'search', {
  get() {
    return scriptoriumSearchMock;
  },
  set() {},
  configurable: true,
});

const app = express();
app.use((req, _res, next) => {
  req.user = { id: 1, hasPermission: () => false } as unknown as User;
  req.locale = 'en';
  next();
});
app.use('/search', searchRoutes);
app.use(
  (
    error: { status?: number; message?: string },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (res.headersSent) {
      return next(error);
    }

    res.status(error.status ?? 500).json({ message: error.message });
  }
);

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
let relatedMediaMock: MockFunctionContext<typeof Media.getRelatedMedia>;

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

setupTestDb();

beforeEach(() => {
  settings.books.enabled = false;
  setForceDisabled(undefined);
  searchMultiMock.mock.resetCalls();
  searchMultiMock.mock.mockImplementation(async () => tmdbPage);
  scriptoriumSearchMock.mock.resetCalls();
  scriptoriumSearchMock.mock.mockImplementation(async () => ({
    page: 1,
    totalPages: 1,
    totalResults: 0,
    results: [],
  }));
  relatedMediaMock = mock.method(Media, 'getRelatedMedia').mock;
  relatedMediaMock.mockImplementation(async () => []);
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setForceDisabled(originalForceDisabled);
  mock.restoreAll();
});

describe('GET /search', () => {
  it('returns byte-identical upstream results when books are off', async () => {
    const media = [
      new Media({
        id: 1,
        tmdbId: 101,
        mediaType: MediaType.MOVIE,
      }),
    ];
    relatedMediaMock.mockImplementation(async () => media);
    const expected = {
      page: tmdbPage.page,
      totalPages: tmdbPage.total_pages,
      totalResults: tmdbPage.total_results,
      results: mapSearchResults(tmdbPage.results, media),
    };

    const res = await request(app)
      .get('/search')
      .query({ query: 'example', page: 1, language: 'en' });

    assert.equal(res.status, 200);
    assert.equal(res.text, JSON.stringify(expected));
    assert.equal(scriptoriumSearchMock.mock.callCount(), 0);
  });

  it('does not call scriptorium when books are force-disabled', async () => {
    settings.books.enabled = true;
    setForceDisabled('true');

    const res = await request(app).get('/search').query({ query: 'example' });

    assert.equal(res.status, 200);
    assert.equal(scriptoriumSearchMock.mock.callCount(), 0);
    assert.deepEqual(
      res.body.results.map((result: { id: number }) => result.id),
      [101, 102]
    );
  });

  it('never calls the books metadata service when books are on', async () => {
    settings.books.enabled = true;

    const res = await request(app)
      .get('/search')
      .query({ query: 'example', page: 1, language: 'en' });

    assert.equal(res.status, 200);
    assert.equal(res.body.totalResults, tmdbPage.total_results);
    assert.deepEqual(
      res.body.results.map((result: { id: number }) => result.id),
      [101, 102]
    );
    assert.ok(
      res.body.results.every(
        (result: { mediaType: string }) => result.mediaType === 'movie'
      )
    );
    assert.equal(scriptoriumSearchMock.mock.callCount(), 0);
  });

  it('does not wait for a slow books metadata service', async () => {
    settings.books.enabled = true;
    scriptoriumSearchMock.mock.mockImplementation(() => new Promise(() => {}));

    const started = Date.now();
    const res = await request(app).get('/search').query({ query: 'example' });

    assert.equal(res.status, 200);
    assert.ok(Date.now() - started < 2000);
  });
});
