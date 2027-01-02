import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { defaultSliders, DiscoverSliderType } from './discover';

describe('DiscoverSliderType', () => {
  it('keeps the existing streaming service ids unchanged', () => {
    assert.equal(DiscoverSliderType.TMDB_MOVIE_STREAMING_SERVICES, 20);
    assert.equal(DiscoverSliderType.TMDB_TV_STREAMING_SERVICES, 21);
  });

  it('appends BOOK_LIST after every upstream slider type', () => {
    assert.equal(DiscoverSliderType.BOOK_LIST, 22);
    assert.equal(DiscoverSliderType.BOOK_GENRES, 23);
  });

  it('adds the book genres slider after the upstream built-in sliders', () => {
    assert.deepEqual(
      defaultSliders.find(
        (slider) => slider.type === DiscoverSliderType.BOOK_GENRES
      ),
      {
        type: DiscoverSliderType.BOOK_GENRES,
        enabled: true,
        isBuiltIn: true,
        order: 12,
      }
    );
  });

  it('appends the manga and comic list sliders after the book ones', () => {
    assert.equal(DiscoverSliderType.MANGA_LIST, 24);
    assert.equal(DiscoverSliderType.COMIC_LIST, 25);
    assert.deepEqual(
      defaultSliders.slice(13, 15).map(({ type, order, data }) => ({
        type,
        order,
        data,
      })),
      [
        {
          type: DiscoverSliderType.MANGA_LIST,
          order: 13,
          data: 'anilist-trending-manga',
        },
        {
          type: DiscoverSliderType.COMIC_LIST,
          order: 14,
          data: 'metron-new-this-week',
        },
      ]
    );
  });

  it('appends the manga and comic genre and filter sliders, and lists that start off', () => {
    assert.equal(DiscoverSliderType.MANGA_GENRES, 26);
    assert.equal(DiscoverSliderType.COMIC_GENRES, 27);
    assert.equal(DiscoverSliderType.MANGA_TAG, 28);
    assert.equal(DiscoverSliderType.MANGA_PUBLISHER, 29);
    assert.equal(DiscoverSliderType.COMIC_PUBLISHER, 30);
    assert.equal(DiscoverSliderType.COMIC_GENRE, 31);
    assert.deepEqual(
      defaultSliders.slice(15).map(({ type, enabled, order, data }) => ({
        type,
        enabled,
        order,
        data,
      })),
      [
        {
          type: DiscoverSliderType.MANGA_GENRES,
          enabled: true,
          order: 15,
          data: undefined,
        },
        {
          type: DiscoverSliderType.MANGA_LIST,
          enabled: false,
          order: 16,
          data: 'mangabaka-popular-manhwa',
        },
        {
          type: DiscoverSliderType.MANGA_LIST,
          enabled: false,
          order: 17,
          data: 'mangabaka-popular-novels',
        },
        {
          type: DiscoverSliderType.COMIC_GENRES,
          enabled: true,
          order: 18,
          data: undefined,
        },
        {
          type: DiscoverSliderType.COMIC_LIST,
          enabled: false,
          order: 19,
          data: 'metron-coming-soon',
        },
        {
          type: DiscoverSliderType.COMIC_LIST,
          enabled: false,
          order: 20,
          data: 'metron-new-number-ones',
        },
      ]
    );
  });
});
