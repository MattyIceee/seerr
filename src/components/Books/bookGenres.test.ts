import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { readBookFilters } from './bookFilters';
import {
  BOOK_GENRE_IMAGES,
  getBookGenreImage,
  getBookGenreUrl,
} from './bookGenres';

const publicDirectory = join(__dirname, '../../../public');

describe('book genre cards', () => {
  it('ships exactly the backgrounds it links to', () => {
    const expected = [...BOOK_GENRE_IMAGES, 'default']
      .map((key) => `${key}.jpg`)
      .sort();
    const shipped = readdirSync(join(publicDirectory, 'images/book-genres'))
      .filter((file) => file.endsWith('.jpg'))
      .sort();

    assert.deepEqual(shipped, expected);
  });

  it('falls back to the default background for an unknown genre', () => {
    const image = getBookGenreImage('brand-new-genre');

    assert.equal(image, '/images/book-genres/default.jpg');
    assert.ok(existsSync(join(publicDirectory, image)));
  });

  it('links to the Books page with a genre filter it can read', () => {
    const url = new URL(getBookGenreUrl('science-fiction'), 'http://localhost');

    assert.equal(url.pathname, '/discover/books');
    assert.deepEqual(readBookFilters(Object.fromEntries(url.searchParams)), {
      genres: 'science-fiction',
    });
  });
});
