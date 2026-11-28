import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { PermissionExt } from '@server/books/lib/permissionsExt';
import dataSource, { getRepository } from '@server/datasource';
import { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import request from 'supertest';
import bookRoutes from './index';

let actingUser: User | undefined;

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = actingUser;
  next();
});
app.use('/api/v1/book', bookRoutes);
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

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalBulkGrantDone = settings.books.bulkGrantDone;
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
const saveMock = mock.method(settings, 'save').mock;
saveMock.mockImplementation(async () => undefined);

const setForceDisabled = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

setupTestDb();

beforeEach(() => {
  settings.books.enabled = false;
  settings.books.bulkGrantDone = false;
  actingUser = undefined;
  saveMock.resetCalls();
  saveMock.mockImplementation(async () => undefined);
  setForceDisabled(undefined);
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  settings.books.bulkGrantDone = originalBulkGrantDone;
  setForceDisabled(originalForceDisabled);
});

async function seedManager() {
  const manager = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
  manager.permissions = Permission.MANAGE_USERS | Permission.REQUEST;
  await getRepository(User).save(manager);
  actingUser = manager;
  return manager;
}

async function seedUser(
  email: string,
  permissions: number,
  permissionsExt = 0
) {
  return getRepository(User).save(
    new User({ email, permissions, permissionsExt, avatar: '' })
  );
}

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

describe('POST /api/v1/book/permissions/bulk-grant', () => {
  it('grants only request bits to users with existing request rights', async () => {
    settings.books.enabled = true;
    const manager = await seedManager();
    const admin = await getRepository(User).findOneOrFail({
      where: { email: 'admin@seerr.dev' },
    });
    admin.permissionsExt = PermissionExt.AUTO_APPROVE_AUDIOBOOK;
    await getRepository(User).save(admin);
    const movieRequester = await seedUser(
      'movie@seerr.dev',
      Permission.REQUEST_MOVIE,
      PermissionExt.AUTO_APPROVE_AUDIOBOOK
    );
    const genericRequester = await seedUser(
      'generic@seerr.dev',
      Permission.REQUEST,
      PermissionExt.REQUEST_AUDIOBOOK
    );
    const tvRequester = await seedUser(
      'tv@seerr.dev',
      Permission.REQUEST_TV,
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
    );
    const nonRequester = await seedUser(
      'nonrequester@seerr.dev',
      Permission.VOTE,
      PermissionExt.AUTO_APPROVE_EBOOK
    );

    const res = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { granted: 4, alreadyDone: false });
    assert.equal(settings.books.bulkGrantDone, true);
    assert.equal(saveMock.callCount(), 1);

    const users = await getRepository(User).find({
      order: { id: 'ASC' },
    });
    const byEmail = new Map(users.map((user) => [user.email, user]));
    assert.equal(
      byEmail.get('admin@seerr.dev')?.permissionsExt,
      PermissionExt.AUTO_APPROVE_AUDIOBOOK |
        PermissionExt.REQUEST_AUDIOBOOK |
        PermissionExt.REQUEST_EBOOK
    );
    assert.equal(
      byEmail.get('demo@seerr.dev')?.permissionsExt,
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
    );
    assert.equal(
      byEmail.get(movieRequester.email)?.permissionsExt,
      PermissionExt.AUTO_APPROVE_AUDIOBOOK |
        PermissionExt.REQUEST_AUDIOBOOK |
        PermissionExt.REQUEST_EBOOK
    );
    assert.equal(
      byEmail.get(genericRequester.email)?.permissionsExt,
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
    );
    assert.equal(
      byEmail.get(tvRequester.email)?.permissionsExt,
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
    );
    assert.equal(
      byEmail.get(nonRequester.email)?.permissionsExt,
      PermissionExt.AUTO_APPROVE_EBOOK
    );
    assert.equal(byEmail.get('admin@seerr.dev')?.permissions, Permission.ADMIN);
    assert.equal(
      byEmail.get(manager.email)?.permissions,
      Permission.MANAGE_USERS | Permission.REQUEST
    );
    assert.equal(
      byEmail.get(movieRequester.email)?.permissions,
      Permission.REQUEST_MOVIE
    );
    assert.equal(
      byEmail.get(genericRequester.email)?.permissions,
      Permission.REQUEST
    );
    assert.equal(
      byEmail.get(tvRequester.email)?.permissions,
      Permission.REQUEST_TV
    );
    assert.equal(byEmail.get(nonRequester.email)?.permissions, Permission.VOTE);
  });

  it('does nothing on a second call', async () => {
    settings.books.enabled = true;
    await seedManager();

    const first = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});
    assert.deepEqual(first.body, { granted: 2, alreadyDone: false });

    const lateRequester = await seedUser(
      'late@seerr.dev',
      Permission.REQUEST_MOVIE
    );
    const second = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { granted: 0, alreadyDone: true });
    assert.equal(saveMock.callCount(), 1);
    const unchanged = await getRepository(User).findOneOrFail({
      where: { id: lateRequester.id },
    });
    assert.equal(unchanged.permissionsExt, 0);
  });

  it('rolls back every grant when the transaction fails', async () => {
    settings.books.enabled = true;
    await seedManager();
    const target = await seedUser('target@seerr.dev', Permission.REQUEST_TV);
    await dataSource.query(`
      CREATE TRIGGER fail_bulk_grant
      BEFORE UPDATE OF "permissionsExt" ON "user"
      WHEN OLD.id = ${target.id}
      BEGIN
        SELECT RAISE(ABORT, 'forced bulk grant failure');
      END
    `);

    const res = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(res.status, 500);
    assert.equal(settings.books.bulkGrantDone, false);
    assert.equal(saveMock.callCount(), 0);
    const users = await getRepository(User).find();
    assert.ok(users.every((user) => user.permissionsExt === 0));
  });

  it('requires MANAGE_USERS', async () => {
    settings.books.enabled = true;

    const unauthenticated = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});
    assert.equal(unauthenticated.status, 403);

    actingUser = await seedUser('regular@seerr.dev', Permission.REQUEST);
    const unauthorized = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(unauthorized.status, 403);
    assert.equal(settings.books.bulkGrantDone, false);
    assert.equal(saveMock.callCount(), 0);
  });

  it('is refused while books are disabled or force-disabled', async () => {
    await seedManager();

    const disabled = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});
    assert.equal(disabled.status, 404);

    settings.books.enabled = true;
    setForceDisabled('true');
    const forceDisabled = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(forceDisabled.status, 404);
    assert.equal(settings.books.bulkGrantDone, false);
    assert.equal(saveMock.callCount(), 0);
  });

  it('keeps grants retry-safe when saving the completion marker fails', async () => {
    settings.books.enabled = true;
    await seedManager();
    saveMock.mockImplementation(async () => {
      throw new Error('save failed');
    });

    const failed = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(failed.status, 500);
    assert.equal(settings.books.bulkGrantDone, false);
    const users = await getRepository(User).find();
    assert.ok(
      users
        .filter((user) => user.permissions & Permission.REQUEST)
        .every(
          (user) =>
            (user.permissionsExt &
              (PermissionExt.REQUEST_AUDIOBOOK |
                PermissionExt.REQUEST_EBOOK)) ===
            (PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK)
        )
    );

    saveMock.mockImplementation(async () => undefined);
    const retried = await request(app)
      .post('/api/v1/book/permissions/bulk-grant')
      .send({});

    assert.equal(retried.status, 200);
    assert.deepEqual(retried.body, { granted: 0, alreadyDone: false });
    assert.equal(settings.books.bulkGrantDone, true);
    assert.equal(saveMock.callCount(), 2);
  });
});
