import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  activeContentRatings,
  cardHref,
  chapterRows,
  clearedSerialFilters,
  contentRatingValue,
  countSerialFilters,
  isIssueReleased,
  mangaCoverUrl,
  rangeValue,
  readSerialFilters,
  seriesTypeChoices,
  seriesTypeValue,
} from './serials';

describe('serials browse helpers', () => {
  it('reads only the section filters and counts sort apart', () => {
    const filters = readSerialFilters('manga', {
      genre: '39,12',
      sort: 'rating',
      publisherId: '7',
      yearFrom: ' ',
    });
    assert.deepEqual(filters, { genre: '39,12', sort: 'rating' });
    assert.equal(countSerialFilters('manga', filters), 1);
    assert.deepEqual(readSerialFilters('comics', { publisher: ['Image'] }), {
      publisher: 'Image',
    });
    assert.deepEqual(readSerialFilters('comics', { sort: 'recent' }), {
      sort: 'recent',
    });
  });

  it('counts a range once, like the Books and Movies panels', () => {
    assert.equal(
      countSerialFilters('manga', {
        yearFrom: '1990',
        yearTo: '2000',
        volumesMax: '10',
        printOnly: 'true',
      }),
      3
    );
    assert.equal(
      countSerialFilters('comics', { issuesMin: '5', issuesMax: '50' }),
      1
    );
    assert.deepEqual(Object.keys(clearedSerialFilters('comics')).sort(), [
      'activeWithin',
      'genre',
      'imprint',
      'issuesMax',
      'issuesMin',
      'publisher',
      'publisherId',
      'seriesType',
      'status',
      'year',
      'yearFrom',
      'yearTo',
    ]);
  });

  it('keeps content ratings at Safe + Suggestive unless others are chosen', () => {
    assert.deepEqual(activeContentRatings({}), ['safe', 'suggestive']);
    assert.equal(contentRatingValue(['suggestive', 'safe']), undefined);
    assert.equal(contentRatingValue([]), undefined);
    assert.equal(
      contentRatingValue(['pornographic', 'safe', 'erotica']),
      'safe,erotica,pornographic'
    );
    assert.deepEqual(activeContentRatings({ contentRating: 'safe,erotica' }), [
      'safe',
      'erotica',
    ]);
  });

  it('folds collected editions into one series type choice', () => {
    assert.deepEqual(
      seriesTypeChoices('single_issue,trade_paperback,hardcover,omnibus'),
      ['single_issue', 'collected']
    );
    assert.equal(
      seriesTypeValue(['limited_series', 'collected']),
      'limited_series,trade_paperback,hardcover,omnibus'
    );
    assert.equal(seriesTypeValue([]), undefined);
    assert.equal(rangeValue(100, 100), undefined);
    assert.equal(rangeValue(12, 100), '12');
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
