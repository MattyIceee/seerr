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
    assert.deepEqual(defaultSliders.at(-1), {
      type: DiscoverSliderType.BOOK_GENRES,
      enabled: true,
      isBuiltIn: true,
      order: 12,
    });
  });
});
