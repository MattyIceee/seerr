import type { TmdbSearchMultiResponse } from '@server/api/themoviedb/interfaces';
import ScriptoriumAPI, {
  type ScriptoriumBookSummary,
  type ScriptoriumPagedResponse,
  type ScriptoriumSearchResult,
} from '@server/books/api/scriptorium';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import {
  mapSearchResults,
  type CollectionResult,
  type PersonResult,
  type Results,
} from '@server/models/Search';
import { getRelatedBookMedia } from './relatedMedia';

export interface BookResult extends ScriptoriumBookSummary {
  mediaType: 'book';
  popularity: number;
  posterPath?: string;
  mediaInfo?: Media;
}

export interface HardcoverPersonResult extends PersonResult {
  source: 'hardcover';
  booksCount: number;
  coverUrl?: string | null;
}

export interface HardcoverCollectionResult extends CollectionResult {
  source: 'hardcover';
  name: string;
  authorName?: string | null;
  booksCount: number;
}

export interface BookSearchResponse {
  page: number;
  totalPages: number;
  totalResults: number;
  results: (Results | BookResult)[];
}

type ScriptoriumBookResult = Extract<
  ScriptoriumSearchResult,
  { mediaType: 'book' }
>;
type ScriptoriumPersonResult = Extract<
  ScriptoriumSearchResult,
  { mediaType: 'person' }
>;
type ScriptoriumCollectionResult = Extract<
  ScriptoriumSearchResult,
  { mediaType: 'collection' }
>;

const mapBookResult = (
  result: ScriptoriumBookResult,
  media?: Media
): BookResult => ({
  ...result,
  mediaType: 'book',
  popularity: result.usersCount,
  posterPath: result.coverUrl ?? undefined,
  mediaInfo: media,
});

const mapHardcoverPersonResult = (
  result: ScriptoriumPersonResult
): HardcoverPersonResult => ({
  id: result.id,
  mediaType: 'person',
  name: result.name,
  popularity: result.booksCount,
  adult: false,
  knownFor: [],
  source: 'hardcover',
  booksCount: result.booksCount,
  coverUrl: result.coverUrl,
});

const mapHardcoverCollectionResult = (
  result: ScriptoriumCollectionResult
): HardcoverCollectionResult => ({
  id: result.id,
  mediaType: 'collection',
  title: result.name,
  originalTitle: result.name,
  adult: false,
  overview: '',
  originalLanguage: '',
  source: 'hardcover',
  name: result.name,
  authorName: result.authorName,
  booksCount: result.booksCount,
});

const mapScriptoriumResult = (
  result: ScriptoriumSearchResult,
  media?: Media
): Results | BookResult => {
  switch (result.mediaType) {
    case 'book':
      return mapBookResult(result, media);
    case 'person':
      return mapHardcoverPersonResult(result);
    case 'collection':
      return mapHardcoverCollectionResult(result);
  }
};

const interleaveResults = <T, U>(
  tmdbResults: T[],
  bookResults: U[]
): (T | U)[] => {
  const results: (T | U)[] = [];
  const length = Math.max(tmdbResults.length, bookResults.length);

  for (let index = 0; index < length; index += 1) {
    if (index < tmdbResults.length) {
      results.push(tmdbResults[index]);
    }

    if (index < bookResults.length) {
      results.push(bookResults[index]);
    }
  }

  return results;
};

export const BOOK_SEARCH_TIMEOUT_MS = 4000;

export const mergeBookResults = async (
  tmdbPage: TmdbSearchMultiResponse | Promise<TmdbSearchMultiResponse>,
  query: string,
  page: number,
  user?: User,
  bookTimeoutMs = BOOK_SEARCH_TIMEOUT_MS
): Promise<BookSearchResponse> => {
  const bookPagePromise: Promise<
    ScriptoriumPagedResponse<ScriptoriumSearchResult> | undefined
  > = (async () => {
    try {
      const scriptorium = new ScriptoriumAPI(getSettings().books.scriptorium);
      // Never let a slow book lookup hold back movie and TV results.
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Book search timed out.')),
          bookTimeoutMs
        );
      });
      try {
        return await Promise.race([
          scriptorium.search(query, {
            type: 'all',
            page: Number.isInteger(page) && page > 0 ? page : 1,
          }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      logger.error('Something went wrong retrieving book search results', {
        label: 'API',
        errorMessage: error.message,
        query,
      });
      return undefined;
    }
  })();

  const [resolvedTmdbPage, bookPage] = await Promise.all([
    tmdbPage,
    bookPagePromise,
  ]);

  const [tmdbMedia, bookMedia] = await Promise.all([
    Media.getRelatedMedia(
      user,
      resolvedTmdbPage.results.map((result) => ({
        tmdbId: result.id,
        mediaType: result.media_type,
      }))
    ),
    bookPage
      ? getRelatedBookMedia(
          user,
          bookPage.results
            .filter(
              (result): result is ScriptoriumBookResult =>
                result.mediaType === 'book'
            )
            .map((result) => result.id)
        )
      : Promise.resolve([]),
  ]);

  const tmdbResults = mapSearchResults(resolvedTmdbPage.results, tmdbMedia);

  if (!bookPage) {
    return {
      page: resolvedTmdbPage.page,
      totalPages: resolvedTmdbPage.total_pages,
      totalResults: resolvedTmdbPage.total_results,
      results: tmdbResults,
    };
  }

  const bookResults = bookPage.results.map((result) =>
    mapScriptoriumResult(
      result,
      result.mediaType === 'book'
        ? // getRelatedBookMedia already applies Media.filter(user).
          bookMedia.find((media) => media.hardcoverId === result.id)
        : undefined
    )
  );

  return {
    page: resolvedTmdbPage.page,
    totalPages: Math.max(resolvedTmdbPage.total_pages, bookPage.totalPages),
    totalResults: resolvedTmdbPage.total_results + bookPage.totalResults,
    results: interleaveResults(tmdbResults, bookResults),
  };
};
