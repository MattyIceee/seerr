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

export const mergeBookResults = async (
  tmdbPage: TmdbSearchMultiResponse,
  query: string,
  page: number,
  user?: User
): Promise<BookSearchResponse> => {
  const tmdbMediaPromise = Media.getRelatedMedia(
    user,
    tmdbPage.results.map((result) => ({
      tmdbId: result.id,
      mediaType: result.media_type,
    }))
  );

  let bookPage: ScriptoriumPagedResponse<ScriptoriumSearchResult> | undefined;

  try {
    const scriptorium = new ScriptoriumAPI(getSettings().books.scriptorium);
    bookPage = await scriptorium.search(query, {
      type: 'all',
      page: Number.isInteger(page) && page > 0 ? page : 1,
    });
  } catch (error) {
    logger.error('Something went wrong retrieving book search results', {
      label: 'API',
      errorMessage: error.message,
      query,
    });
  }

  const [tmdbMedia, bookMedia] = await Promise.all([
    tmdbMediaPromise,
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

  const tmdbResults = mapSearchResults(tmdbPage.results, tmdbMedia);

  if (!bookPage) {
    return {
      page: tmdbPage.page,
      totalPages: tmdbPage.total_pages,
      totalResults: tmdbPage.total_results,
      results: tmdbResults,
    };
  }

  const bookResults = bookPage.results.map((result) =>
    mapScriptoriumResult(
      result,
      result.mediaType === 'book'
        ? bookMedia.find((media) => media.hardcoverId === result.id)
        : undefined
    )
  );

  return {
    page: tmdbPage.page,
    totalPages: Math.max(tmdbPage.total_pages, bookPage.totalPages),
    totalResults: tmdbPage.total_results + bookPage.totalResults,
    results: interleaveResults(tmdbResults, bookResults),
  };
};
