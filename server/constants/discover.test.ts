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
      defaultSliders.slice(-2).map(({ type, order, data }) => ({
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
});
