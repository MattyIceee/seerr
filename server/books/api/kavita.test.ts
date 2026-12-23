import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';

import KavitaAPI, { KavitaError, clearKavitaTokenCache } from './kavita';

const API_KEY = 'kavita-secret-test-key';

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

let server: http.Server;
let baseUrl: string;
let responder: (
  req: RecordedRequest,
  res: http.ServerResponse
) => void = () => undefined;
const requests: RecordedRequest[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      const recorded: RecordedRequest = {
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body,
      };
      requests.push(recorded);
      responder(recorded, res);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  requests.length = 0;
  clearKavitaTokenCache();
});

const jsonResponse = (
  res: http.ServerResponse,
  status: number,
  data: unknown
) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
};

const buildClient = () => new KavitaAPI({ url: baseUrl, apiKey: API_KEY });

/** Authenticates successfully; `libraries` answers the library call. */
const respondWithToken =
  (token: string, handler?: (req: RecordedRequest, res: http.ServerResponse) => void) =>
  (req: RecordedRequest, res: http.ServerResponse) => {
    if (req.url.startsWith('/api/Plugin/authenticate')) {
      return jsonResponse(res, 200, { username: 'seerr', token });
    }
    if (handler) {
      return handler(req, res);
    }
    return jsonResponse(res, 200, []);
  };

describe('KavitaAPI authentication', () => {
  it('authenticates with the API key as header and query, then sends the JWT', async () => {
    responder = respondWithToken('jwt-1', (_req, res) =>
      jsonResponse(res, 200, [{ id: 1, name: 'Books', type: 2 }])
    );

    const libraries = await buildClient().getLibraries();

    assert.deepEqual(libraries, [{ id: 1, name: 'Books', type: 2 }]);
    assert.equal(requests.length, 2);

    const [auth, library] = requests;
    assert.equal(auth.method, 'POST');
    assert.ok(auth.url.startsWith('/api/Plugin/authenticate?'));
    assert.ok(auth.url.includes(`apiKey=${API_KEY}`));
    assert.ok(auth.url.includes('pluginName=Seerr'));
    assert.equal(auth.headers['x-api-key'], API_KEY);

    assert.equal(library.url, '/api/Library/libraries');
    assert.equal(library.headers.authorization, 'Bearer jwt-1');
  });

  it('reuses the cached JWT across calls', async () => {
    responder = respondWithToken('jwt-cached', (_req, res) =>
      jsonResponse(res, 200, [])
    );
    const client = buildClient();

    await client.getLibraries();
    await client.getLibraries();

    const authCalls = requests.filter((r) =>
      r.url.startsWith('/api/Plugin/authenticate')
    );
    assert.equal(authCalls.length, 1);
    assert.equal(requests.length, 3);
  });

  it('refreshes the JWT once on 401 and retries the request', async () => {
    let tokenIssued = 0;
    responder = (req, res) => {
      if (req.url.startsWith('/api/Plugin/authenticate')) {
        tokenIssued += 1;
        return jsonResponse(res, 200, { token: `jwt-${tokenIssued}` });
      }
      if (req.headers.authorization === 'Bearer jwt-1') {
        // The first token has expired server-side.
        return jsonResponse(res, 401, {});
      }
      return jsonResponse(res, 200, [{ id: 9, name: 'Refreshed', type: 2 }]);
    };

    const libraries = await buildClient().getLibraries();

    assert.deepEqual(libraries, [{ id: 9, name: 'Refreshed', type: 2 }]);
    assert.equal(tokenIssued, 2);
    const libraryCalls = requests.filter(
      (r) => r.url === '/api/Library/libraries'
    );
    assert.equal(libraryCalls.length, 2);
    assert.equal(libraryCalls[1].headers.authorization, 'Bearer jwt-2');
  });

  it('reports a rejected key when authentication itself returns 401', async () => {
    responder = (_req, res) => jsonResponse(res, 401, {});

    await assert.rejects(
      buildClient().getLibraries(),
      (error: unknown) =>
        error instanceof KavitaError &&
        error.status === 401 &&
        error.message === 'Kavita rejected the API key.'
    );
  });

  it('gives up after a second 401 and does not loop', async () => {
    responder = (req, res) => {
      if (req.url.startsWith('/api/Plugin/authenticate')) {
        return jsonResponse(res, 200, { token: 'jwt-always-rejected' });
      }
      return jsonResponse(res, 401, {});
    };

    await assert.rejects(
      buildClient().getLibraries(),
      (error: unknown) => error instanceof KavitaError && error.status === 401
    );
    const libraryCalls = requests.filter(
      (r) => r.url === '/api/Library/libraries'
    );
    assert.equal(libraryCalls.length, 2);
  });

  it('maps connection failures to a generic error', async () => {
    const unreachable = new KavitaAPI({
      url: 'http://127.0.0.1:1',
      apiKey: API_KEY,
      timeout: 500,
    });

    await assert.rejects(
      unreachable.getLibraries(),
      (error: unknown) =>
        error instanceof KavitaError &&
        error.status === 0 &&
        error.message === 'Unable to communicate with Kavita.'
    );
  });

  it('includes the HTTP status when Kavita answers with an error', async () => {
    responder = respondWithToken('jwt-bad-request', (_req, res) =>
      jsonResponse(res, 400, {})
    );

    await assert.rejects(
      buildClient().getLibraries(),
      (error: unknown) =>
        error instanceof KavitaError &&
        error.status === 400 &&
        error.message === 'Kavita returned an error (HTTP 400).'
    );
  });

  it('fails when authentication returns no token', async () => {
    responder = (_req, res) => jsonResponse(res, 200, {});

    await assert.rejects(
      buildClient().getLibraries(),
      (error: unknown) =>
        error instanceof KavitaError &&
        error.message === 'Kavita did not return an access token.'
    );
  });
});

describe('KavitaAPI requests', () => {
  it('returns the auth key expiry', async () => {
    // Kavita answers 400 here unless the request carries the key itself.
    responder = respondWithToken('jwt-expiry', (req, res) =>
      req.headers['x-api-key'] === API_KEY
        ? jsonResponse(res, 200, { expiresAt: '2026-12-31T00:00:00Z' })
        : jsonResponse(res, 400, {})
    );

    const expiry = await buildClient().getAuthKeyExpiry();

    assert.deepEqual(expiry, { expiresAt: '2026-12-31T00:00:00Z' });
    const call = requests.find((r) =>
      r.url.startsWith('/api/plugin/authkey-expires')
    );
    assert.equal(call?.method, 'GET');
  });

  it('filters library series by library id with paging parameters', async () => {
    responder = respondWithToken('jwt-series', (_req, res) =>
      jsonResponse(res, 200, [{ id: 5, name: 'Dune', libraryId: 3 }])
    );

    const series = await buildClient().getLibrarySeries(3, 2, 50);

    assert.deepEqual(series, [{ id: 5, name: 'Dune', libraryId: 3 }]);
    const call = requests.find((r) => r.url.startsWith('/api/Series/all-v2'));
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.ok(call.url.includes('PageNumber=2'));
    assert.ok(call.url.includes('PageSize=50'));
    const body = JSON.parse(call.body);
    assert.deepEqual(body.statements, [
      { comparison: 0, field: 19, value: '3' },
    ]);
    assert.equal(body.combination, 1);
  });

  it('uses the recently-added endpoint for incremental scans', async () => {
    responder = respondWithToken('jwt-recent', (_req, res) =>
      jsonResponse(res, 200, [])
    );

    await buildClient().getRecentlyAddedSeries(4);

    const call = requests.find((r) =>
      r.url.startsWith('/api/Series/recently-added-v2')
    );
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.equal(JSON.parse(call.body).statements[0].value, '4');
  });

  it('fetches volumes with their chapters for a series', async () => {
    responder = respondWithToken('jwt-volumes', (_req, res) =>
      jsonResponse(res, 200, [
        {
          id: 1,
          seriesId: 5,
          chapters: [{ id: 11, isbn: '9780000000002' }],
        },
      ])
    );

    const volumes = await buildClient().getVolumes(5);

    assert.equal(volumes[0].chapters[0].isbn, '9780000000002');
    const call = requests.find((r) =>
      r.url.startsWith('/api/Series/volumes')
    );
    assert.equal(call?.url, '/api/Series/volumes?seriesId=5');
  });

  it('fetches a series by id and returns null on 404', async () => {
    responder = respondWithToken('jwt-series', (req, res) => {
      if (req.url === '/api/Series/5') {
        return jsonResponse(res, 200, { id: 5, name: 'Book', libraryId: 2 });
      }
      return jsonResponse(res, 404, { message: 'Not found' });
    });

    const client = buildClient();
    assert.deepEqual(await client.getSeries(5), {
      id: 5,
      name: 'Book',
      libraryId: 2,
    });
    assert.equal(await client.getSeries(404), null);
  });
});
