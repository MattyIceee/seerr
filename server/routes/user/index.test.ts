import assert from 'node:assert/strict';
import { before, describe, it, mock } from 'node:test';

import JellyfinAPI from '@server/api/jellyfin';
import PlexTvAPI from '@server/api/plextv';
import { PermissionExt } from '@server/books/lib/permissionsExt';
import { MediaStatus, MediaType } from '@server/constants/media';
import { MediaServerType } from '@server/constants/server';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import { Watchlist } from '@server/entity/Watchlist';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { checkUser, isAuthenticated } from '@server/middleware/auth';
import authRoutes from '@server/routes/auth';
import { setupTestDb } from '@server/test/db';
import {
  assertNoCredentials,
  seedUserSettings,
} from '@server/test/userSettings';
import { permissionsOf, seedManagerAndAdmin } from '@server/test/users';
import type { Express } from 'express';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import userRoutes from '.';

const plexUsersMock = mock.method(
  PlexTvAPI.prototype,
  'getUsers',
  async () => ({ MediaContainer: { User: [] } })
);
const plexAccessMock = mock.method(
  PlexTvAPI.prototype,
  'checkUserAccess',
  async () => true
);
const jellyfinUsersMock = mock.method(
  JellyfinAPI.prototype,
  'getUsers',
  async () => ({ users: [] })
);

let app: Express;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-secret',
      resave: false,
      saveUninitialized: false,
    })
  );
  app.use(checkUser);
  app.use('/auth', authRoutes);
  app.use('/user', isAuthenticated(), userRoutes);
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => {
      res
        .status(err.status ?? 500)
        .json({ status: err.status ?? 500, message: err.message });
    }
  );
  return app;
}

before(async () => {
  app = createApp();
});

setupTestDb();

async function loginAs(email: string, password: string) {
  const settings = getSettings();
  const priorLocalLogin = settings.main.localLogin;
  settings.main.localLogin = true;

  try {
    const agent = request.agent(app);
    const res = await agent.post('/auth/local').send({ email, password });
    assert.strictEqual(res.status, 200);
    return agent;
  } finally {
    settings.main.localLogin = priorLocalLogin;
  }
}

async function permissionsExtOf(id: number) {
  const user = await getRepository(User).findOneOrFail({ where: { id } });
  return user.permissionsExt;
}

describe('GET /user/:id/watchlist', () => {
  it('omits notification settings from every requestedBy in the page', async () => {
    const owner = await seedUserSettings('demo@seerr.dev');

    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.MOVIE,
        tmdbId: 12345,
        status: MediaStatus.UNKNOWN,
        status4k: MediaStatus.UNKNOWN,
      })
    );

    await getRepository(Watchlist).save(
      new Watchlist({
        mediaType: MediaType.MOVIE,
        tmdbId: 12345,
        title: 'Watchlisted Movie',
        ratingKey: 'rk-12345',
        requestedBy: owner,
        media,
      })
    );

    const admin = await loginAs('admin@seerr.dev', 'test1234');
    const res = await admin.get(`/user/${owner.id}/watchlist`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.results.length, 1);
    assert.ok(!('settings' in res.body.results[0].requestedBy));
    assertNoCredentials(res.body);
  });
});

describe('GET /user/:id', () => {
  it('returns the extended permission mask', async () => {
    const owner = await getRepository(User).findOneOrFail({
      where: { email: 'demo@seerr.dev' },
    });
    owner.permissionsExt = PermissionExt.REQUEST_AUDIOBOOK;
    await getRepository(User).save(owner);

    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent.get(`/user/${owner.id}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(
      res.body.permissionsExt,
      PermissionExt.REQUEST_AUDIOBOOK
    );
  });

  it('still returns full settings to the user themselves', async () => {
    const owner = await seedUserSettings('demo@seerr.dev');

    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent.get(`/user/${owner.id}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.settings.pgpKey, 'test-pgp-key');
    assert.strictEqual(
      res.body.settings.pushoverUserKey,
      'test-pushover-user-key'
    );
  });

  it('still returns full settings to a manage-users admin', async () => {
    const owner = await seedUserSettings('demo@seerr.dev');

    const admin = await loginAs('admin@seerr.dev', 'test1234');
    const res = await admin.get(`/user/${owner.id}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.settings.pgpKey, 'test-pgp-key');
  });

  it('strips settings for an unrelated user', async () => {
    const admin = await getRepository(User).findOneOrFail({
      where: { email: 'admin@seerr.dev' },
    });
    await seedUserSettings('admin@seerr.dev');

    const agent = await loginAs('demo@seerr.dev', 'test1234');
    const res = await agent.get(`/user/${admin.id}`);

    assert.strictEqual(res.status, 200);
    assert.ok(!('settings' in res.body));
    assertNoCredentials(res.body);
  });
});

describe('PUT /user/:id', () => {
  it('stops a manager from removing admin from another admin', async () => {
    const { otherAdmin } = await seedManagerAndAdmin();
    const manager = await loginAs('demo@seerr.dev', 'test1234');

    const res = await manager
      .put(`/user/${otherAdmin.id}`)
      .send({ username: 'admin2', permissions: Permission.REQUEST });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(await permissionsOf(otherAdmin.id), Permission.ADMIN);
  });

  it('stops a manager from changing their own permissions', async () => {
    const { manager } = await seedManagerAndAdmin();
    const agent = await loginAs('demo@seerr.dev', 'test1234');

    const res = await agent.put(`/user/${manager.id}`).send({
      username: 'demo',
      permissions: Permission.MANAGE_USERS | Permission.MANAGE_SETTINGS,
    });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(
      await permissionsOf(manager.id),
      Permission.MANAGE_USERS
    );
  });

  it('lets a manager rename themselves', async () => {
    const { manager } = await seedManagerAndAdmin();
    const agent = await loginAs('demo@seerr.dev', 'test1234');

    const res = await agent
      .put(`/user/${manager.id}`)
      .send({ username: 'renamed', permissions: Permission.MANAGE_USERS });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.username, 'renamed');
  });

  it('stops a manager from changing their own extended permissions', async () => {
    const { manager } = await seedManagerAndAdmin();
    const agent = await loginAs('demo@seerr.dev', 'test1234');

    const res = await agent.put(`/user/${manager.id}`).send({
      username: 'demo',
      permissions: Permission.MANAGE_USERS,
      permissionsExt: PermissionExt.REQUEST_EBOOK,
    });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(await permissionsExtOf(manager.id), 0);
  });

  it('lets a manager update another user extended permissions', async () => {
    await seedManagerAndAdmin();
    const regular = await getRepository(User).save(
      new User({
        email: 'regular@seerr.dev',
        permissions: Permission.REQUEST,
        permissionsExt: PermissionExt.REQUEST_AUDIOBOOK,
        avatar: '',
      })
    );
    const agent = await loginAs('demo@seerr.dev', 'test1234');

    const res = await agent.put(`/user/${regular.id}`).send({
      username: 'regular',
      permissions: Permission.REQUEST,
      permissionsExt:
        PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.AUTO_APPROVE_EBOOK,
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(
      res.body.permissionsExt,
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.AUTO_APPROVE_EBOOK
    );
    assert.strictEqual(
      await permissionsExtOf(regular.id),
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.AUTO_APPROVE_EBOOK
    );
  });

  it('lets the owner remove admin from another admin', async () => {
    const { otherAdmin } = await seedManagerAndAdmin();
    const owner = await loginAs('admin@seerr.dev', 'test1234');

    const res = await owner
      .put(`/user/${otherAdmin.id}`)
      .send({ username: 'admin2', permissions: Permission.REQUEST });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(await permissionsOf(otherAdmin.id), Permission.REQUEST);
  });
});

describe('PUT /user', () => {
  it("skips admins and the caller in a manager's bulk edit", async () => {
    const { manager, otherAdmin } = await seedManagerAndAdmin();
    const regular = await getRepository(User).save(
      new User({
        email: 'regular@seerr.dev',
        permissions: Permission.REQUEST,
        permissionsExt: PermissionExt.REQUEST_AUDIOBOOK,
        avatar: '',
      })
    );
    const agent = await loginAs('demo@seerr.dev', 'test1234');

    const res = await agent.put('/user').send({
      ids: [otherAdmin.id, manager.id, regular.id].map(String),
      permissions: Permission.VOTE,
      permissionsExt: PermissionExt.AUTO_APPROVE_EBOOK,
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(await permissionsOf(otherAdmin.id), Permission.ADMIN);
    assert.strictEqual(
      await permissionsOf(manager.id),
      Permission.MANAGE_USERS
    );
    assert.strictEqual(await permissionsOf(regular.id), Permission.VOTE);
    assert.strictEqual(
      await permissionsExtOf(regular.id),
      PermissionExt.AUTO_APPROVE_EBOOK
    );
    assert.strictEqual(await permissionsExtOf(otherAdmin.id), 0);
    assert.strictEqual(await permissionsExtOf(manager.id), 0);
  });

  it('preserves extended permissions when the bulk edit omits them', async () => {
    const regular = await getRepository(User).save(
      new User({
        email: 'regular@seerr.dev',
        permissions: Permission.REQUEST,
        permissionsExt: PermissionExt.REQUEST_EBOOK,
        avatar: '',
      })
    );
    const owner = await loginAs('admin@seerr.dev', 'test1234');

    const res = await owner.put('/user').send({
      ids: [String(regular.id)],
      permissions: Permission.VOTE,
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(
      await permissionsExtOf(regular.id),
      PermissionExt.REQUEST_EBOOK
    );
  });

  it('lets the owner bulk edit admins', async () => {
    const { otherAdmin } = await seedManagerAndAdmin();
    const owner = await loginAs('admin@seerr.dev', 'test1234');

    const res = await owner
      .put('/user')
      .send({ ids: [String(otherAdmin.id)], permissions: Permission.REQUEST });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(await permissionsOf(otherAdmin.id), Permission.REQUEST);
  });
});

describe('user creation defaults', () => {
  it('applies defaultPermissionsExt to local users', async () => {
    const settings = getSettings();
    const originalDefaults = settings.books.defaultPermissionsExt;
    settings.books.defaultPermissionsExt =
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK;

    try {
      const owner = await loginAs('admin@seerr.dev', 'test1234');
      const res = await owner.post('/user').send({
        email: 'local@seerr.dev',
        username: 'local',
        password: 'test1234',
      });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(
        res.body.permissionsExt,
        PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
      );
      const user = await getRepository(User).findOneOrFail({
        where: { email: 'local@seerr.dev' },
      });
      assert.strictEqual(
        user.permissionsExt,
        PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
      );
    } finally {
      settings.books.defaultPermissionsExt = originalDefaults;
    }
  });

  it('applies defaultPermissionsExt to Plex imports', async () => {
    const settings = getSettings();
    const originalDefaults = settings.books.defaultPermissionsExt;
    settings.books.defaultPermissionsExt = PermissionExt.REQUEST_EBOOK;
    plexUsersMock.mock.mockImplementation(async () => ({
      MediaContainer: {
        User: [
          {
            $: {
              id: '98765',
              title: 'Plex Import',
              username: 'pleximport',
              email: 'pleximport@seerr.dev',
              thumb: '',
            },
            Server: [],
          },
        ],
      },
    }));

    try {
      plexAccessMock.mock.resetCalls();
      const owner = await loginAs('admin@seerr.dev', 'test1234');
      const res = await owner
        .post('/user/import-from-plex')
        .send({ plexIds: ['98765'] });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(
        res.body.createdUsers[0].permissionsExt,
        PermissionExt.REQUEST_EBOOK
      );
      assert.strictEqual(plexAccessMock.mock.callCount(), 1);
    } finally {
      settings.books.defaultPermissionsExt = originalDefaults;
      plexUsersMock.mock.mockImplementation(async () => ({
        MediaContainer: { User: [] },
      }));
    }
  });

  it('applies defaultPermissionsExt to Jellyfin imports', async () => {
    const settings = getSettings();
    const originalDefaults = settings.books.defaultPermissionsExt;
    const originalMediaServerType = settings.main.mediaServerType;
    settings.books.defaultPermissionsExt = PermissionExt.AUTO_APPROVE_EBOOK;
    settings.main.mediaServerType = MediaServerType.JELLYFIN;
    jellyfinUsersMock.mock.mockImplementation(async () => ({
      users: [
        {
          Id: '0123456789abcdef0123456789abcdef',
          Name: 'jellyfinimport',
          ServerId: 'server-1',
          ServerName: 'Jellyfin',
          Configuration: { GroupedFolders: [] },
          Policy: { IsAdministrator: false },
        },
      ],
    }));

    try {
      const owner = await loginAs('admin@seerr.dev', 'test1234');
      const res = await owner
        .post('/user/import-from-jellyfin')
        .send({ jellyfinUserIds: ['0123456789abcdef0123456789abcdef'] });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(
        res.body[0].permissionsExt,
        PermissionExt.AUTO_APPROVE_EBOOK
      );
    } finally {
      settings.books.defaultPermissionsExt = originalDefaults;
      settings.main.mediaServerType = originalMediaServerType;
      jellyfinUsersMock.mock.mockImplementation(async () => ({ users: [] }));
    }
  });
});

describe('DELETE /user/:id', () => {
  it('stops a manager from demoting an admin to delete them', async () => {
    const { otherAdmin } = await seedManagerAndAdmin();
    const manager = await loginAs('demo@seerr.dev', 'test1234');

    const demote = await manager
      .post(`/user/${otherAdmin.id}/settings/permissions`)
      .send({ permissions: Permission.REQUEST });
    const remove = await manager.delete(`/user/${otherAdmin.id}`);

    assert.strictEqual(demote.status, 403);
    assert.strictEqual(remove.status, 405);
    assert.ok(
      await getRepository(User).exists({ where: { id: otherAdmin.id } })
    );
  });

  it('lets the owner demote an admin and delete them', async () => {
    const { otherAdmin } = await seedManagerAndAdmin();
    const owner = await loginAs('admin@seerr.dev', 'test1234');

    const demote = await owner
      .post(`/user/${otherAdmin.id}/settings/permissions`)
      .send({ permissions: Permission.REQUEST });
    const remove = await owner.delete(`/user/${otherAdmin.id}`);

    assert.strictEqual(demote.status, 200);
    assert.strictEqual(remove.status, 200);
    assert.ok(
      !(await getRepository(User).exists({ where: { id: otherAdmin.id } }))
    );
  });
});
