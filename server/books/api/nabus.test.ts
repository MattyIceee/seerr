import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';

import NabusAPI, { type NabusRequestOptions } from './nabus';

const API_KEY = 'nabus-secret-test-key';
const requestOptions: NabusRequestOptions = {
  hardcoverBookId: 123,
  hardcoverEditionId: 456,
  format: 'audiobook',
  rootFolder: '/audiobooks',
  profileId: 2,
  seerrRequestId: 789,
};

let server: http.Server;
let baseUrl: string;
let responder: (req: http.IncomingMessage, res: http.ServerResponse) => void;
const requests: {
  method?: string;
  url: string;
  apiKey: string | string[] | undefined;
  body?: unknown;
}[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({
        method: req.method,
        url: req.url ?? '',
        apiKey: req.headers['x-api-key'],
        body: body ? JSON.parse(body) : undefined,
      });
      responder(req, res);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  requests.length = 0;
});

const jsonResponse = (
  res: http.ServerResponse,
  status: number,
  data: unknown
) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
};

const buildClient = () => new NabusAPI({ url: baseUrl, apiKey: API_KEY });

describe('NabusAPI', () => {
  it('builds URLs with the API base path and optional URL base', () => {
    assert.equal(
      NabusAPI.buildUrl({
        hostname: 'nabus.example.invalid',
        port: 8080,
        useSsl: true,
        baseUrl: '/nabus',
      }),
      'https://nabus.example.invalid:8080/nabus/api/v1'
    );
    assert.equal(
      NabusAPI.buildUrl(
        {
          hostname: 'nabus.example.invalid',
          port: 8080,
          useSsl: false,
        },
        '/requests/1'
      ),
      'http://nabus.example.invalid:8080/api/v1/requests/1'
    );
  });

  it('gets system status with the API key in the X-Api-Key header', async () => {
    responder = (_req, res) =>
      jsonResponse(res, 200, { version: '1.0.0', healthy: true });

    const result = await buildClient().getSystemStatus();

    assert.deepEqual(result, { version: '1.0.0', healthy: true });
    assert.deepEqual(requests, [
      {
        method: 'GET',
        url: '/api/v1/system/status',
        apiKey: API_KEY,
        body: undefined,
      },
    ]);
  });

  it('gets root folders', async () => {
    const folders = [
      { id: 1, path: '/audiobooks' },
      { id: 2, path: '/ebooks' },
    ];
    responder = (_req, res) => jsonResponse(res, 200, folders);

    assert.deepEqual(await buildClient().getRootFolders(), folders);
    assert.equal(requests[0].url, '/api/v1/rootfolders');
    assert.equal(requests[0].apiKey, API_KEY);
  });

  it('gets profiles with their formats', async () => {
    const profiles = [
      { id: 1, name: 'Audiobook', format: 'audiobook' },
      { id: 2, name: 'Ebook', format: 'ebook' },
    ];
    responder = (_req, res) => jsonResponse(res, 200, profiles);

    assert.deepEqual(await buildClient().getProfiles(), profiles);
    assert.equal(requests[0].url, '/api/v1/profiles');
    assert.equal(requests[0].apiKey, API_KEY);
  });

  it('adds an edition-exact request with the Seerr request id', async () => {
    responder = (_req, res) =>
      jsonResponse(res, 201, { id: 42, status: 'queued' });

    const result = await buildClient().addRequest(requestOptions);

    assert.deepEqual(result, { id: 42, status: 'queued' });
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].url, '/api/v1/requests');
    assert.equal(requests[0].apiKey, API_KEY);
    assert.deepEqual(requests[0].body, requestOptions);
  });

  it('cancels a request by nabus id', async () => {
    responder = (_req, res) => jsonResponse(res, 204, undefined);

    await buildClient().cancelRequest(42);

    assert.equal(requests[0].method, 'DELETE');
    assert.equal(requests[0].url, '/api/v1/requests/42');
    assert.equal(requests[0].apiKey, API_KEY);
  });

  it('gets the queue', async () => {
    const queue = [
      {
        externalId: 456,
        size: 1000,
        sizeLeft: 250,
        status: 'downloading',
        timeLeft: '00:05:00',
        estimatedCompletionTime: '2026-11-29T12:05:00Z',
        title: 'Test Book',
        downloadId: 'download-1',
      },
    ];
    responder = (_req, res) => jsonResponse(res, 200, queue);

    assert.deepEqual(await buildClient().getQueue(), queue);
    assert.equal(requests[0].url, '/api/v1/queue');
    assert.equal(requests[0].apiKey, API_KEY);
  });

  it('wraps API failures without exposing the API key', async () => {
    responder = (_req, res) =>
      jsonResponse(res, 401, { message: `unauthorized: ${API_KEY}` });

    await assert.rejects(buildClient().getSystemStatus(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /Failed to retrieve system status/);
      assert.equal(error.message.includes(API_KEY), false);
      assert.equal(String(error).includes(API_KEY), false);
      return true;
    });
  });
});
