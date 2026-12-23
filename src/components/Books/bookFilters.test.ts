import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BOOK_SORT_PARAM,
  clearedBookFilters,
  countActiveBookFilters,
  getBookDiscoverOptions,
  hasActiveBookFilters,
  joinKeys,
  rangeValue,
  readBookFilters,
  readBookSort,
  splitKeys,
} from './bookFilters';

describe('book filters', () => {
  it('reads only known, non-empty filter parameters from the URL', () => {
    assert.deepEqual(
      readBookFilters({
        list: 'hardcover-trending-week',
        genres: 'fantasy,horror',
        moods: '',
        yearFrom: ['2015', '2016'],
        [BOOK_SORT_PARAM]: 'rating',
        other: 'x',
      }),
      { genres: 'fantasy,horror', yearFrom: '2015' }
    );
  });

  it('with no filters the page stays on the chart', () => {
    const filters = readBookFilters({ list: 'apple-top-audiobooks' });
    assert.equal(hasActiveBookFilters(filters), false);
    assert.equal(countActiveBookFilters(filters), 0);
  });

  it('counts a range once and each other filter once', () => {
    assert.equal(
      countActiveBookFilters({
        genres: 'fantasy',
        yearFrom: '2000',
        yearTo: '2010',
        pagesMax: '400',
        includeComics: 'true',
      }),
      4
    );
  });

  it('builds discover options from set filters and a non-default sort', () => {
    assert.deepEqual(
      getBookDiscoverOptions({ genres: 'fantasy', format: 'ebook' }, 'popular'),
      { genres: 'fantasy', format: 'ebook' }
    );
    assert.deepEqual(getBookDiscoverOptions({ moods: 'dark' }, 'newest'), {
      moods: 'dark',
      sort: 'newest',
    });
  });

  it('falls back to the popular sort for missing or unknown values', () => {
    assert.equal(readBookSort({}), 'popular');
    assert.equal(readBookSort({ [BOOK_SORT_PARAM]: 'title' }), 'popular');
    assert.equal(readBookSort({ [BOOK_SORT_PARAM]: 'read' }), 'read');
  });

  it('clearing removes every filter but not the chart or sort', () => {
    const cleared = clearedBookFilters();
    assert.equal(Object.keys(cleared).length, 13);
    assert.ok(Object.values(cleared).every((value) => value === undefined));
    assert.equal('list' in cleared, false);
    assert.equal(BOOK_SORT_PARAM in cleared, false);
  });

  it('treats slider bounds as no limit and round-trips key lists', () => {
    assert.equal(rangeValue(1500, 1500), undefined);
    assert.equal(rangeValue(400, 1500), '400');
    assert.deepEqual(splitKeys('fantasy,,horror'), ['fantasy', 'horror']);
    assert.deepEqual(splitKeys(undefined), []);
    assert.equal(joinKeys([]), undefined);
    assert.equal(joinKeys(['fantasy', 'horror']), 'fantasy,horror');
  });
});
