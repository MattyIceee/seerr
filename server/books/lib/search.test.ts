import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';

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
  RELATED_RESULT_CAP,
  searchBooks,
  type BookResult,
  type HardcoverCollectionResult,
  type HardcoverPersonResult,
} from './search';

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

describe('searchBooks', () => {
  it('asks scriptorium for books only by default', async () => {
    searchMock.mock.mockImplementation(async () =>
      scriptoriumPage([book(201), book(202)], {
        page: 2,
        totalPages: 3,
        totalResults: 20,
      })
    );

    const result = await searchBooks('example', 2);

    assert.equal(searchMock.mock.callCount(), 1);
    assert.deepEqual(searchMock.mock.calls[0].arguments, [
      'example',
      { type: 'book', page: 2 },
    ]);
    assert.deepEqual(
      result.results.map((item) => item.id),
      [201, 202]
    );
    assert.equal(result.page, 2);
    assert.equal(result.totalPages, 3);
    assert.equal(result.totalResults, 20);
  });

  it('returns authors and series, marked with their source, for the related kind', async () => {
    searchMock.mock.mockImplementation(async (_query, options) =>
      options?.type === 'author'
        ? scriptoriumPage([
            {
              mediaType: 'person',
              id: 301,
              name: 'Example Author',
              booksCount: 12,
              coverUrl: null,
            },
          ])
        : scriptoriumPage([
            {
              mediaType: 'collection',
              id: 401,
              name: 'Example Series',
              authorName: 'Example Author',
              booksCount: 5,
            },
          ])
    );

    const result = await searchBooks('example', 1, undefined, 'related');
    const author = result.results[0] as HardcoverPersonResult;
    const series = result.results[1] as HardcoverCollectionResult;

    assert.deepEqual(
      searchMock.mock.calls.map((call) => call.arguments[1]?.type),
      ['author', 'series']
    );
    assert.equal(author.mediaType, 'person');
    assert.equal(author.source, 'hardcover');
    assert.equal(author.name, 'Example Author');
    assert.equal(series.mediaType, 'collection');
    assert.equal(series.source, 'hardcover');
    assert.equal(series.title, 'Example Series');
    assert.equal(result.totalResults, 2);
  });

  it('caps authors and series for the related kind', async () => {
    searchMock.mock.mockImplementation(async (_query, options) =>
      options?.type === 'author'
        ? scriptoriumPage(
            Array.from({ length: 10 }, (_, i) => ({
              mediaType: 'person' as const,
              id: 300 + i,
              name: `Author ${i}`,
              booksCount: 1,
              coverUrl: null,
            }))
          )
        : scriptoriumPage(
            Array.from({ length: 9 }, (_, i) => ({
              mediaType: 'collection' as const,
              id: 400 + i,
              name: `Series ${i}`,
              authorName: 'Example Author',
              booksCount: 2,
            }))
          )
    );

    const result = await searchBooks('example', 1, undefined, 'related');

    assert.equal(RELATED_RESULT_CAP, 6);
    assert.equal(
      result.results.filter((item) => item.mediaType === 'person').length,
      6
    );
    assert.equal(
      result.results.filter((item) => item.mediaType === 'collection').length,
      6
    );
    assert.equal(result.results[0].id, 300);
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

    const merged = await searchBooks('example', 1);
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

  it('rejects when scriptorium fails', async () => {
    searchMock.mock.mockImplementation(async () => {
      throw new Error('scriptorium unavailable');
    });

    await assert.rejects(searchBooks('example', 1), /scriptorium unavailable/);
  });

  it('rejects when scriptorium exceeds the timeout', async () => {
    searchMock.mock.mockImplementation(() => new Promise(() => {}));

    await assert.rejects(
      searchBooks('example', 1, undefined, 'book', 20),
      /timed out/
    );
  });

  it('normalizes an invalid page for scriptorium', async () => {
    await searchBooks('example', Number.NaN);

    assert.deepEqual(searchMock.mock.calls[0].arguments, [
      'example',
      { type: 'book', page: 1 },
    ]);
  });
});
