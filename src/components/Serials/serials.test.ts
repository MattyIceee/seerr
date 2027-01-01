import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  cardHref,
  chapterRows,
  countSerialFilters,
  isIssueReleased,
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

describe('isIssueReleased', () => {
  const now = new Date(2027, 0, 1, 12);
  it('counts past and same-day store dates as released', () => {
    assert.equal(isIssueReleased({ storeDate: '2026-12-30' }, now), true);
    assert.equal(isIssueReleased({ storeDate: '2027-01-01' }, now), true);
  });
  it('treats future or missing dates as not released', () => {
    assert.equal(isIssueReleased({ storeDate: '2027-01-27' }, now), false);
    assert.equal(isIssueReleased({}, now), false);
  });
  it('falls back to the cover date', () => {
    assert.equal(
      isIssueReleased({ storeDate: null, coverDate: '2026-11-01' }, now),
      true
    );
  });
});
