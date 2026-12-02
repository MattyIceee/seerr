import type { ScriptoriumListSummary } from '@server/books/api/scriptorium';
import type { PermissionExtUser } from '@server/books/lib/permissionsExt';
import {
  hasPermissionExt,
  PermissionExt,
} from '@server/books/lib/permissionsExt';

export type BookBrowseList = Pick<
  ScriptoriumListSummary,
  'slug' | 'name' | 'kind'
>;

export const DEFAULT_BOOK_LIST_SLUG = 'hardcover-trending-week';

const preferredOrder = [
  'hardcover-trending-week',
  'hardcover-trending-month',
  'hardcover-trending-year',
  'apple-top-audiobooks',
  'apple-top-ebooks',
  'audible-coming-soon',
];

const rank = (list: BookBrowseList): number => {
  const preferred = preferredOrder.indexOf(list.slug);

  return preferred >= 0 ? preferred : preferredOrder.length;
};

/** Known lists come first in a fixed order; anything else keeps catalogue order. */
export const orderBookLists = <T extends BookBrowseList>(lists: T[]): T[] =>
  lists
    .map((list, index) => ({ list, index }))
    .sort((a, b) => rank(a.list) - rank(b.list) || a.index - b.index)
    .map(({ list }) => list);

export const getDefaultBookListSlug = (
  lists: BookBrowseList[]
): string | undefined =>
  (
    lists.find((list) => list.slug === DEFAULT_BOOK_LIST_SLUG) ??
    lists.find((list) => list.kind === 'trending') ??
    lists[0]
  )?.slug;

/** The requested list when the catalogue has it, otherwise the default. */
export const resolveBookListSlug = (
  lists: BookBrowseList[],
  requested?: string | string[]
): string | undefined => {
  const slug = Array.isArray(requested) ? requested[0] : requested;

  return slug && lists.some((list) => list.slug === slug)
    ? slug
    : getDefaultBookListSlug(lists);
};

/** Entries scriptorium could not match to a book have no usable id. */
export const hasBookId = (entry: { id?: number | null }): boolean =>
  typeof entry.id === 'number' && entry.id > 0;

export const withBookIds = <T extends { id?: number | null }>(
  entries: T[]
): T[] => entries.filter(hasBookId);

export const getBookListEndpoint = (slug: string): string =>
  `/api/v1/book/lists/${encodeURIComponent(slug)}`;

/** The Books tab is for users who can request at least one book format. */
export const canBrowseBooks = (
  booksEnabled: boolean,
  user?: PermissionExtUser
): boolean =>
  booksEnabled &&
  !!user &&
  hasPermissionExt(
    [PermissionExt.REQUEST_AUDIOBOOK, PermissionExt.REQUEST_EBOOK],
    user,
    { type: 'or' }
  );

export type BookBrowseState = 'loading' | 'error' | 'empty' | 'ready';

export const getBookBrowseState = ({
  loading,
  error,
  entryCount,
}: {
  loading: boolean;
  error: unknown;
  entryCount: number;
}): BookBrowseState => {
  if (error) {
    return 'error';
  }

  if (loading) {
    return 'loading';
  }

  return entryCount === 0 ? 'empty' : 'ready';
};
