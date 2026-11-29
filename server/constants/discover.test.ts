import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DiscoverSliderType } from './discover';

describe('DiscoverSliderType', () => {
  it('keeps the existing streaming service ids unchanged', () => {
    assert.equal(DiscoverSliderType.TMDB_MOVIE_STREAMING_SERVICES, 20);
    assert.equal(DiscoverSliderType.TMDB_TV_STREAMING_SERVICES, 21);
  });

  it('appends BOOK_LIST after every upstream slider type', () => {
    assert.equal(DiscoverSliderType.BOOK_LIST, 22);
  });
});
