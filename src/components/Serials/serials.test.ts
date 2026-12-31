import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  cardHref,
  chapterRows,
  countSerialFilters,
  mangaCoverUrl,
  readSerialFilters,
} from './serials';

describe('serials browse helpers', () => {
  it('reads only the section filters and counts sort apart', () => {
    const filters = readSerialFilters('manga', {
      genre: '39,12',
      sort: 'rating',
      publisher: 'Marvel',
      yearFrom: ' ',
    });
    assert.deepEqual(filters, { genre: '39,12', sort: 'rating' });
    assert.equal(countSerialFilters('manga', filters), 1);
    assert.deepEqual(readSerialFilters('comics', { publisher: ['Image'] }), {
      publisher: 'Image',
    });
  });

  it('links manga by MangaBaka ID and comics by ComicVine ID', () => {
    assert.equal(
      cardHref({
        id: 7,
        mediaType: 'manga',
        title: 'x',
        format: 'manga',
        status: 'releasing',
        authors: [],
        licensedEn: false,
      }),
      '/manga/7'
    );
    assert.equal(
      cardHref({
        id: 160294,
        cvId: 160294,
        mediaType: 'comic',
        name: 'x',
        displayName: 'x',
      }),
      '/comics/160294'
    );
  });

  it('prefers the large cover', () => {
    assert.equal(mangaCoverUrl({ small: 's', large: 'l' }), 'l');
    assert.equal(mangaCoverUrl(null), null);
  });
});

describe('chapterRows', () => {
  it('lists the range and extras in order with known titles', () => {
    assert.deepEqual(
      chapterRows(
        [9, 11],
        [
          { chapter: 9, title: 'Femme Fatale' },
          { chapter: 10.5, title: 'Extra' },
        ],
        [10.5]
      ),
      [
        { chapter: 9, title: 'Femme Fatale' },
        { chapter: 10, title: null },
        { chapter: 10.5, title: 'Extra' },
        { chapter: 11, title: null },
      ]
    );
  });
});
