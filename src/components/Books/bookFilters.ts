import type { ParsedUrlQuery } from 'querystring';

/** Query parameters the Books filter panel owns; names match `/api/v1/book/discover`. */
export const BOOK_FILTER_KEYS = [
  'genres',
  'moods',
  'format',
  'yearFrom',
  'yearTo',
  'ratingMin',
  'ratingsMin',
  'pagesMin',
  'pagesMax',
  'audioHoursMin',
  'audioHoursMax',
  'includeComics',
  'includeCompilations',
] as const;

export type BookFilterKey = (typeof BOOK_FILTER_KEYS)[number];
export type BookFilters = Partial<Record<BookFilterKey, string>>;

export const BOOK_SORTS = ['popular', 'rating', 'newest', 'read'] as const;
export type BookSort = (typeof BOOK_SORTS)[number];
export const DEFAULT_BOOK_SORT: BookSort = 'popular';

/** The sort lives in its own query parameter so it never counts as a filter. */
export const BOOK_SORT_PARAM = 'bookSort';

export const BOOK_DISCOVER_ENDPOINT = '/api/v1/book/discover';

/** Slider bounds; a value at a bound means "no limit" and is not sent. */
export const BOOK_FILTER_BOUNDS = {
  yearMin: 1900,
  pagesMax: 1500,
  audioHoursMax: 60,
} as const;

const first = (value: string | string[] | undefined): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return single && single.trim() !== '' ? single : undefined;
};

export const readBookFilters = (query: ParsedUrlQuery): BookFilters => {
  const filters: BookFilters = {};
  for (const key of BOOK_FILTER_KEYS) {
    const value = first(query[key]);
    if (value !== undefined) {
      filters[key] = value;
    }
  }
  return filters;
};

export const readBookSort = (query: ParsedUrlQuery): BookSort => {
  const value = first(query[BOOK_SORT_PARAM]);
  return (BOOK_SORTS as readonly string[]).includes(value ?? '')
    ? (value as BookSort)
    : DEFAULT_BOOK_SORT;
};

/** A range (year, pages, hours) counts once, like the Movies panel's runtime. */
const GROUPS: BookFilterKey[][] = [
  ['genres'],
  ['moods'],
  ['format'],
  ['yearFrom', 'yearTo'],
  ['ratingMin'],
  ['ratingsMin'],
  ['pagesMin', 'pagesMax'],
  ['audioHoursMin', 'audioHoursMax'],
  ['includeComics'],
  ['includeCompilations'],
];

export const countActiveBookFilters = (filters: BookFilters): number =>
  GROUPS.filter((group) => group.some((key) => filters[key] !== undefined))
    .length;

export const hasActiveBookFilters = (filters: BookFilters): boolean =>
  countActiveBookFilters(filters) > 0;

/** `useDiscover` options for the discover endpoint: only set values, plus a non-default sort. */
export const getBookDiscoverOptions = (
  filters: BookFilters,
  sort: BookSort
): Record<string, string> => {
  const options: Record<string, string> = {};
  for (const key of BOOK_FILTER_KEYS) {
    const value = filters[key];
    if (value !== undefined) {
      options[key] = value;
    }
  }
  if (sort !== DEFAULT_BOOK_SORT) {
    options.sort = sort;
  }
  return options;
};

/** Every filter key set to undefined, for "clear active filters" (the sort and chart stay). */
export const clearedBookFilters = (): Record<BookFilterKey, undefined> =>
  Object.fromEntries(BOOK_FILTER_KEYS.map((key) => [key, undefined])) as Record<
    BookFilterKey,
    undefined
  >;

/** A slider value as a query value: undefined at the "no limit" bound. */
export const rangeValue = (value: number, bound: number): string | undefined =>
  value === bound ? undefined : String(value);

export const splitKeys = (value?: string): string[] =>
  value ? value.split(',').filter((key) => key !== '') : [];

export const joinKeys = (keys: string[]): string | undefined =>
  keys.length > 0 ? keys.join(',') : undefined;
