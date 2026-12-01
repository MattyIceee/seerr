import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { BooksSettings } from '@server/lib/settings';
import type { AxiosInstance } from 'axios';

import { saveBooksSettings, type BulkGrantResult } from './booksSettingsClient';

const current: BooksSettings = {
  enabled: false,
  scriptorium: {
    url: 'https://scriptorium.example.invalid',
    apiKey: 'stored-key',
  },
  nabus: [],
  kavita: { url: '', apiKey: '', libraryIds: [] },
  plexAudiobookLibraryIds: [],
  jellyfinAudiobookLibraryIds: [],
  defaultQuota: { quotaLimit: 5, quotaDays: 30 },
  defaultPermissionsExt: 3,
  bulkGrantDone: false,
};

const bulkGrantResult: BulkGrantResult = { granted: 2, alreadyDone: false };

const createRequester = (settings = current) => {
  const calls: { url: string; data?: unknown }[] = [];
  const requester = {
    post: async <T>(url: string, data?: unknown): Promise<{ data: T }> => {
      calls.push({ url, data });

      if (url === '/api/v1/settings/books') {
        return { data: structuredClone(settings) as T };
      }

      return { data: structuredClone(bulkGrantResult) as T };
    },
  } as unknown as Pick<AxiosInstance, 'post'>;

  return { calls, requester };
};

describe('saveBooksSettings', () => {
  it('saves before granting permissions once when books are first enabled', async () => {
    const enabled = { ...current, enabled: true };
    const { calls, requester } = createRequester(enabled);

    const result = await saveBooksSettings(current, enabled, true, requester);

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.settings, { ...enabled, bulkGrantDone: true });
      assert.deepEqual(result.bulkGrant, bulkGrantResult);
    }
    assert.deepEqual(
      calls.map((call) => call.url),
      ['/api/v1/settings/books', '/api/v1/book/permissions/bulk-grant']
    );
    assert.deepEqual(calls[0].data, enabled);
  });

  it('does not grant permissions when books are already enabled', async () => {
    const enabled = { ...current, enabled: true };
    const { calls, requester } = createRequester(enabled);

    const result = await saveBooksSettings(enabled, enabled, true, requester);

    assert.equal(result.ok, true);
    assert.deepEqual(
      calls.map((call) => call.url),
      ['/api/v1/settings/books']
    );
  });

  it('does not grant permissions unless requested', async () => {
    const enabled = { ...current, enabled: true };
    const { calls, requester } = createRequester(enabled);

    const result = await saveBooksSettings(current, enabled, false, requester);

    assert.equal(result.ok, true);
    assert.deepEqual(
      calls.map((call) => call.url),
      ['/api/v1/settings/books']
    );
  });

  it('does not grant permissions after the one-time grant is done', async () => {
    const completed = { ...current, bulkGrantDone: true };
    const enabled = { ...completed, enabled: true };
    const { calls, requester } = createRequester(enabled);

    const result = await saveBooksSettings(completed, enabled, true, requester);

    assert.equal(result.ok, true);
    assert.deepEqual(
      calls.map((call) => call.url),
      ['/api/v1/settings/books']
    );
  });

  it('does not grant permissions when saving settings fails', async () => {
    const calls: string[] = [];
    const requester = {
      post: async <T>(url: string): Promise<{ data: T }> => {
        calls.push(url);
        throw new Error('Save failed');
      },
    } as unknown as Pick<AxiosInstance, 'post'>;

    const result = await saveBooksSettings(
      current,
      { ...current, enabled: true },
      true,
      requester
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.settingsSaved, false);
    }
    assert.deepEqual(calls, ['/api/v1/settings/books']);
  });

  it('reports when settings were saved but the bulk grant failed', async () => {
    const enabled = { ...current, enabled: true };
    const calls: string[] = [];
    const requester = {
      post: async <T>(url: string): Promise<{ data: T }> => {
        calls.push(url);
        if (url === '/api/v1/settings/books') {
          return { data: structuredClone(enabled) as T };
        }
        throw new Error('Bulk grant failed');
      },
    } as unknown as Pick<AxiosInstance, 'post'>;

    const result = await saveBooksSettings(current, enabled, true, requester);

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.settingsSaved, true);
    }
    assert.deepEqual(calls, [
      '/api/v1/settings/books',
      '/api/v1/book/permissions/bulk-grant',
    ]);
  });
});
