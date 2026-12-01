import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import ScriptoriumAPI, { ScriptoriumError } from './scriptorium';

const API_KEY = 'scriptorium-secret-test-key';
const BOOK = {
  id: 123,
  title: 'Test Book',
  subtitle: null,
  authors: [{ id: 1, name: 'Test Author' }],
  releaseYear: 2026,
  coverUrl: null,
  rating: 4.5,
  usersCount: 10,
  hasAudiobook: true,
  hasEbook: false,
  series: [],
};

let server: http.Server;
let baseUrl: string;
let responder: (req: http.IncomingMessage, res: http.ServerResponse) => void;
const requests: {
  url: string;
  apiKey: string | string[] | undefined;
}[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    requests.push({ url: req.url ?? '', apiKey: req.headers['x-api-key'] });
    responder(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
});

const jsonResponse = (
  res: http.ServerResponse,
  status: number,
  data: unknown,
  headers: Record<string, string> = {}
) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
};

const buildClient = () => new ScriptoriumAPI({ url: baseUrl, apiKey: API_KEY });

describe('ScriptoriumAPI', () => {
  it('sends the API key in the X-Api-Key header', async () => {
    responder = (_req, res) => jsonResponse(res, 200, { client: 'seerr' });

    const result = await buildClient().whoami();

    assert.deepEqual(result, { client: 'seerr' });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/v1/whoami');
    assert.equal(requests[0].apiKey, API_KEY);
  });

  it('retries a 503 once and then returns the response', async () => {
    let attempts = 0;
    responder = (_req, res) => {
      attempts += 1;
      if (attempts === 1) {
        jsonResponse(res, 503, { error: 'upstream_unavailable' });
      } else {
        jsonResponse(res, 200, BOOK);
      }
    };

    const result = await buildClient().getBook(BOOK.id);

    assert.equal(attempts, 2);
    assert.deepEqual(result, BOOK);
    assert.ok(requests.every((request) => request.apiKey === API_KEY));
  });

  it('throws a typed error after one failed 503 retry', async () => {
    let attempts = 0;
    responder = (_req, res) => {
      attempts += 1;
      jsonResponse(res, 503, { error: 'upstream_unavailable' });
    };

    await assert.rejects(buildClient().getBook(BOOK.id), (error: unknown) => {
      assert.ok(error instanceof ScriptoriumError);
      assert.equal(error.status, 503);
      assert.equal(error.message, 'Unable to communicate with scriptorium.');
      assert.equal(JSON.stringify(error).includes(API_KEY), false);
      assert.equal(String(error).includes(API_KEY), false);
      return true;
    });
    assert.equal(attempts, 2);
  });

  it('retries a 408 once', async () => {
    let attempts = 0;
    responder = (_req, res) => {
      attempts += 1;
      jsonResponse(res, attempts === 1 ? 408 : 200, BOOK);
    };

    assert.deepEqual(await buildClient().getBook(BOOK.id), BOOK);
    assert.equal(attempts, 2);
  });

  it('returns null from getters on 404 without retrying', async () => {
    let attempts = 0;
    responder = (_req, res) => {
      attempts += 1;
      jsonResponse(res, 404, { error: 'not_found' });
    };

    assert.equal(await buildClient().getBook(999), null);
    assert.equal(await buildClient().getEdition(999), null);
    assert.equal(await buildClient().getAuthor(999), null);
    assert.equal(await buildClient().getSeries(999), null);
    assert.equal(await buildClient().getList('missing'), null);
    assert.equal(attempts, 5);
  });

  it('returns a not-found lookup as an object with found false', async () => {
    const body = {
      scheme: 'asin',
      value: 'missing',
      found: false,
      edition: null,
      book: null,
      source: null,
    };
    responder = (_req, res) => jsonResponse(res, 200, body);

    assert.deepEqual(
      await buildClient().lookup({ scheme: 'asin', value: 'missing' }),
      body
    );
    assert.equal(requests.at(-1)?.url, '/v1/lookup?asin=missing');
  });

  it('does not retry non-retryable errors', async () => {
    let attempts = 0;
    responder = (_req, res) => {
      attempts += 1;
      jsonResponse(res, 401, {
        error: `unauthorized: ${API_KEY}`,
        message: API_KEY,
      });
    };

    await assert.rejects(buildClient().whoami(), (error: unknown) => {
      assert.ok(error instanceof ScriptoriumError);
      assert.equal(error.status, 401);
      assert.equal(error.message, 'Unable to communicate with scriptorium.');
      assert.equal(JSON.stringify(error).includes(API_KEY), false);
      return true;
    });
    assert.equal(attempts, 1);
  });
});
