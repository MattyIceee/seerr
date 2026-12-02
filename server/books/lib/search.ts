import ScriptoriumAPI, {
  type ScriptoriumBookSummary,
  type ScriptoriumSearchResult,
} from '@server/books/api/scriptorium';
import type Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import type {
  CollectionResult,
  PersonResult,
  Results,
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
): BookResult | HardcoverPersonResult | HardcoverCollectionResult => {
  switch (result.mediaType) {
    case 'book':
      return mapBookResult(result, media);
    case 'person':
      return mapHardcoverPersonResult(result);
    case 'collection':
      return mapHardcoverCollectionResult(result);
  }
};

export const BOOK_SEARCH_TIMEOUT_MS = 20000;

/** Authors and series are each capped, so they never crowd out books. */
export const RELATED_RESULT_CAP = 6;

/**
 * `book` returns only books and is the fast path. `related` returns authors and
 * series, which scriptorium resolves separately and more slowly.
 */
export type BookSearchKind = 'book' | 'related';

const withTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Book search timed out.')),
      timeoutMs
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Searches scriptorium. Throws when the lookup fails or exceeds the timeout.
 */
export const searchBooks = async (
  query: string,
  page: number,
  user?: User,
  kind: BookSearchKind = 'book',
  timeoutMs = BOOK_SEARCH_TIMEOUT_MS
): Promise<BookSearchResponse> => {
  const scriptorium = new ScriptoriumAPI(getSettings().books.scriptorium);
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;

  const rawPages = await withTimeout(
    kind === 'book'
      ? scriptorium
          .search(query, { type: 'book', page: safePage })
          .then((result) => [result])
      : Promise.all([
          scriptorium.search(query, { type: 'author', page: safePage }),
          scriptorium.search(query, { type: 'series', page: safePage }),
        ]),
    timeoutMs
  );

  const pages =
    kind === 'related'
      ? rawPages.map((result) => ({
          ...result,
          results: result.results.slice(0, RELATED_RESULT_CAP),
        }))
      : rawPages;

  const bookIds = pages.flatMap((result) =>
    result.results
      .filter(
        (item): item is ScriptoriumBookResult => item.mediaType === 'book'
      )
      .map((item) => item.id)
  );
  const bookMedia = await getRelatedBookMedia(user, bookIds);

  return {
    page: safePage,
    totalPages: Math.max(0, ...pages.map((result) => result.totalPages)),
    totalResults: pages.reduce((sum, result) => sum + result.totalResults, 0),
    results: pages.flatMap((result) =>
      result.results.map((item) =>
        mapScriptoriumResult(
          item,
          item.mediaType === 'book'
            ? // getRelatedBookMedia already applies Media.filter(user).
              bookMedia.find((media) => media.hardcoverId === item.id)
            : undefined
        )
      )
    ),
  };
};
