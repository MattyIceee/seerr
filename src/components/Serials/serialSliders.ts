// Relative, not `@app/…`: unit tests load this file directly.
import type { ComicGenre, MangaGenre } from '@server/serials/api/scriptorium';
import { mangaCoverUrl, type SerialMedia } from './serials';

/**
 * Fewest series a genre needs for its card. Comic genres come from Metron series details, which the mirror fills in
 * over days: a genre's card appears once enough of its series are in, so the slider fills in as the seed goes.
 */
export const GENRE_CARD_MIN_SERIES: Record<SerialMedia, number> = {
  manga: 1,
  comics: 20,
};

/** Background for a genre without a cover yet (the Books default). */
export const GENRE_FALLBACK_IMAGE = '/images/book-genres/default.jpg';

export interface SerialGenreCardItem {
  id: number;
  name: string;
  image: string;
  url: string;
}

/** Where a genre card leads: the section's discover page for that genre (comics by latest issue, so active first). */
export const serialGenreUrl = (media: SerialMedia, id: number): string =>
  media === 'manga'
    ? `/discover/manga?genre=${id}`
    : `/discover/comics?genre=${id}&sort=recent`;

/** Genre cards for a section: genres with enough series, each with its cover (or the default background). */
export const serialGenreCards = (
  media: SerialMedia,
  genres: (MangaGenre | ComicGenre)[]
): SerialGenreCardItem[] =>
  genres
    .filter((genre) => (genre.seriesCount ?? 0) >= GENRE_CARD_MIN_SERIES[media])
    .map((genre) => ({
      id: genre.id,
      name: genre.name,
      image:
        ('cover' in genre ? mangaCoverUrl(genre.cover) : null) ??
        ('image' in genre ? genre.image : null) ??
        GENRE_FALLBACK_IMAGE,
      url: serialGenreUrl(media, genre.id),
    }));

/** Built-in list sliders (fork): the scriptorium list each shows, and its title key in `sliderTitles`. */
export const BUILT_IN_SERIAL_LIST_TITLES: Record<string, string> = {
  'anilist-trending-manga': 'trendingmanga',
  'mangabaka-popular-manhwa': 'popularmanhwa',
  'mangabaka-popular-novels': 'popularnovels',
  'metron-new-this-week': 'newcomics',
  'metron-coming-soon': 'comingsooncomics',
  'metron-new-number-ones': 'newnumberones',
};

/** The `sliderTitles` key of a built-in manga or comic list slider. */
export const builtInSerialListTitle = (
  media: SerialMedia,
  slug?: string | null
): string =>
  (slug && BUILT_IN_SERIAL_LIST_TITLES[slug]) ||
  (media === 'manga' ? 'trendingmanga' : 'newcomics');

/**
 * A custom slider's discover query (fork types): `data` is tag IDs (comma-separated), a publisher ID or a genre ID.
 * Comic sliders put series with the latest issues first.
 */
export const serialSliderQuery = (
  kind: 'mangaTag' | 'mangaPublisher' | 'comicPublisher' | 'comicGenre',
  data: string
): { media: SerialMedia; params: Record<string, string> } => {
  switch (kind) {
    case 'mangaTag':
      return { media: 'manga', params: { tag: data } };
    case 'mangaPublisher':
      return { media: 'manga', params: { publisher: data } };
    case 'comicPublisher':
      return { media: 'comics', params: { publisherId: data, sort: 'recent' } };
    case 'comicGenre':
      return { media: 'comics', params: { genre: data, sort: 'recent' } };
  }
};

/** A query string from params, encoded the way discover links are. */
export const queryString = (params: Record<string, string>): string =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
