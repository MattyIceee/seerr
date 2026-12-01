import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, it } from 'node:test';

// Must load before any router is built, so mount paths are recorded.
import {
  collectRoutes,
  concretePath,
  type RegisteredRoute,
} from '@server/books/contracts/routeRecorder';
import type { Express } from 'express';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import request from 'supertest';

const API_SPEC_PATH = path.join(__dirname, '../../../seerr-api.yml');
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Method = (typeof METHODS)[number];

/**
 * Builds an app with the validator configured exactly as `server/index.ts`
 * configures it, in front of a handler that answers any request it lets
 * through. Requests the validator rejects never reach the handler.
 */
const createApp = (): Express => {
  const app = express();

  app.use(
    OpenApiValidator.middleware({
      apiSpec: API_SPEC_PATH,
      validateRequests: true,
    })
  );
  app.use('/api/v1', (_req, res) => {
    res.status(200).json({ reached: true });
  });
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
};

/** The error the validator gives a route that is missing from the spec. */
const undocumentedError = async (
  app: Express,
  route: RegisteredRoute
): Promise<string | undefined> => {
  const method = route.method as Method;
  const url = `/api/v1${concretePath(route.pattern)}`;
  const response = await request(app)[method](url).send();
  const message = String(response.body?.message ?? '');

  if (
    (response.status === 404 && message === 'not found') ||
    response.status === 405 ||
    /method not allowed/i.test(message)
  ) {
    return `${method.toUpperCase()} ${url} -> ${response.status} ${message}`;
  }

  return undefined;
};

/**
 * Routes upstream Seerr serves without documenting them. They are not the
 * fork's, so they are listed rather than fixed here. The test fails when one
 * becomes documented, so the list can only shrink.
 */
const UPSTREAM_UNDOCUMENTED = [
  'POST /api/v1/blacklist/collection/1',
  'DELETE /api/v1/blacklist/collection/1',
  'GET /api/v1/',
];

describe('route coverage in seerr-api.yml', () => {
  let app: Express;
  const unsupported: string[] = [];
  let routes: RegisteredRoute[] = [];

  before(async () => {
    app = createApp();

    // Loaded here so the recorder is in place first.
    const { default: apiRoutes } = await import('@server/routes');

    routes = collectRoutes(apiRoutes, '', unsupported).filter((route) =>
      METHODS.includes(route.method as Method)
    );
  });

  it('enumerates the fork routers from the real router stacks', () => {
    const patterns = new Set(routes.map((route) => route.pattern));

    assert.deepStrictEqual(unsupported, []);
    assert.ok(patterns.has('/book/status'), 'book routes are registered');
    assert.ok(
      patterns.has('/book/lists') ||
        [...patterns].some((pattern) => pattern.startsWith('/book/lists')),
      'book list routes are registered'
    );
    assert.ok(
      [...patterns].some((pattern) =>
        pattern.startsWith('/settings/books/nabus')
      ),
      'nabus settings routes are registered'
    );
    assert.ok(routes.length > 100, `only ${routes.length} routes found`);
  });

  it('documents every registered route', async () => {
    const problems: string[] = [];

    for (const route of routes) {
      const problem = await undocumentedError(app, route);

      if (problem) {
        problems.push(problem);
      }
    }

    const known = problems.filter((problem) =>
      UPSTREAM_UNDOCUMENTED.some((route) => problem.startsWith(route + ' '))
    );
    const unknown = problems.filter((problem) => !known.includes(problem));

    assert.deepStrictEqual(
      unknown,
      [],
      'add these routes to seerr-api.yml: the validator answers undocumented routes with 404'
    );
    assert.equal(
      known.length,
      UPSTREAM_UNDOCUMENTED.length,
      'an upstream route is now documented: remove it from UPSTREAM_UNDOCUMENTED'
    );
  });

  it('detects a route that is missing from the spec', async () => {
    assert.ok(
      await undocumentedError(app, {
        method: 'get',
        pattern: '/book/not/in/the/spec/at/all',
      })
    );
    assert.ok(
      await undocumentedError(app, {
        method: 'delete',
        pattern: '/book/status',
      }),
      'a documented path with an undocumented method is also caught'
    );
    assert.equal(
      await undocumentedError(app, { method: 'get', pattern: '/book/status' }),
      undefined
    );
  });
});
