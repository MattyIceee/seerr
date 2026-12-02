import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import NabusAPI, { type NabusQueueItem } from '@server/books/api/nabus';
import { MediaType } from '@server/constants/media';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import { updateNabusDownloads } from './downloads';

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalNabus = structuredClone(settings.books.nabus);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
const getQueueMock = mock.method(NabusAPI.prototype, 'getQueue').mock;

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

const createNabus = (
  overrides: Partial<NabusSettings> = {}
): NabusSettings => ({
  id: 1,
  name: 'Primary',
  hostname: '127.0.0.1',
  port: 8080,
  useSsl: false,
  apiKey: 'nabus-test-key',
  isDefault: true,
  syncEnabled: true,
  audiobookProfileId: 1,
  audiobookRootFolder: '/audiobooks',
  ebookProfileId: 2,
  ebookRootFolder: '/ebooks',
  ...overrides,
});

const createQueueItem = (
  overrides: Partial<NabusQueueItem> = {}
): NabusQueueItem => ({
  externalId: 101,
  size: 1000,
  sizeLeft: 250,
  status: 'downloading',
  timeLeft: '00:05:00',
  estimatedCompletionTime: '2026-11-29T12:05:00Z',
  title: 'Test Book',
  downloadId: 'download-1',
  ...overrides,
});

beforeEach(() => {
  settings.books.enabled = true;
  settings.books.nabus = [createNabus()];
  setForceDisabled(undefined);
  getQueueMock.resetCalls();
  getQueueMock.mockImplementation(async () => []);
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  settings.books.nabus = structuredClone(originalNabus);
  setForceDisabled(originalForceDisabled);
});

describe('updateNabusDownloads', () => {
  it('maps queue items to book downloading items', async () => {
    getQueueMock.mockImplementation(async () => [createQueueItem()]);

    const downloads = await updateNabusDownloads();

    assert.equal(getQueueMock.callCount(), 1);
    assert.deepEqual(downloads, {
      1: [
        {
          externalId: 101,
          asin: null,
          hardcoverBookId: null,
          estimatedCompletionTime: new Date('2026-11-29T12:05:00Z'),
          mediaType: MediaType.BOOK,
          size: 1000,
          sizeLeft: 250,
          status: 'downloading',
          timeLeft: '00:05:00',
          title: 'Test Book',
          downloadId: 'download-1',
        },
      ],
    });
  });

  it('maps unknown times and download ids without inventing a 1970 date', async () => {
    getQueueMock.mockImplementation(async () => [
      createQueueItem({
        status: 'searching',
        size: 0,
        sizeLeft: 0,
        timeLeft: null,
        estimatedCompletionTime: null,
        downloadId: null,
      }),
    ]);

    const downloads = await updateNabusDownloads();
    const [item] = downloads[1];

    assert.equal(item.estimatedCompletionTime, undefined);
    assert.equal(item.timeLeft, '');
    assert.equal(item.downloadId, '');
    assert.equal(item.status, 'searching');
  });

  it('keeps queue caches separate for each nabus server', async () => {
    settings.books.nabus = [
      createNabus({ id: 1, port: 8081 }),
      createNabus({ id: 2, port: 8082, isDefault: false }),
    ];
    getQueueMock.mockImplementation(async function (this: NabusAPI) {
      const client = this as unknown as {
        axios: { defaults: { baseURL?: string } };
      };

      return client.axios.defaults.baseURL?.includes(':8081')
        ? [createQueueItem({ externalId: 101, downloadId: 'download-1' })]
        : [createQueueItem({ externalId: 202, downloadId: 'download-2' })];
    });

    const downloads = await updateNabusDownloads();

    assert.equal(getQueueMock.callCount(), 2);
    assert.deepEqual(Object.keys(downloads).sort(), ['1', '2']);
    assert.deepEqual(
      downloads[1].map((item) => item.externalId),
      [101]
    );
    assert.deepEqual(
      downloads[2].map((item) => item.externalId),
      [202]
    );
  });

  it('polls duplicate server configurations once and shares their cache', async () => {
    settings.books.nabus = [
      createNabus({ id: 1 }),
      createNabus({ id: 2, isDefault: false }),
    ];
    getQueueMock.mockImplementation(async () => [createQueueItem()]);

    const downloads = await updateNabusDownloads();

    assert.equal(getQueueMock.callCount(), 1);
    assert.strictEqual(downloads[1], downloads[2]);
    assert.deepEqual(
      downloads[2].map((item) => item.externalId),
      [101]
    );
  });

  it('does not poll servers with sync disabled', async () => {
    settings.books.nabus = [
      createNabus({ id: 1, syncEnabled: false }),
      createNabus({ id: 2, port: 8081, isDefault: false }),
    ];
    getQueueMock.mockImplementation(async () => [createQueueItem()]);

    const downloads = await updateNabusDownloads();

    assert.equal(getQueueMock.callCount(), 1);
    assert.deepEqual(Object.keys(downloads), ['2']);
  });

  it('makes no queue calls when books are disabled', async () => {
    settings.books.enabled = false;
    setForceDisabled(undefined);

    const downloads = await updateNabusDownloads();

    assert.deepEqual(downloads, {});
    assert.equal(getQueueMock.callCount(), 0);
  });

  it('makes no queue calls when books are force disabled', async () => {
    settings.books.enabled = true;
    setForceDisabled('true');

    const downloads = await updateNabusDownloads();

    assert.deepEqual(downloads, {});
    assert.equal(getQueueMock.callCount(), 0);
  });

  it('keeps other server caches when one queue request fails', async () => {
    settings.books.nabus = [
      createNabus({ id: 1, port: 8081 }),
      createNabus({ id: 2, port: 8082, isDefault: false }),
    ];
    getQueueMock.mockImplementation(async function (this: NabusAPI) {
      const client = this as unknown as {
        axios: { defaults: { baseURL?: string } };
      };

      if (client.axios.defaults.baseURL?.includes(':8081')) {
        throw new Error('Queue unavailable');
      }

      return [createQueueItem({ externalId: 202 })];
    });

    const downloads = await updateNabusDownloads();

    assert.equal(getQueueMock.callCount(), 2);
    assert.deepEqual(Object.keys(downloads), ['2']);
    assert.deepEqual(
      downloads[2].map((item) => item.externalId),
      [202]
    );
  });

  it('maps ASIN-only queue items for matching', async () => {
    getQueueMock.mockImplementation(async () => [
      createQueueItem({
        externalId: null,
        asin: 'B0TEST',
        hardcoverBookId: 123,
        downloadId: 'download-asin',
      }),
    ]);

    const downloads = await updateNabusDownloads();
    assert.equal(downloads[1][0].asin, 'B0TEST');
    assert.equal(downloads[1][0].hardcoverBookId, 123);
    assert.equal(downloads[1][0].externalId, null);
  });
});
