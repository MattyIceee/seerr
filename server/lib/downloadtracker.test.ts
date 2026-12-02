import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import NabusAPI, { type NabusQueueItem } from '@server/books/api/nabus';
import { MediaType } from '@server/constants/media';
import Media from '@server/entity/Media';
import Edition from '@server/entity/books/Edition';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import downloadTracker, { type DownloadingItem } from './downloadtracker';

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalNabus = structuredClone(settings.books.nabus);
const originalRadarr = structuredClone(settings.radarr);
const originalSonarr = structuredClone(settings.sonarr);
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

const createDownloadingItem = (
  mediaType: MediaType,
  externalId: number,
  downloadId: string
): DownloadingItem => ({
  mediaType,
  externalId,
  size: 1000,
  sizeLeft: 250,
  status: 'downloading',
  timeLeft: '00:05:00',
  estimatedCompletionTime: new Date('2026-11-29T12:05:00Z'),
  title: 'Test Media',
  downloadId,
});

beforeEach(async () => {
  settings.books.enabled = true;
  settings.books.nabus = [createNabus()];
  settings.radarr = [];
  settings.sonarr = [];
  setForceDisabled(undefined);
  getQueueMock.resetCalls();
  getQueueMock.mockImplementation(async () => []);
  await downloadTracker.resetDownloadTracker();
});

afterEach(async () => {
  settings.books.enabled = true;
  await downloadTracker.resetDownloadTracker();
  settings.books.enabled = originalEnabled;
  settings.books.nabus = structuredClone(originalNabus);
  settings.radarr = structuredClone(originalRadarr);
  settings.sonarr = structuredClone(originalSonarr);
  setForceDisabled(originalForceDisabled);
});

describe('downloadTracker book progress', () => {
  it('polls nabus and attaches matching edition downloads to book media', async () => {
    getQueueMock.mockImplementation(async () => [
      createQueueItem({ externalId: 101, downloadId: 'download-1' }),
      createQueueItem({ externalId: 202, downloadId: 'download-2' }),
      createQueueItem({ externalId: 303, downloadId: 'download-3' }),
    ]);

    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(getQueueMock.callCount(), 1);
    assert.deepEqual(
      downloadTracker
        .getBookProgress({ externalIds: [101, 202] })
        .map((item) => item.externalId),
      [101, 202]
    );
    assert.deepEqual(downloadTracker.getBookProgress({ externalIds: [999] }), []);

    const media = new Media({
      mediaType: MediaType.BOOK,
      editions: [101, 202, 999].map(
        (hardcoverEditionId) => new Edition({ hardcoverEditionId })
      ),
    });
    media.getDownloadingItem();

    assert.deepEqual(
      media.downloadStatus?.map((item) => item.externalId),
      [101, 202]
    );
    assert.deepEqual(media.downloadStatus4k, []);
  });

  it('matches edition progress across separate server caches', async () => {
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

    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(getQueueMock.callCount(), 2);
    assert.deepEqual(
      downloadTracker.getBookProgress({ externalIds: [101] }).map((item) => item.downloadId),
      ['download-1']
    );
    assert.deepEqual(
      downloadTracker.getBookProgress({ externalIds: [202] }).map((item) => item.downloadId),
      ['download-2']
    );
  });

  it('does not duplicate progress from matching server configurations', async () => {
    settings.books.nabus = [
      createNabus({ id: 1 }),
      createNabus({ id: 2, isDefault: false }),
    ];
    getQueueMock.mockImplementation(async () => [createQueueItem()]);

    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(getQueueMock.callCount(), 1);
    assert.equal(downloadTracker.getBookProgress({ externalIds: [101] }).length, 1);
  });

  it('resets the nabus cache when books are enabled', async () => {
    getQueueMock.mockImplementation(async () => [createQueueItem()]);
    downloadTracker.updateDownloads();
    await setImmediate();
    assert.equal(downloadTracker.getBookProgress({ externalIds: [101] }).length, 1);

    await downloadTracker.resetDownloadTracker();

    assert.deepEqual(downloadTracker.getBookProgress({ externalIds: [101] }), []);
  });

  it('retains cached progress on failure and clears it after an empty poll', async () => {
    getQueueMock.mockImplementation(async () => [createQueueItem()]);
    downloadTracker.updateDownloads();
    await setImmediate();
    const cachedProgress = downloadTracker.getBookProgress({ externalIds: [101] });

    getQueueMock.resetCalls();
    getQueueMock.mockImplementation(async () => {
      throw new Error('Queue unavailable');
    });
    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(getQueueMock.callCount(), 1);
    assert.deepEqual(downloadTracker.getBookProgress({ externalIds: [101] }), cachedProgress);

    getQueueMock.mockImplementation(async () => []);
    downloadTracker.updateDownloads();
    await setImmediate();

    assert.deepEqual(downloadTracker.getBookProgress({ externalIds: [101] }), []);
  });

  it('makes no nabus calls and exposes no book progress when books are off', async () => {
    getQueueMock.mockImplementation(async () => [createQueueItem()]);
    downloadTracker.updateDownloads();
    await setImmediate();
    assert.equal(downloadTracker.getBookProgress({ externalIds: [101] }).length, 1);

    settings.books.enabled = false;
    getQueueMock.resetCalls();
    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(getQueueMock.callCount(), 0);
    assert.deepEqual(downloadTracker.getBookProgress({ externalIds: [101] }), []);
  });

  it('handles book media without loaded editions', () => {
    const media = new Media({ mediaType: MediaType.BOOK });

    media.getDownloadingItem();

    assert.deepEqual(media.downloadStatus, []);
  });

  it('matches ASIN-only queue items by asin or hardcoverBookId', async () => {
    getQueueMock.mockImplementation(async () => [
      createQueueItem({
        externalId: null,
        asin: 'B0ASIN',
        hardcoverBookId: 123,
        downloadId: 'download-asin',
      }),
    ]);

    downloadTracker.updateDownloads();
    await setImmediate();

    assert.equal(
      downloadTracker.getBookProgress({ asins: ['B0ASIN'] }).length,
      1
    );
    assert.equal(
      downloadTracker.getBookProgress({ hardcoverBookId: 123 }).length,
      1
    );
  });
});

describe('Media.getDownloadingItem movie and TV progress', () => {
  it('keeps the existing movie and TV lookup behavior including 4K', (t) => {
    const movieProgress = createDownloadingItem(
      MediaType.MOVIE,
      100,
      'movie-download'
    );
    const seriesProgress = createDownloadingItem(
      MediaType.TV,
      200,
      'series-download'
    );
    const movieMock = t.mock.method(downloadTracker, 'getMovieProgress', () => [
      movieProgress,
    ]);
    const seriesMock = t.mock.method(
      downloadTracker,
      'getSeriesProgress',
      () => [seriesProgress]
    );
    const movie = new Media({
      mediaType: MediaType.MOVIE,
      serviceId: 1,
      externalServiceId: 100,
      serviceId4k: 2,
      externalServiceId4k: 400,
    });
    const series = new Media({
      mediaType: MediaType.TV,
      serviceId: 3,
      externalServiceId: 200,
      serviceId4k: 4,
      externalServiceId4k: 500,
    });

    movie.getDownloadingItem();
    series.getDownloadingItem();

    assert.strictEqual(movie.downloadStatus?.[0], movieProgress);
    assert.strictEqual(movie.downloadStatus4k?.[0], movieProgress);
    assert.strictEqual(series.downloadStatus?.[0], seriesProgress);
    assert.strictEqual(series.downloadStatus4k?.[0], seriesProgress);
    assert.deepEqual(
      movieMock.mock.calls.map((call) => call.arguments),
      [
        [1, 100],
        [2, 400],
      ]
    );
    assert.deepEqual(
      seriesMock.mock.calls.map((call) => call.arguments),
      [
        [3, 200],
        [4, 500],
      ]
    );
  });
});
