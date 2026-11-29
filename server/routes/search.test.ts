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
import ScriptoriumAPI, {
  type ScriptoriumPagedResponse,
  type ScriptoriumSearchResult,
} from '@server/books/api/scriptorium';
import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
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

const book = (id: number): ScriptoriumSearchResult => ({
  mediaType: 'book',
  id,
  title: `Book ${id}`,
  subtitle: null,
  authors: [{ id: id + 1000, name: `Author ${id}` }],
  releaseYear: 2026,
  coverUrl: null,
  rating: 4.5,
  usersCount: id,
  hasAudiobook: true,
  hasEbook: true,
  series: [],
});

const scriptoriumPage = (
  results: ScriptoriumSearchResult[],
  overrides: Partial<ScriptoriumPagedResponse<ScriptoriumSearchResult>> = {}
): ScriptoriumPagedResponse<ScriptoriumSearchResult> => ({
  page: 1,
  totalPages: 1,
  totalResults: results.length,
  results,
  ...overrides,
});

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
  scriptoriumSearchMock.mock.mockImplementation(async () =>
    scriptoriumPage([])
  );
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

  it('merges book results and sums the envelope when books are on', async () => {
    settings.books.enabled = true;
    const bookMedia = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 201,
      })
    );
    scriptoriumSearchMock.mock.mockImplementation(async () =>
      scriptoriumPage([book(201), book(202)], {
        totalPages: 3,
        totalResults: 40,
      })
    );

    const res = await request(app)
      .get('/search')
      .query({ query: 'example', page: 1, language: 'en' });

    assert.equal(res.status, 200);
    assert.equal(res.body.page, 1);
    assert.equal(res.body.totalPages, 3);
    assert.equal(res.body.totalResults, 70);
    assert.deepEqual(
      res.body.results.map((result: { id: number }) => result.id),
      [101, 201, 102, 202]
    );
    assert.equal(res.body.results[1].mediaInfo.id, bookMedia.id);
    assert.deepEqual(scriptoriumSearchMock.mock.calls[0].arguments, [
      'example',
      { type: 'all', page: 1 },
    ]);
  });
});
