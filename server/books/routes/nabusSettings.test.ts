import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import NabusAPI, {
  type NabusProfile,
  type NabusRootFolder,
  type NabusSystemStatus,
} from '@server/books/api/nabus';
import type { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import booksSettingsRoutes from '@server/routes/settings/books';
import express from 'express';
import request from 'supertest';

const API_KEY_PLACEHOLDER = '********';
const API_KEY = 'nabus-secret-test-key';
const settings = getSettings();
const originalNabus = structuredClone(settings.books.nabus);
const saveMock = mock.method(settings, 'save').mock;
const statusMock = mock.method(NabusAPI.prototype, 'getSystemStatus').mock;
const profilesMock = mock.method(NabusAPI.prototype, 'getProfiles').mock;
const rootFoldersMock = mock.method(NabusAPI.prototype, 'getRootFolders').mock;

const profiles: NabusProfile[] = [
  { id: 1, name: 'Audiobook', format: 'audiobook' },
  { id: 2, name: 'Ebook', format: 'ebook' },
];
const rootFolders: NabusRootFolder[] = [
  { id: 1, path: '/audiobooks' },
  { id: 2, path: '/ebooks' },
];
const status: NabusSystemStatus = { version: '1.0.0', healthy: true };

const createNabus = (
  overrides: Partial<NabusSettings> = {}
): NabusSettings => ({
  id: 0,
  name: 'Primary',
  hostname: 'nabus.example.invalid',
  port: 8080,
  useSsl: false,
  baseUrl: '/nabus',
  apiKey: API_KEY,
  isDefault: true,
  syncEnabled: true,
  audiobookProfileId: 1,
  audiobookRootFolder: '/audiobooks',
  ebookProfileId: 2,
  ebookRootFolder: '/ebooks',
  ...overrides,
});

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

beforeEach(() => {
  settings.books.nabus = [
    createNabus(),
    createNabus({
      id: 2,
      name: 'Secondary',
      apiKey: 'secondary-test-key',
      isDefault: false,
    }),
  ];
  saveMock.resetCalls();
  saveMock.mockImplementation(async () => undefined);
  statusMock.resetCalls();
  statusMock.mockImplementation(async () => status);
  profilesMock.resetCalls();
  profilesMock.mockImplementation(async () => profiles);
  rootFoldersMock.resetCalls();
  rootFoldersMock.mockImplementation(async () => rootFolders);
});

afterEach(() => {
  settings.books.nabus = structuredClone(originalNabus);
});

describe('GET /api/v1/settings/books/nabus', () => {
  it('returns every server with API keys masked', async () => {
    const res = await request(app).get('/settings/books/nabus');

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 2);
    assert.ok(
      res.body.every(
        (nabus: NabusSettings) => nabus.apiKey === API_KEY_PLACEHOLDER
      )
    );
    assert.equal(JSON.stringify(res.body).includes(API_KEY), false);
    assert.equal(
      JSON.stringify(res.body).includes('secondary-test-key'),
      false
    );
    assert.equal(settings.books.nabus[0].apiKey, API_KEY);
  });
});

describe('POST /api/v1/settings/books/nabus', () => {
  it('assigns the next id and keeps exactly one default', async () => {
    const res = await request(app)
      .post('/settings/books/nabus')
      .send(createNabus({ id: 99, name: 'New default', isDefault: true }));

    assert.equal(res.status, 201);
    assert.equal(res.body.id, 3);
    assert.equal(res.body.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(settings.books.nabus.length, 3);
    assert.equal(settings.books.nabus[2].id, 3);
    assert.equal(settings.books.nabus[2].apiKey, API_KEY);
    assert.equal(
      settings.books.nabus.filter((nabus) => nabus.isDefault).length,
      1
    );
    assert.equal(settings.books.nabus[2].isDefault, true);
    assert.equal(saveMock.callCount(), 1);
  });

  it('does not reuse ids after a deletion', async () => {
    settings.books.nabus.shift();

    const res = await request(app)
      .post('/settings/books/nabus')
      .send(createNabus({ name: 'Replacement', isDefault: false }));

    assert.equal(res.status, 201);
    assert.equal(res.body.id, 3);
  });

  it('rejects a placeholder key for a new server', async () => {
    const res = await request(app)
      .post('/settings/books/nabus')
      .send(createNabus({ apiKey: API_KEY_PLACEHOLDER }));

    assert.equal(res.status, 400);
    assert.equal(settings.books.nabus.length, 2);
    assert.equal(saveMock.callCount(), 0);
  });

  it('rejects invalid settings without saving', async () => {
    const res = await request(app)
      .post('/settings/books/nabus')
      .send(createNabus({ port: 0 }));

    assert.equal(res.status, 400);
    assert.equal(saveMock.callCount(), 0);
  });
});

describe('PUT /api/v1/settings/books/nabus/:id', () => {
  it('updates a server, preserves a masked key, and uses the path id', async () => {
    const res = await request(app)
      .put('/settings/books/nabus/2')
      .send(
        createNabus({
          id: 99,
          name: 'Updated',
          apiKey: API_KEY_PLACEHOLDER,
          isDefault: true,
        })
      );

    assert.equal(res.status, 200);
    assert.equal(res.body.id, 2);
    assert.equal(res.body.name, 'Updated');
    assert.equal(res.body.apiKey, API_KEY_PLACEHOLDER);
    assert.equal(settings.books.nabus[1].apiKey, 'secondary-test-key');
    assert.equal(settings.books.nabus[0].isDefault, false);
    assert.equal(settings.books.nabus[1].isDefault, true);
    assert.equal(saveMock.callCount(), 1);
  });

  it('stores a replacement key without returning it', async () => {
    const res = await request(app)
      .put('/settings/books/nabus/0')
      .send(createNabus({ apiKey: 'replacement-test-key' }));

    assert.equal(res.status, 200);
    assert.equal(
      JSON.stringify(res.body).includes('replacement-test-key'),
      false
    );
    assert.equal(settings.books.nabus[0].apiKey, 'replacement-test-key');
  });

  it('returns 404 for an unknown server', async () => {
    const res = await request(app)
      .put('/settings/books/nabus/99')
      .send(createNabus());

    assert.equal(res.status, 404);
    assert.equal(saveMock.callCount(), 0);
  });
});

describe('DELETE /api/v1/settings/books/nabus/:id', () => {
  it('deletes a server and returns it with its key masked', async () => {
    const res = await request(app).delete('/settings/books/nabus/2');

    assert.equal(res.status, 200);
    assert.equal(res.body.id, 2);
    assert.equal(res.body.apiKey, API_KEY_PLACEHOLDER);
    assert.deepEqual(
      settings.books.nabus.map((nabus) => nabus.id),
      [0]
    );
    assert.equal(saveMock.callCount(), 1);
  });

  it('returns 404 for an unknown server', async () => {
    const res = await request(app).delete('/settings/books/nabus/99');

    assert.equal(res.status, 404);
    assert.equal(saveMock.callCount(), 0);
  });
});

describe('POST /api/v1/settings/books/nabus/test', () => {
  it('returns health, version, profiles, and root folders', async () => {
    const res = await request(app).post('/settings/books/nabus/test').send({
      hostname: 'nabus.example.invalid',
      port: 8080,
      useSsl: false,
      baseUrl: '/nabus',
      apiKey: API_KEY,
    });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      version: '1.0.0',
      healthy: true,
      profiles,
      rootFolders,
    });
    assert.equal(statusMock.callCount(), 1);
    assert.equal(profilesMock.callCount(), 1);
    assert.equal(rootFoldersMock.callCount(), 1);
    assert.equal(saveMock.callCount(), 0);
  });

  it('resolves a masked key from the edited server', async () => {
    const res = await request(app).post('/settings/books/nabus/test').send({
      id: 2,
      hostname: 'nabus.example.invalid',
      port: 8080,
      useSsl: false,
      apiKey: API_KEY_PLACEHOLDER,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.healthy, true);
    assert.equal(settings.books.nabus[1].apiKey, 'secondary-test-key');
  });

  it('surfaces an unhealthy service', async () => {
    statusMock.mockImplementation(async () => ({
      version: '1.0.0',
      healthy: false,
    }));

    const res = await request(app).post('/settings/books/nabus/test').send({
      hostname: 'nabus.example.invalid',
      port: 8080,
      useSsl: false,
      apiKey: API_KEY,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.healthy, false);
  });

  it('returns a sanitized failure when nabus is unavailable', async () => {
    statusMock.mockImplementation(async () => {
      throw new Error(`Request failed with ${API_KEY}`);
    });

    const res = await request(app).post('/settings/books/nabus/test').send({
      hostname: 'nabus.example.invalid',
      port: 8080,
      useSsl: false,
      apiKey: API_KEY,
    });

    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { message: 'Failed to connect to nabus' });
  });

  it('rejects invalid fields without calling nabus', async () => {
    const res = await request(app)
      .post('/settings/books/nabus/test')
      .send({ hostname: '', port: 8080, useSsl: false, apiKey: API_KEY });

    assert.equal(res.status, 400);
    assert.equal(statusMock.callCount(), 0);
    assert.equal(profilesMock.callCount(), 0);
    assert.equal(rootFoldersMock.callCount(), 0);
  });
});

describe('nabus settings authorization', () => {
  it('requires MANAGE_SETTINGS for every route', async () => {
    const restrictedApp = createApp(false);
    const body = createNabus();

    const responses = [
      await request(restrictedApp).get('/settings/books/nabus'),
      await request(restrictedApp).post('/settings/books/nabus').send(body),
      await request(restrictedApp).put('/settings/books/nabus/0').send(body),
      await request(restrictedApp).delete('/settings/books/nabus/0'),
      await request(restrictedApp)
        .post('/settings/books/nabus/test')
        .send(body),
    ];

    assert.ok(responses.every((response) => response.status === 403));
    assert.equal(saveMock.callCount(), 0);
    assert.equal(statusMock.callCount(), 0);
  });
});
