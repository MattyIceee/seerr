import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import KavitaAPI, { KavitaError } from '@server/books/api/kavita';
import ScriptoriumAPI from '@server/books/api/scriptorium';
import * as schedule from '@server/job/schedule';
import type { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import type { BooksSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import express from 'express';
import request from 'supertest';
import booksSettingsRoutes from './books';

const API_KEY_PLACEHOLDER = '********';
const settings = getSettings();
const originalBooks = structuredClone(settings.books);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
const saveMock = mock.method(settings, 'save').mock;
saveMock.mockImplementation(async () => undefined);
const whoamiMock = mock.method(ScriptoriumAPI.prototype, 'whoami').mock;
const startJobsMock = mock.method(schedule, 'startJobs').mock;
startJobsMock.mockImplementation(() => undefined);

const storedBooks: BooksSettings = {
  enabled: false,
  scriptorium: { url: '', apiKey: 'scriptorium-test-key' },
  nabus: [
    {
      id: 0,
      name: 'Nabus',
      hostname: '',
      port: 80,
      useSsl: false,
      apiKey: 'nabus-test-key',
      isDefault: true,
      syncEnabled: false,
      audiobookProfileId: 1,
      audiobookRootFolder: '',
      ebookProfileId: 2,
      ebookRootFolder: '',
    },
  ],
  kavita: { url: '', apiKey: 'kavita-test-key', libraryIds: [1] },
  plexAudiobookLibraryIds: ['1'],
  jellyfinAudiobookLibraryIds: ['jf-1'],
  defaultQuota: { quotaLimit: 5, quotaDays: 30 },
  defaultPermissionsExt: 3,
  bulkGrantDone: false,
};

const createApp = (canManageSettings: boolean) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = {
      hasPermission: (permission: Permission) =>
        canManageSettings && permission === Permission.MANAGE_SETTINGS,
    } as User;
    next();
  });
  app.use('/settings/books', booksSettingsRoutes);
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        return next(err);
      }

      res.status(err.status ?? 500).json({ message: err.message });
    }
  );
  return app;
};

const app = createApp(true);

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

beforeEach(() => {
  settings.books = structuredClone(storedBooks);
  saveMock.resetCalls();
  whoamiMock.resetCalls();
  whoamiMock.mockImplementation(async () => ({ client: 'seerr' }));
  startJobsMock.resetCalls();
  startJobsMock.mockImplementation(() => undefined);
  setForceDisabled(undefined);
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
  settings.books.defaultQuota = structuredClone(originalBooks.defaultQuota);
  setForceDisabled(originalForceDisabled);
});

describe('books settings API', () => {
  it('masks every non-empty API key on read', async () => {
    const res = await request(app).get('/settings/books');

    assert.equal(res.status, 200);
    assert.equal(res.body.forceDisabled, false);
    assert.equal(res.body.scriptorium.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(res.body.nabus[0].apiKey, API_KEY_PLACEHOLDER);
    assert.equal(res.body.kavita.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(
      JSON.stringify(res.body).includes('scriptorium-test-key'),
      false
    );
    assert.equal(JSON.stringify(res.body).includes('nabus-test-key'), false);
    assert.equal(JSON.stringify(res.body).includes('kavita-test-key'), false);
    assert.equal(settings.books.scriptorium.apiKey, 'scriptorium-test-key');
    assert.equal(settings.books.nabus[0].apiKey, 'nabus-test-key');
    assert.equal(settings.books.kavita.apiKey, 'kavita-test-key');
  });

  it('reports the force-disabled state', async () => {
    setForceDisabled('TRUE');

    const res = await request(app).get('/settings/books');

    assert.equal(res.status, 200);
    assert.equal(res.body.forceDisabled, true);
  });

  it('preserves stored keys when placeholders are submitted', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);
    const body = {
      ...structuredClone(storedBooks),
      enabled: true,
      scriptorium: { ...storedBooks.scriptorium, apiKey: API_KEY_PLACEHOLDER },
      nabus: storedBooks.nabus.map((nabus) => ({
        ...nabus,
        apiKey: API_KEY_PLACEHOLDER,
      })),
      kavita: { ...storedBooks.kavita, apiKey: API_KEY_PLACEHOLDER },
    };

    const res = await request(app).post('/settings/books').send(body);

    assert.equal(res.status, 200);
    assert.equal(res.body.enabled, true);
    assert.equal(res.body.scriptorium.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(res.body.nabus[0].apiKey, API_KEY_PLACEHOLDER);
    assert.equal(res.body.kavita.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(settings.books.enabled, true);
    assert.equal(settings.books.scriptorium.apiKey, 'scriptorium-test-key');
    assert.equal(settings.books.nabus[0].apiKey, 'nabus-test-key');
    assert.equal(settings.books.kavita.apiKey, 'kavita-test-key');
    assert.equal(saveMock.callCount(), 1);
    assert.equal(whoamiMock.callCount(), 1);
  });

  it('saves replacement keys without returning them', async () => {
    const body = {
      ...structuredClone(storedBooks),
      scriptorium: {
        ...storedBooks.scriptorium,
        apiKey: 'new-scriptorium-key',
      },
      nabus: storedBooks.nabus.map((nabus) => ({
        ...nabus,
        apiKey: 'new-nabus-key',
      })),
      kavita: { ...storedBooks.kavita, apiKey: 'new-kavita-key' },
    };

    const res = await request(app).post('/settings/books').send(body);

    assert.equal(res.status, 200);
    assert.equal(
      JSON.stringify(res.body).includes('new-scriptorium-key'),
      false
    );
    assert.equal(JSON.stringify(res.body).includes('new-nabus-key'), false);
    assert.equal(JSON.stringify(res.body).includes('new-kavita-key'), false);
    assert.equal(settings.books.scriptorium.apiKey, 'new-scriptorium-key');
    assert.equal(settings.books.nabus[0].apiKey, 'new-nabus-key');
    assert.equal(settings.books.kavita.apiKey, 'new-kavita-key');
  });

  it('clears removed quota values', async () => {
    const res = await request(app)
      .post('/settings/books')
      .send({ ...structuredClone(storedBooks), defaultQuota: {} });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.defaultQuota, {});
    assert.deepEqual(settings.books.defaultQuota, {});
  });

  it('rejects invalid settings', async () => {
    const res = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, enabled: 'yes' });

    assert.equal(res.status, 400);
    assert.equal(saveMock.callCount(), 0);
    assert.equal(settings.books.enabled, false);
  });

  it('keeps the bulk grant completion marker server-owned', async () => {
    settings.books.bulkGrantDone = true;
    const resetAttempt = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, bulkGrantDone: false });

    assert.equal(resetAttempt.status, 200);
    assert.equal(settings.books.bulkGrantDone, true);

    settings.books.bulkGrantDone = false;
    const prematureAttempt = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, bulkGrantDone: true });

    assert.equal(prematureAttempt.status, 200);
    assert.equal(settings.books.bulkGrantDone, false);
  });

  it('requires MANAGE_SETTINGS', async () => {
    const restrictedApp = createApp(false);

    const getRes = await request(restrictedApp).get('/settings/books');
    const postRes = await request(restrictedApp)
      .post('/settings/books')
      .send(storedBooks);
    const testRes = await request(restrictedApp)
      .post('/settings/books/test-scriptorium')
      .send({});

    assert.equal(getRes.status, 403);
    assert.equal(postRes.status, 403);
    assert.equal(testRes.status, 403);
    assert.equal(saveMock.callCount(), 0);
    assert.equal(whoamiMock.callCount(), 0);
  });
});

describe('POST /api/v1/settings/books/test-scriptorium', () => {
  it('tests the stored connection when fields are omitted', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);

    const res = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({});

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, client: { client: 'seerr' } });
    assert.equal(whoamiMock.callCount(), 1);
    assert.equal(saveMock.callCount(), 0);
  });

  it('tests submitted connection fields', async () => {
    const res = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({
        scriptorium: {
          url: 'http://replacement.test/',
          apiKey: API_KEY_PLACEHOLDER,
        },
      });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, client: { client: 'seerr' } });
    assert.equal(settings.books.scriptorium.apiKey, 'scriptorium-test-key');
    assert.equal(saveMock.callCount(), 0);
  });

  it('uses stored fields when only one connection field is submitted', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);

    const urlRes = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({ scriptorium: { url: 'http://replacement.test' } });
    const keyRes = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({ scriptorium: { apiKey: 'replacement-test-key' } });

    assert.equal(urlRes.status, 200);
    assert.equal(urlRes.body.ok, true);
    assert.equal(keyRes.status, 200);
    assert.equal(keyRes.body.ok, true);
    assert.equal(whoamiMock.callCount(), 2);
    assert.equal(saveMock.callCount(), 0);
  });

  it('returns a clear failure for an unavailable service', async () => {
    whoamiMock.mockImplementation(async () => {
      throw new Error('Unable to communicate with scriptorium.');
    });

    const res = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({});

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      ok: false,
      error: 'Unable to communicate with scriptorium.',
    });
  });

  it('rejects invalid connection fields without calling scriptorium', async () => {
    const res = await request(app)
      .post('/settings/books/test-scriptorium')
      .send({ scriptorium: { url: 42, apiKey: false } });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      ok: false,
      error: 'A valid scriptorium URL and API key are required.',
    });
    assert.equal(whoamiMock.callCount(), 0);
  });
});

describe('enabling books', () => {
  it('refuses enabling without a passing scriptorium test', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);
    whoamiMock.mockImplementation(async () => {
      throw new Error('Unable to communicate with scriptorium.');
    });

    const res = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, enabled: true });

    assert.equal(res.status, 400);
    assert.equal(
      res.body.message,
      'Books cannot be enabled until the scriptorium connection test succeeds.'
    );
    assert.equal(settings.books.enabled, false);
    assert.equal(saveMock.callCount(), 0);
    assert.equal(whoamiMock.callCount(), 1);
  });

  it('enables books after a successful save-time connection test', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);

    const res = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, enabled: true });

    assert.equal(res.status, 200);
    assert.equal(res.body.enabled, true);
    assert.equal(settings.books.enabled, true);
    assert.equal(whoamiMock.callCount(), 1);
    assert.equal(saveMock.callCount(), 1);
  });

  it('does not retest an already enabled books setting', async () => {
    storedBooks.scriptorium.url = 'http://scriptorium.test';
    settings.books = structuredClone(storedBooks);
    settings.books.enabled = true;

    const res = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, defaultQuota: {} });

    assert.equal(res.status, 200);
    assert.equal(whoamiMock.callCount(), 0);
    assert.equal(saveMock.callCount(), 1);
  });

  it('can disable books without testing scriptorium', async () => {
    settings.books = structuredClone(storedBooks);
    settings.books.enabled = true;

    const res = await request(app).post('/settings/books').send(storedBooks);

    assert.equal(res.status, 200);
    assert.equal(res.body.enabled, false);
    assert.equal(whoamiMock.callCount(), 0);
  });
});

describe('POST /api/v1/settings/books/test-kavita', () => {
  const stubs: { mock: { restore(): void } }[] = [];

  const stubKavita = (
    libraries: { id: number; name: string; type: number }[],
    expiresAt: string | null = null
  ) => {
    stubs.push(
      mock.method(KavitaAPI.prototype, 'getAuthKeyExpiry', async () => ({
        expiresAt,
      }))
    );
    stubs.push(
      mock.method(KavitaAPI.prototype, 'getLibraries', async () => libraries)
    );
  };

  afterEach(() => {
    stubs.splice(0).forEach((stub) => stub.mock.restore());
  });

  it('tests the stored connection and lists only Book libraries', async () => {
    settings.books = structuredClone(storedBooks);
    settings.books.kavita.url = 'http://kavita.test';
    stubKavita(
      [
        { id: 1, name: 'Manga', type: 0 },
        { id: 2, name: 'Ebooks', type: 2 },
      ],
      '2026-12-31T00:00:00Z'
    );

    const res = await request(app)
      .post('/settings/books/test-kavita')
      .send({});

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      ok: true,
      expiresAt: '2026-12-31T00:00:00Z',
      libraries: [{ id: 2, name: 'Ebooks' }],
    });
    assert.equal(saveMock.callCount(), 0);
  });

  it('tests submitted connection fields', async () => {
    stubKavita([{ id: 2, name: 'Ebooks', type: 2 }]);

    const res = await request(app)
      .post('/settings/books/test-kavita')
      .send({ kavita: { url: 'http://submitted.test', apiKey: 'new-key' } });

    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.expiresAt, null);
  });

  it('returns a failure result when Kavita rejects the key', async () => {
    stubs.push(
      mock.method(KavitaAPI.prototype, 'getAuthKeyExpiry', async () => {
        throw new KavitaError(401, 'Kavita rejected the API key.');
      })
    );

    const res = await request(app)
      .post('/settings/books/test-kavita')
      .send({ kavita: { url: 'http://kavita.test', apiKey: 'bad' } });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      ok: false,
      error: 'Kavita rejected the API key.',
    });
  });

  it('rejects invalid connection fields', async () => {
    const res = await request(app)
      .post('/settings/books/test-kavita')
      .send({ kavita: { url: 5 } });

    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
  });

  it('requires MANAGE_SETTINGS', async () => {
    const res = await request(createApp(false))
      .post('/settings/books/test-kavita')
      .send({});

    assert.equal(res.status, 403);
  });

  it('restarts jobs when Kavita becomes configured', async () => {
    settings.books = structuredClone(storedBooks);

    const res = await request(app)
      .post('/settings/books')
      .send({
        ...storedBooks,
        kavita: { ...storedBooks.kavita, url: 'http://kavita.test' },
        defaultQuota: {},
      });

    assert.equal(res.status, 200);
    assert.equal(startJobsMock.callCount(), 1);
  });

  it('does not restart jobs when the Kavita configuration is unchanged', async () => {
    settings.books = structuredClone(storedBooks);

    const res = await request(app)
      .post('/settings/books')
      .send({ ...storedBooks, defaultQuota: {} });

    assert.equal(res.status, 200);
    assert.equal(startJobsMock.callCount(), 0);
  });
});
