import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import {
  ScriptoriumError,
  type ScriptoriumBook,
} from '@server/books/api/scriptorium';
import { PermissionExt } from '@server/books/lib/permissionsExt';
import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import EditionRequest from '@server/entity/books/EditionRequest';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import request from 'supertest';
import { createBookRequestRoutes } from './request';

const makeEdition = (bookId: number, id: number) => ({
  id,
  bookId,
  format: 'audiobook' as const,
  narrators: [],
  usersCount: 0,
});

const makeBook = (id: number): ScriptoriumBook => ({
  id,
  title: `Book ${id}`,
  subtitle: null,
  authors: [],
  usersCount: 0,
  hasAudiobook: true,
  hasEbook: false,
  series: [],
  ratingsCount: 0,
  tags: [],
  similarIds: [],
  editions: {
    audiobook: [makeEdition(id, 101), makeEdition(id, 102)],
    ebook: [],
  },
  preferredEditions: { audiobook: 101 },
  fetchedAt: '2026-01-01T00:00:00.000Z',
});

let actingUser: User | undefined;
const getBookMock = mock.fn(
  async (id: number): Promise<ScriptoriumBook | null> => makeBook(id)
);
const clientFactory = () => ({ getBook: getBookMock });

const currentUser = (): User => {
  assert.ok(actingUser);
  return actingUser;
};

const app = express();
app.use(express.json());
app.use(
  OpenApiValidator.middleware({
    apiSpec: resolve(process.cwd(), 'seerr-api.yml'),
    validateRequests: true,
    validateResponses: false,
    validateSecurity: false,
  })
);
app.use((req, _res, next) => {
  req.user = actingUser;
  next();
});
app.use('/api/v1/book', createBookRequestRoutes(clientFactory));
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

const postBookRequest = (body: object) =>
  request(app)
    .post('/api/v1/book/request')
    .set('X-Api-Key', 'test-api-key')
    .send(body);

const putBookRequest = (requestId: number, body: object) =>
  request(app)
    .put(`/api/v1/book/request/${requestId}`)
    .set('X-Api-Key', 'test-api-key')
    .send(body);

const fetchBookQuota = () =>
  request(app).get('/api/v1/book/quota').set('X-Api-Key', 'test-api-key');

mock.method(MediaRequest, 'sendNotification', async () => undefined);

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalDefaultQuota = { ...settings.books.defaultQuota };
const setDefaultQuota = (quota: {
  quotaLimit?: number;
  quotaDays?: number;
}): void => {
  settings.books.defaultQuota.quotaLimit = quota.quotaLimit;
  settings.books.defaultQuota.quotaDays = quota.quotaDays;
};

setupTestDb();

beforeEach(async () => {
  settings.books.enabled = true;
  setDefaultQuota({});
  getBookMock.mock.resetCalls();
  getBookMock.mock.mockImplementation(async (id: number) => makeBook(id));
  actingUser = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
  currentUser().permissionsExt =
    PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK;
  currentUser().bookQuotaLimit = undefined;
  currentUser().bookQuotaDays = undefined;
  await getRepository(User).save(currentUser());
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setDefaultQuota(originalDefaultQuota);
});

describe('POST /api/v1/book/request', () => {
  it('creates an audiobook request with ASIN', async () => {
    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook', asin: 'B0ASINTEST' }],
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.editionRequests[0].asin, 'B0ASINTEST');
    assert.equal(res.body.editionRequests[0].hardcoverEditionId, null);
  });

  it('creates one request with two audiobook editions', async () => {
    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook', hardcoverEditionId: 102 },
      ],
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.type, MediaType.BOOK);
    assert.equal(res.body.status, MediaRequestStatus.PENDING);
    assert.deepEqual(
      res.body.editionRequests.map(
        (edition: { hardcoverEditionId: number }) => edition.hardcoverEditionId
      ),
      [101, 102]
    );
    assert.equal(res.body.media.hardcoverId, 100);
  });

  it('returns the existing request when another edition is added', async () => {
    const first = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 101 }],
    });
    const second = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(second.body.id, first.body.id);
    assert.equal(second.body.editionRequests.length, 2);
    assert.equal(await getRepository(MediaRequest).count(), 1);
  });

  it('returns 403 and names a format without request permission', async () => {
    currentUser().permissionsExt = PermissionExt.REQUEST_AUDIOBOOK;
    await getRepository(User).save(currentUser());

    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'ebook' }],
    });

    assert.equal(res.status, 403);
    assert.match(res.body.message, /ebook/);
    assert.equal(getBookMock.mock.callCount(), 0);
  });

  it('returns the upstream quota error shape', async () => {
    currentUser().bookQuotaLimit = 1;
    await getRepository(User).save(currentUser());
    await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    const res = await postBookRequest({
      hardcoverId: 200,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { message: 'Book Quota exceeded.' });
    assert.equal(await getRepository(MediaRequest).count(), 1);
  });

  it('returns 400 for an edition with the wrong format', async () => {
    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'ebook', hardcoverEditionId: 101 }],
    });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /does not belong/);
    assert.equal(await getRepository(Media).count(), 0);
  });

  it('returns 400 when no preferred edition is available', async () => {
    getBookMock.mock.mockImplementation(async (id: number) => {
      const book = makeBook(id);
      book.preferredEditions.audiobook = null;
      return book;
    });

    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /no audiobook edition available/);
  });

  it('rejects an empty editions array at the OpenAPI boundary', async () => {
    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [],
    });

    assert.equal(res.status, 400);
    assert.equal(getBookMock.mock.callCount(), 0);
  });

  it('returns 404 for a missing book', async () => {
    getBookMock.mock.mockImplementation(async () => null);

    const res = await postBookRequest({
      hardcoverId: 999,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Book not found.' });
  });

  it('returns 503 when scriptorium is unavailable', async () => {
    getBookMock.mock.mockImplementation(async () => {
      throw new ScriptoriumError(503, 'Unavailable');
    });

    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { message: 'Scriptorium is unavailable.' });
  });

  it('requires authentication', async () => {
    actingUser = undefined;

    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 403);
  });

  it('is refused while books are disabled', async () => {
    settings.books.enabled = false;

    const res = await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { message: 'Books are disabled' });
  });

  it('allows a quota manager to request beyond the book quota', async () => {
    currentUser().permissions = Permission.MANAGE_USERS;
    currentUser().bookQuotaLimit = 1;
    await getRepository(User).save(currentUser());
    await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    const res = await postBookRequest({
      hardcoverId: 200,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 201);
    assert.equal(await getRepository(MediaRequest).count(), 2);
  });
});

describe('GET /api/v1/book/quota', () => {
  it('returns the current user quota with defaults and usage', async () => {
    setDefaultQuota({ quotaLimit: 3, quotaDays: 7 });
    currentUser().bookQuotaLimit = 2;
    await getRepository(User).save(currentUser());
    await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    const res = await fetchBookQuota();

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      limit: 2,
      days: 7,
      used: 1,
      remaining: 1,
      restricted: false,
    });
  });

  it('reports exhausted quota as restricted', async () => {
    currentUser().bookQuotaLimit = 1;
    await getRepository(User).save(currentUser());
    await postBookRequest({
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    const res = await fetchBookQuota();

    assert.equal(res.status, 200);
    assert.equal(res.body.remaining, 0);
    assert.equal(res.body.restricted, true);
  });

  it('requires authentication', async () => {
    actingUser = undefined;

    const res = await fetchBookQuota();

    assert.equal(res.status, 403);
  });
});

describe('PUT /api/v1/book/request/:requestId', () => {
  let userSequence = 0;
  const makeUser = (
    permissions = Permission.NONE,
    quota?: number
  ): Promise<User> => {
    userSequence += 1;
    return getRepository(User).save(
      new User({
        email: `book-editor-${userSequence}@seerr.dev`,
        avatar: '',
        permissions,
        permissionsExt:
          PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK,
        bookQuotaLimit: quota,
      })
    );
  };
  const createAs = async (
    user: User,
    editions: object[],
    hardcoverId = 100
  ) => {
    actingUser = user;
    const res = await postBookRequest({ hardcoverId, editions });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body as { id: number; status: number };
  };

  it('replaces the editions of a pending request', async () => {
    const owner = await makeUser();
    const created = await createAs(owner, [
      { format: 'audiobook', hardcoverEditionId: 101 },
    ]);
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [
        { format: 'audiobook', hardcoverEditionId: 102 },
        { format: 'audiobook', asin: 'B0ASINTEST' },
      ],
    });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.id, created.id);
    assert.equal(res.body.status, MediaRequestStatus.PENDING);
    assert.deepEqual(
      res.body.editionRequests.map(
        (edition: { hardcoverEditionId: number | null; asin: string | null }) =>
          edition.hardcoverEditionId ?? edition.asin
      ),
      [102, 'B0ASINTEST']
    );
    assert.equal(await getRepository(MediaRequest).count(), 1);

    const stored = await getRepository(EditionRequest).find({
      where: { request: { id: created.id } },
    });
    assert.equal(stored.length, 2);
  });

  it('lets a manager edit another user request', async () => {
    const owner = await makeUser();
    const manager = await makeUser(Permission.MANAGE_REQUESTS);
    const created = await createAs(owner, [{ format: 'audiobook' }]);

    actingUser = manager;
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.requestedBy.id, owner.id);
  });

  it('rejects an edit from a user who is neither owner nor manager', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const created = await createAs(owner, [{ format: 'audiobook' }]);

    actingUser = other;
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(res.status, 403);
  });

  it('rejects a format the requester may not request', async () => {
    const owner = await makeUser();
    const created = await createAs(owner, [{ format: 'audiobook' }]);

    owner.permissionsExt = PermissionExt.REQUEST_AUDIOBOOK;
    await getRepository(User).save(owner);
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'ebook' }],
    });

    assert.equal(res.status, 403);
    assert.match(res.body.message, /ebook/);
  });

  it('rejects editing a request that is not pending', async () => {
    const owner = await makeUser();
    const created = await createAs(owner, [{ format: 'audiobook' }]);
    await getRepository(MediaRequest).update(created.id, {
      status: MediaRequestStatus.APPROVED,
    });

    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(res.status, 409);
    assert.match(res.body.message, /pending/);
  });

  it('rejects an edition that another request already holds', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const created = await createAs(owner, [
      { format: 'audiobook', hardcoverEditionId: 101 },
    ]);
    await createAs(other, [{ format: 'audiobook', hardcoverEditionId: 102 }]);

    actingUser = owner;
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /already requested or available/);

    const stored = await getRepository(EditionRequest).find({
      where: { request: { id: created.id } },
    });
    assert.deepEqual(
      stored.map((edition) => edition.hardcoverEditionId),
      [101]
    );
  });

  it('rejects an edition that does not belong to the book', async () => {
    const owner = await makeUser();
    const created = await createAs(owner, [{ format: 'audiobook' }]);
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 999 }],
    });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /does not belong/);
  });

  it('does not bypass or consume quota', async () => {
    const owner = await makeUser(Permission.NONE, 1);
    const created = await createAs(owner, [{ format: 'audiobook' }]);
    const res = await putBookRequest(created.id, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
    });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await getRepository(MediaRequest).count(), 1);

    const second = await postBookRequest({
      hardcoverId: 200,
      editions: [{ format: 'audiobook' }],
    });
    assert.equal(second.status, 403);
    assert.deepEqual(second.body, { message: 'Book Quota exceeded.' });
  });

  it('returns 404 for an unknown request', async () => {
    const res = await putBookRequest(98765, {
      hardcoverId: 100,
      editions: [{ format: 'audiobook' }],
    });

    assert.equal(res.status, 404);
  });
});
