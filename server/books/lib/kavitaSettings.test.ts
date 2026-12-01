import KavitaAPI, { KavitaError } from '@server/books/api/kavita';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import {
  filterBookLibraries,
  kavitaConfigured,
  resolveKavitaConfig,
  testKavita,
} from './kavitaSettings';

afterEach(() => {
  mock.restoreAll();
});

describe('kavitaConfigured', () => {
  it('requires both a URL and an API key', () => {
    assert.equal(kavitaConfigured({ url: 'http://k', apiKey: 'key' }), true);
    assert.equal(kavitaConfigured({ url: '', apiKey: 'key' }), false);
    assert.equal(kavitaConfigured({ url: 'http://k', apiKey: '  ' }), false);
  });
});

describe('filterBookLibraries', () => {
  it('keeps only Book (type 2) libraries', () => {
    const libraries = filterBookLibraries([
      { id: 1, name: 'Manga', type: 0 },
      { id: 2, name: 'Ebooks', type: 2 },
      { id: 3, name: 'Comics', type: 1 },
      { id: 4, name: 'Novels', type: 2 },
    ]);

    assert.deepEqual(libraries, [
      { id: 2, name: 'Ebooks' },
      { id: 4, name: 'Novels' },
    ]);
  });
});

describe('resolveKavitaConfig', () => {
  const stored = { url: 'http://stored', apiKey: 'stored-key' };

  it('keeps the stored key when the placeholder is submitted', () => {
    assert.deepEqual(
      resolveKavitaConfig({ url: 'http://new', apiKey: '********' }, stored),
      { url: 'http://new', apiKey: 'stored-key' }
    );
  });

  it('uses the stored URL and key when nothing is submitted', () => {
    assert.deepEqual(resolveKavitaConfig(undefined, stored), stored);
  });

  it('uses a submitted key over the stored one', () => {
    assert.equal(
      resolveKavitaConfig({ apiKey: 'replacement' }, stored).apiKey,
      'replacement'
    );
  });
});

describe('testKavita', () => {
  it('reports key expiry and the Book libraries on success', async () => {
    mock.method(KavitaAPI.prototype, 'getAuthKeyExpiry', async () => ({
      expiresAt: '2026-12-31T00:00:00Z',
    }));
    mock.method(KavitaAPI.prototype, 'getLibraries', async () => [
      { id: 1, name: 'Manga', type: 0 },
      { id: 2, name: 'Ebooks', type: 2 },
    ]);

    const result = await testKavita({ url: 'http://k', apiKey: 'key' });

    assert.deepEqual(result, {
      ok: true,
      expiresAt: '2026-12-31T00:00:00Z',
      libraries: [{ id: 2, name: 'Ebooks' }],
    });
  });

  it('reports a null expiry when the key never expires', async () => {
    mock.method(KavitaAPI.prototype, 'getAuthKeyExpiry', async () => ({
      expiresAt: null,
    }));
    mock.method(KavitaAPI.prototype, 'getLibraries', async () => []);

    const result = await testKavita({ url: 'http://k', apiKey: 'key' });

    assert.deepEqual(result, { ok: true, expiresAt: null, libraries: [] });
  });

  it('returns the client error message on failure', async () => {
    mock.method(KavitaAPI.prototype, 'getAuthKeyExpiry', async () => {
      throw new KavitaError(401, 'Kavita rejected the API key.');
    });

    const result = await testKavita({ url: 'http://k', apiKey: 'bad' });

    assert.deepEqual(result, {
      ok: false,
      error: 'Kavita rejected the API key.',
    });
  });
});
