/** Genres with a background in `public/images/book-genres`; keys match scriptorium's vocabulary. */
export const BOOK_GENRE_IMAGES = [
  'biography',
  'classics',
  'dystopian',
  'fantasy',
  'graphic-novels',
  'historical-fiction',
  'history',
  'horror',
  'humor',
  'literary-fiction',
  'litrpg',
  'memoir',
  'middle-grade',
  'mystery',
  'nonfiction',
  'romance',
  'science',
  'science-fiction',
  'self-help',
  'thriller',
  'young-adult',
] as const;

const IMAGE_ROOT = '/images/book-genres';

/** A genre scriptorium adds later gets the default background until it has its own. */
export const getBookGenreImage = (key: string): string =>
  (BOOK_GENRE_IMAGES as readonly string[]).includes(key)
    ? `${IMAGE_ROOT}/${key}.jpg`
    : `${IMAGE_ROOT}/default.jpg`;

export const getBookGenreUrl = (key: string): string =>
  `/discover/books?genres=${encodeURIComponent(key)}`;
