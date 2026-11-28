import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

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

    assert.equal(getRes.status, 403);
    assert.equal(postRes.status, 403);
    assert.equal(saveMock.callCount(), 0);
  });
});
