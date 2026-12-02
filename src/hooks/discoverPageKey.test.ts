import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getDiscoverPageKey } from './discoverPageKey';

describe('getDiscoverPageKey', () => {
  const endpoint = '/api/v1/book/lists/hardcover-trending-week';

  it('requests the first page', () => {
    assert.equal(
      getDiscoverPageKey(endpoint, undefined, 0),
      `${endpoint}?page=1`
    );
  });

  it('requests the next page while pages remain', () => {
    assert.equal(
      getDiscoverPageKey(endpoint, undefined, 1, { totalPages: 3 }),
      `${endpoint}?page=2`
    );
  });

  it('stops after the last page', () => {
    assert.equal(
      getDiscoverPageKey(endpoint, undefined, 3, { totalPages: 3 }),
      null
    );
  });

  it('appends and encodes extra options', () => {
    assert.equal(
      getDiscoverPageKey(endpoint, { query: 'a (b)' }, 0),
      `${endpoint}?page=1&query=a%20%28b%29`
    );
  });
});
