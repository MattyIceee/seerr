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

/** Filters each section reads from the query string. Any of them switches from the list to discover. */
export const SERIAL_FILTER_KEYS: Record<SerialMedia, string[]> = {
  manga: ['format', 'genre', 'status', 'yearFrom', 'yearTo', 'ratingMin'],
  comics: ['publisher', 'year'],
};

export const MANGA_SORTS = ['popular', 'rating', 'newest', 'updated'] as const;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const readSerialFilters = (
  media: SerialMedia,
  query: Record<string, string | string[] | undefined>
): Record<string, string> =>
  Object.fromEntries(
    [...SERIAL_FILTER_KEYS[media], ...(media === 'manga' ? ['sort'] : [])]
      .map((key) => [key, first(query[key])?.trim()])
      .filter((entry): entry is [string, string] => !!entry[1])
  );

export const countSerialFilters = (
  media: SerialMedia,
  filters: Record<string, string>
): number => SERIAL_FILTER_KEYS[media].filter((key) => filters[key]).length;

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
