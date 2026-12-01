import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import NabusAPI from '@server/books/api/nabus';
import { SourceShapes } from '@server/books/contracts/tsShapes';

const ROOT = path.join(__dirname, '../../..');
const CLIENT_PATH = path.join(ROOT, 'server/books/api/nabus.ts');
const CONTRACT_PATH = path.join(ROOT, 'fork/contracts/nabus.md');
const API_KEY = 'nabus-contract-test-key';

interface Endpoint {
  method: string;
  path: string;
  client: keyof NabusAPI;
  request?: string;
  response?: string;
}

interface Contract {
  endpoints: Endpoint[];
  types: Record<string, Record<string, string>>;
}

const loadContract = (): Contract => {
  const markdown = fs.readFileSync(CONTRACT_PATH, 'utf8');
  const block = markdown.match(/```json contract\n([\s\S]*?)\n```/);

  assert.ok(block, 'nabus.md has no `json contract` block');

  return JSON.parse(block[1]);
};

const canonical = (type: string): string =>
  type
    .split('|')
    .map((part) => part.trim())
    .sort()
    .join('|');

const sampleValue = (type: string): unknown => {
  const first = canonical(type).split('|')[0];

  if (first === 'number') return 1;
  if (first === 'boolean') return true;
  if (first.startsWith("'")) return first.slice(1, -1);

  return 'x';
};

const sampleObject = (
  contract: Contract,
  name: string
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(contract.types[name]).map(([field, type]) => [
      field,
      sampleValue(type),
    ])
  );

/** The client's declared types, as `field -> canonical type text`. */
const declaredTypes = (
  shapes: SourceShapes,
  name: string
): Record<string, string> => {
  const declared = shapes.declared(name);

  assert.ok(declared, `${name} is not declared in the client`);

  return Object.fromEntries(
    Object.entries(declared.props).map(([field, prop]) => [
      field + (prop.optional ? '?' : ''),
      canonical(shapes.typeText(prop.alts)),
    ])
  );
};

const contractTypes = (
  contract: Contract,
  name: string
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(contract.types[name]).map(([field, type]) => [
      field,
      canonical(type),
    ])
  );

let server: http.Server;
let baseUrl: string;
const seen: {
  method?: string;
  url?: string;
  apiKey?: string | string[];
  body?: unknown;
}[] = [];
let respond: (method: string, url: string) => unknown = () => ({});

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        apiKey: req.headers['x-api-key'],
        body: raw ? JSON.parse(raw) : undefined,
      });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(respond(req.method ?? '', req.url ?? '')));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

describe('nabus contract', () => {
  it('matches the types the client declares', () => {
    const contract = loadContract();
    const shapes = new SourceShapes(CLIENT_PATH);

    for (const name of Object.keys(contract.types)) {
      assert.deepStrictEqual(
        declaredTypes(shapes, name),
        contractTypes(contract, name),
        `${name} differs from the contract`
      );
    }
  });

  it('declares no request or response type the contract does not describe', () => {
    const contract = loadContract();
    const shapes = new SourceShapes(CLIENT_PATH);
    const declared = shapes
      .names()
      .filter((name) => name.startsWith('Nabus'))
      .filter((name) => name !== 'NabusClientConfig')
      .filter((name) => Object.keys(shapes.declared(name)?.props ?? {}).length);

    assert.deepStrictEqual(declared.sort(), Object.keys(contract.types).sort());
  });

  it('calls every endpoint with the contract method, path, key and body', async () => {
    const contract = loadContract();
    const client = new NabusAPI({ url: `${baseUrl}/api/v1`, apiKey: API_KEY });

    for (const endpoint of contract.endpoints) {
      seen.length = 0;
      const responseName = endpoint.response?.replace('[]', '');
      const isArray = endpoint.response?.endsWith('[]');
      const payload = responseName
        ? isArray
          ? [sampleObject(contract, responseName)]
          : sampleObject(contract, responseName)
        : {};

      respond = () => payload;

      const call = client[endpoint.client] as (...args: unknown[]) => unknown;
      const args = endpoint.request
        ? [sampleObject(contract, endpoint.request)]
        : endpoint.path.includes('{id}')
          ? [7]
          : [];
      const result = await call.apply(client, args);

      assert.equal(seen.length, 1, `${endpoint.client} made one call`);
      assert.equal(seen[0].method, endpoint.method, endpoint.client);
      assert.equal(
        seen[0].url,
        `/api/v1${endpoint.path.replace('{id}', '7')}`,
        endpoint.client
      );
      assert.equal(seen[0].apiKey, API_KEY, endpoint.client);

      if (endpoint.request) {
        assert.deepStrictEqual(seen[0].body, args[0], endpoint.client);
      }
      if (endpoint.response) {
        assert.deepStrictEqual(result, payload, endpoint.client);
      }
    }
  });

  it('lists every public client method in the contract', () => {
    const contract = loadContract();
    const methods = Object.getOwnPropertyNames(NabusAPI.prototype).filter(
      (name) => name !== 'constructor'
    );

    assert.deepStrictEqual(
      methods.sort(),
      contract.endpoints.map((endpoint) => endpoint.client as string).sort()
    );
  });

  it('fails when a contract field is renamed', () => {
    const contract = loadContract();
    const shapes = new SourceShapes(CLIENT_PATH);

    contract.types.NabusQueueItem.sizeRemaining =
      contract.types.NabusQueueItem.sizeLeft;
    delete contract.types.NabusQueueItem.sizeLeft;

    assert.notDeepStrictEqual(
      declaredTypes(shapes, 'NabusQueueItem'),
      contractTypes(contract, 'NabusQueueItem')
    );
  });
});
