import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { getSettings } from '@server/lib/settings';
import express from 'express';
import request from 'supertest';
import bookRoutes from './index';

const app = express();
app.use('/api/v1/book', bookRoutes);

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

beforeEach(() => {
  settings.books.enabled = false;
  setForceDisabled(undefined);
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setForceDisabled(originalForceDisabled);
});

describe('books router guard', () => {
  it('returns 404 when books are off', async () => {
    const res = await request(app).get('/api/v1/book/status');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Books are disabled' });
  });

  it('passes when books are on', async () => {
    settings.books.enabled = true;

    const res = await request(app).get('/api/v1/book/status');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { enabled: true });
  });

  it('returns 404 when books are force-disabled', async () => {
    settings.books.enabled = true;
    setForceDisabled('TRUE');

    const res = await request(app).get('/api/v1/book/status');

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Books are disabled' });
  });
});
