import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';

import type {
  TmdbMovieResult,
  TmdbSearchMultiResponse,
} from '@server/api/themoviedb/interfaces';
import ScriptoriumAPI, {
  type ScriptoriumPagedResponse,
  type ScriptoriumSearchResult,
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
import { setupTestDb } from '@server/test/db';
import {
  mergeBookResults,
  type BookResult,
  type HardcoverCollectionResult,
  type HardcoverPersonResult,
} from './search';

const tmdbMovie = (id: number): TmdbMovieResult => ({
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

const tmdbPage = (
  results: TmdbSearchMultiResponse['results'],
  overrides: Partial<TmdbSearchMultiResponse> = {}
): TmdbSearchMultiResponse => ({
  page: 1,
  total_pages: 1,
  total_results: results.length,
  results,
  ...overrides,
});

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

const searchMock = mock.fn<ScriptoriumAPI['search']>();

Object.defineProperty(ScriptoriumAPI.prototype, 'search', {
  get() {
    return searchMock;
  },
  set() {},
  configurable: true,
});

setupTestDb();

beforeEach(() => {
  searchMock.mock.resetCalls();
  searchMock.mock.mockImplementation(async () => scriptoriumPage([]));
});

describe('mergeBookResults', () => {
  it('starts scriptorium alongside TMDB and interleaves uneven pages', async () => {
    let resolveTmdb!: (page: TmdbSearchMultiResponse) => void;
    const tmdbPromise = new Promise<TmdbSearchMultiResponse>((resolve) => {
      resolveTmdb = resolve;
    });
    searchMock.mock.mockImplementation(async () =>
      scriptoriumPage([book(201), book(202)], {
        totalPages: 3,
        totalResults: 20,
      })
    );

    const mergedPromise = mergeBookResults(tmdbPromise, 'example', 2);

    assert.equal(searchMock.mock.callCount(), 1);
    assert.deepEqual(searchMock.mock.calls[0].arguments, [
      'example',
      { type: 'all', page: 2 },
    ]);

    resolveTmdb(
      tmdbPage([tmdbMovie(101), tmdbMovie(102), tmdbMovie(103)], {
        page: 2,
        total_pages: 2,
        total_results: 30,
      })
    );
    const merged = await mergedPromise;

    assert.deepEqual(
      merged.results.map((result) => result.id),
      [101, 201, 102, 202, 103]
    );
    assert.equal(merged.page, 2);
    assert.equal(merged.totalPages, 3);
    assert.equal(merged.totalResults, 50);
  });

  it('appends remaining book results when TMDB runs out', async () => {
    searchMock.mock.mockImplementation(async () =>
      scriptoriumPage([book(201), book(202), book(203)])
    );

    const merged = await mergeBookResults(
      tmdbPage([tmdbMovie(101)]),
      'example',
      1
    );

    assert.deepEqual(
      merged.results.map((result) => result.id),
      [101, 201, 202, 203]
    );
  });

  it('marks hardcover authors and series with their source', async () => {
    searchMock.mock.mockImplementation(async () =>
      scriptoriumPage([
        {
          mediaType: 'person',
          id: 301,
          name: 'Example Author',
          booksCount: 12,
          coverUrl: null,
        },
        {
          mediaType: 'collection',
          id: 401,
          name: 'Example Series',
          authorName: 'Example Author',
          booksCount: 5,
        },
      ])
    );

    const merged = await mergeBookResults(tmdbPage([]), 'example', 1);
    const author = merged.results[0] as HardcoverPersonResult;
    const series = merged.results[1] as HardcoverCollectionResult;

    assert.equal(author.mediaType, 'person');
    assert.equal(author.source, 'hardcover');
    assert.equal(author.name, 'Example Author');
    assert.equal(series.mediaType, 'collection');
    assert.equal(series.source, 'hardcover');
    assert.equal(series.title, 'Example Series');
  });

  it('attaches local book media with its editions', async () => {
    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 501,
        status: MediaStatus.PENDING,
      })
    );
    const edition = new Edition({
      hardcoverEditionId: 601,
      format: 'audiobook',
      status: MediaStatus.PROCESSING,
    });
    edition.media = media as unknown as Promise<Media>;
    await getRepository(Edition).save(edition);
    const requester = await getRepository(User).findOneByOrFail({ id: 2 });
    await getRepository(MediaRequest).save(
      new MediaRequest({
        type: MediaType.BOOK,
        status: MediaRequestStatus.COMPLETED,
        media,
        requestedBy: requester,
        is4k: false,
      })
    );
    searchMock.mock.mockImplementation(async () =>
      scriptoriumPage([book(501)])
    );

    const merged = await mergeBookResults(tmdbPage([]), 'example', 1);
    const result = merged.results[0] as BookResult;

    assert.equal(result.mediaType, 'book');
    assert.equal(result.mediaInfo?.id, media.id);
    assert.equal(result.mediaInfo?.hardcoverId, 501);
    assert.equal(result.mediaInfo?.status, MediaStatus.PENDING);
    assert.equal(result.mediaInfo?.editions.length, 1);
    assert.equal(result.mediaInfo?.editions[0].hardcoverEditionId, 601);
    assert.equal(result.mediaInfo?.requests.length, 1);
    assert.equal(result.mediaInfo?.requests[0].requestedBy.email, undefined);
    assert.equal(result.mediaInfo?.requests[0].requestedBy.plexId, undefined);
  });

  it('returns the TMDB page alone when scriptorium fails', async () => {
    searchMock.mock.mockImplementation(async () => {
      throw new Error('scriptorium unavailable');
    });
    const page = tmdbPage([tmdbMovie(101), tmdbMovie(102)], {
      page: 4,
      total_pages: 8,
      total_results: 150,
    });

    const merged = await mergeBookResults(page, 'example', 4);

    assert.equal(merged.page, 4);
    assert.equal(merged.totalPages, 8);
    assert.equal(merged.totalResults, 150);
    assert.deepEqual(
      merged.results.map((result) => result.id),
      [101, 102]
    );
    assert.ok(merged.results.every((result) => result.mediaType === 'movie'));
  });

  it('returns the TMDB page when scriptorium is slow', async () => {
    searchMock.mock.mockImplementation(() => new Promise(() => {}));

    const started = Date.now();
    const merged = await mergeBookResults(
      tmdbPage([tmdbMovie(101)]),
      'example',
      1,
      undefined,
      20
    );

    assert.ok(Date.now() - started < 2000);
    assert.deepEqual(
      merged.results.map((result) => result.id),
      [101]
    );
  });

  it('normalizes an invalid page for scriptorium', async () => {
    await mergeBookResults(tmdbPage([]), 'example', Number.NaN);

    assert.deepEqual(searchMock.mock.calls[0].arguments, [
      'example',
      { type: 'all', page: 1 },
    ]);
  });
});
