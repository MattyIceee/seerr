import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getBookListTitle } from './bookList';

describe('getBookListTitle', () => {
  it('uses the list name when no attribution is required', () => {
    assert.equal(
      getBookListTitle({ name: 'Trending on Hardcover', attribution: null }),
      'Trending on Hardcover'
    );
  });

  it('includes the attribution returned by scriptorium', () => {
    assert.equal(
      getBookListTitle({
        name: 'Audio Fiction',
        attribution: 'Data provided by The New York Times',
      }),
      'Audio Fiction — Data provided by The New York Times'
    );
  });
});
