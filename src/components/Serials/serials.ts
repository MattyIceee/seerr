import type {
  ComicSummary,
  MangaCover,
  MangaSummary,
} from '@server/serials/api/scriptorium';

/** Manga and comic cards (fork) as Seerr's manga/comics routes return them. */
export type MangaCardItem = MangaSummary & { mediaType: 'manga' };
export type ComicCardItem = ComicSummary & {
  id: number;
  mediaType: 'comic';
  newIssues?: { number: string; storeDate?: string | null }[];
};
export type SerialCardItem = MangaCardItem | ComicCardItem;

export type SerialMedia = 'manga' | 'comics';

export const serialBase = (media: SerialMedia) => `/api/v1/${media}`;

export const mangaCoverUrl = (cover?: MangaCover | null): string | null =>
  cover?.large ?? cover?.medium ?? cover?.original ?? cover?.small ?? null;

/**
 * Filters each section reads from the query string (names match scriptorium's discover parameters, except comics'
 * `publisherId`). Any of them switches from the list to discover. A range counts once, like Books' and Movies'.
 */
export const SERIAL_FILTER_GROUPS: Record<SerialMedia, string[][]> = {
  manga: [
    ['format'],
    ['genre'],
    ['tag'],
    ['excludeTag'],
    ['demographic'],
    ['status'],
    ['yearFrom', 'yearTo'],
    ['ratingMin'],
    ['ratingCountMin'],
    ['volumesMin', 'volumesMax'],
    ['language'],
    ['publisher'],
    ['licensedEn'],
    ['printOnly'],
    ['animeExists'],
    ['contentRating'],
  ],
  comics: [
    // `publisher` (a name) and `year` are the older free-text forms; still read so saved links keep working.
    ['publisher'],
    ['publisherId'],
    ['imprint'],
    ['seriesType'],
    ['status'],
    ['year'],
    ['yearFrom', 'yearTo'],
    ['issuesMin', 'issuesMax'],
    ['activeWithin'],
    ['genre'],
  ],
};

export const SERIAL_FILTER_KEYS: Record<SerialMedia, string[]> = {
  manga: SERIAL_FILTER_GROUPS.manga.flat(),
  comics: SERIAL_FILTER_GROUPS.comics.flat(),
};

export const MANGA_SORTS = [
  'popular',
  'rating',
  'newest',
  'updated',
  'rising',
  'title',
] as const;

/** Metron has no ratings, so comics sort by name, start year, latest issue or length. */
export const COMIC_SORTS = ['name', 'newest', 'recent', 'issues'] as const;

export const SERIAL_SORTS: Record<SerialMedia, readonly string[]> = {
  manga: MANGA_SORTS,
  comics: COMIC_SORTS,
};

export const DEFAULT_SERIAL_SORT: Record<SerialMedia, string> = {
  manga: 'popular',
  comics: 'name',
};

/** Content ratings a manga discover page shows when none is chosen (scriptorium's default too). */
export const DEFAULT_CONTENT_RATINGS = ['safe', 'suggestive'];
export const CONTENT_RATINGS = [
  'safe',
  'suggestive',
  'erotica',
  'pornographic',
] as const;

/** Slider bounds; a value at a bound means "no limit" and is not sent. */
export const SERIAL_FILTER_BOUNDS = {
  mangaYearMin: 1950,
  volumesMin: 1,
  volumesMax: 40,
  comicYearMin: 1930,
  issuesMin: 1,
  issuesMax: 100,
} as const;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const readSerialFilters = (
  media: SerialMedia,
  query: Record<string, string | string[] | undefined>
): Record<string, string> =>
  Object.fromEntries(
    [...SERIAL_FILTER_KEYS[media], 'sort']
      .map((key) => [key, first(query[key])?.trim()])
      .filter((entry): entry is [string, string] => !!entry[1])
  );

export const countSerialFilters = (
  media: SerialMedia,
  filters: Record<string, string>
): number =>
  SERIAL_FILTER_GROUPS[media].filter((group) =>
    group.some((key) => filters[key])
  ).length;

/** Every filter key set to undefined, for "clear active filters" (the sort stays). */
export const clearedSerialFilters = (
  media: SerialMedia
): Record<string, undefined> =>
  Object.fromEntries(SERIAL_FILTER_KEYS[media].map((key) => [key, undefined]));

/** Content ratings in effect: the chosen ones, else the default (Safe + Suggestive). */
export const activeContentRatings = (filters: Record<string, string>) =>
  splitKeys(filters.contentRating).length > 0
    ? splitKeys(filters.contentRating)
    : DEFAULT_CONTENT_RATINGS;

/** The chosen content ratings as a query value: undefined when they equal the default. */
export const contentRatingValue = (ratings: string[]): string | undefined => {
  const sorted = CONTENT_RATINGS.filter((rating) => ratings.includes(rating));
  return sorted.length === 0 ||
    sorted.join(',') === DEFAULT_CONTENT_RATINGS.join(',')
    ? undefined
    : sorted.join(',');
};

/** A slider value as a query value: undefined at the "no limit" bound. */
export const rangeValue = (value: number, bound: number): string | undefined =>
  value === bound ? undefined : String(value);

export const splitKeys = (value?: string): string[] =>
  value ? value.split(',').filter((key) => key !== '') : [];

export const joinKeys = (keys: string[]): string | undefined =>
  keys.length > 0 ? keys.join(',') : undefined;

/** Comic series types the type filter offers; collected editions are one choice (three Metron types). */
export const COMIC_SERIES_TYPES = [
  'single_issue',
  'limited_series',
  'one_shot',
  'annual',
  'graphic_novel',
  'digital_chapter',
  'other',
] as const;
export const COLLECTED_EDITIONS = ['trade_paperback', 'hardcover', 'omnibus'];
export const COLLECTED_CHOICE = 'collected';

/** The type filter's choices for a `seriesType` value (collected editions folded into one). */
export const seriesTypeChoices = (value?: string): string[] => {
  const types = splitKeys(value);
  const choices = types.filter((type) => !COLLECTED_EDITIONS.includes(type));
  return types.some((type) => COLLECTED_EDITIONS.includes(type))
    ? [...choices, COLLECTED_CHOICE]
    : choices;
};

/** A `seriesType` value for the chosen choices (the collected choice expanded). */
export const seriesTypeValue = (choices: string[]): string | undefined =>
  joinKeys(
    choices.flatMap((choice) =>
      choice === COLLECTED_CHOICE ? COLLECTED_EDITIONS : [choice]
    )
  );

export const cardSubtitle = (item: SerialCardItem): string =>
  item.mediaType === 'manga' ? item.authors.join(', ') : (item.publisher ?? '');

export const cardYear = (item: SerialCardItem): number | null | undefined =>
  item.mediaType === 'manga' ? item.year : item.yearBegan;

export const cardHref = (item: SerialCardItem): string =>
  item.mediaType === 'manga' ? `/manga/${item.id}` : `/comics/${item.cvId}`;

export const cardImage = (item: SerialCardItem): string | null =>
  item.mediaType === 'manga' ? mangaCoverUrl(item.cover) : (item.image ?? null);

/** One chapter row of an expanded volume tile; `title` is null where the source gives none ("Chapter N"). */
export interface ChapterRow {
  chapter: number;
  title: string | null;
}

/**
 * A volume's chapters in order: every whole chapter of its range plus its extras (10.5), each with the title
 * scriptorium found on Wikipedia, if any.
 */
export const chapterRows = (
  range: [number, number],
  titles: { chapter: number; title: string }[] = [],
  extras: number[] = []
): ChapterRow[] => {
  const byChapter = new Map(
    titles.map((entry) => [entry.chapter, entry.title])
  );
  const numbers = new Set<number>(extras);
  for (let chapter = range[0]; chapter <= range[1]; chapter++) {
    numbers.add(chapter);
  }
  return [...numbers]
    .sort((a, b) => a - b)
    .map((chapter) => ({ chapter, title: byChapter.get(chapter) ?? null }));
};

/** Today's date as `YYYY-MM-DD` in local time, the format of Metron/ComicVine store and cover dates. */
const localToday = (now: Date): string =>
  [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

/** An issue is out once its store date (else cover date) is today or earlier; no date means not out yet. */
export const isIssueReleased = (
  issue: { storeDate?: string | null; coverDate?: string | null },
  now: Date = new Date()
): boolean => {
  const date = (issue.storeDate ?? issue.coverDate ?? '').slice(0, 10);
  return date !== '' && date <= localToday(now);
};
