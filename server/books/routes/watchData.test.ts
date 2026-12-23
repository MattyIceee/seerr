import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import TautulliAPI from '@server/api/tautulli';
import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import request from 'supertest';
import bookWatchDataRoutes from './watchData';

const settings = getSettings();
const originalTautulli = structuredClone(settings.tautulli);
let user: User | undefined;

const stats = mock.method(
  TautulliAPI.prototype,
  'getMediaWatchStats',
  async () =>
    [7, 30, 0].map((query_days, index) => ({
      query_days,
      total_plays: index + 1,
      total_time: 0,
    }))
);
mock.method(TautulliAPI.prototype, 'getMediaWatchUsers', async () => [
  { user_id: 777 },
]);

setupTestDb();

const get = (id: number) => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use('/book', bookWatchDataRoutes);
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => {
      res.status(err.status ?? 500).json({ message: err.message });
    }
  );
  return request(app).get(`/book/${id}/watch_data`);
};

const seed = async (ratingKeys: string[]) => {
  const media = await getRepository(Media).save(
    new Media({ mediaType: MediaType.BOOK, hardcoverId: 500 })
  );
  await getRepository(Edition).save([
    ...ratingKeys.map(
      (ratingKey, index) =>
        new Edition({
          media: Promise.resolve(media),
          format: 'audiobook',
          hardcoverEditionId: index + 1,
          ratingKey,
        })
    ),
    new Edition({
      media: Promise.resolve(media),
      format: 'ebook',
      hardcoverEditionId: 99,
    }),
  ]);
};

beforeEach(async () => {
  Object.assign(settings.tautulli, {
    hostname: 'tautulli.example.invalid',
    port: 8181,
    apiKey: 'tautulli-test-key',
  });
  user = await getRepository(User).findOneOrFail({ where: { id: 1 } });
  stats.mock.resetCalls();
});

afterEach(() => {
  settings.tautulli = structuredClone(originalTautulli);
});

describe('GET /book/:hardcoverId/watch_data', () => {
  it('sums plays over the audiobook editions without exposing user data', async () => {
    await getRepository(User).update(1, { plexId: 777 });
    await seed(['album-1', 'album-2']);

    const { status, body } = await get(500);

    assert.equal(status, 200);
    assert.equal(body.data.playCount7Days, 2);
    assert.equal(body.data.playCount30Days, 4);
    assert.equal(body.data.playCount, 6);
    assert.equal(body.data.users.length, 1);
    assert.equal('email' in body.data.users[0], false);
  });

  it('is empty for a book Plex does not have', async () => {
    await seed([]);

    const { status, body } = await get(500);

    assert.equal(status, 200);
    assert.deepEqual(body, {});
    assert.equal(stats.mock.callCount(), 0);
  });

  it('answers 404 for unknown books and without Tautulli', async () => {
    assert.equal((await get(12345)).status, 404);
    settings.tautulli.apiKey = undefined;
    assert.equal((await get(500)).status, 404);
  });

  it('is for admins only', async () => {
    user = undefined;
    assert.equal((await get(500)).status, 403);
  });
});
