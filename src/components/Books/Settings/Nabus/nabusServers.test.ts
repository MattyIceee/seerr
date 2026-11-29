import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { NabusSettings } from '@server/lib/settings';

import { mergeNabusServer, removeNabusServer } from './nabusServers';

const createServer = (
  id: number,
  overrides: Partial<NabusSettings> = {}
): NabusSettings => ({
  id,
  name: `Server ${id}`,
  hostname: 'nabus.example.invalid',
  port: 8080,
  useSsl: false,
  apiKey: 'test-key',
  isDefault: id === 0,
  syncEnabled: true,
  audiobookProfileId: 1,
  audiobookRootFolder: '/audiobooks',
  ebookProfileId: 2,
  ebookRootFolder: '/ebooks',
  ...overrides,
});

describe('mergeNabusServer', () => {
  it('adds a server and clears other defaults when it is the default', () => {
    const servers = [createServer(0)];

    const result = mergeNabusServer(
      servers,
      createServer(1, { isDefault: true })
    );

    assert.deepEqual(
      result.map((server) => server.id),
      [0, 1]
    );
    assert.deepEqual(
      result.map((server) => server.isDefault),
      [false, true]
    );
    assert.equal(servers[0].isDefault, true);
  });

  it('updates a server in place and keeps only one default', () => {
    const servers = [createServer(0), createServer(1)];

    const result = mergeNabusServer(
      servers,
      createServer(1, { name: 'Updated', isDefault: true })
    );

    assert.deepEqual(
      result.map((server) => server.id),
      [0, 1]
    );
    assert.equal(result[1].name, 'Updated');
    assert.deepEqual(
      result.map((server) => server.isDefault),
      [false, true]
    );
  });

  it('preserves other servers when the updated server is not the default', () => {
    const servers = [createServer(0), createServer(1)];

    const result = mergeNabusServer(
      servers,
      createServer(1, { name: 'Updated', isDefault: false })
    );

    assert.equal(result[0], servers[0]);
    assert.equal(result[1].name, 'Updated');
    assert.equal(result[1].isDefault, false);
  });
});

describe('removeNabusServer', () => {
  it('removes only the matching server', () => {
    const servers = [createServer(0), createServer(1)];

    const result = removeNabusServer(servers, 0);

    assert.deepEqual(
      result.map((server) => server.id),
      [1]
    );
    assert.equal(servers.length, 2);
  });
});
