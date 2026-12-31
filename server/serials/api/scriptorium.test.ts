import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  createSerialsClient,
  SERIALS_TIMEOUT_MS,
} from '@server/serials/api/scriptorium';
import type { AxiosInstance } from 'axios';

describe('serials scriptorium client', () => {
  it('waits long enough for a series scriptorium has not cached yet', () => {
    const client = createSerialsClient() as unknown as { axios: AxiosInstance };
    assert.equal(client.axios.defaults.timeout, SERIALS_TIMEOUT_MS);
  });
});
