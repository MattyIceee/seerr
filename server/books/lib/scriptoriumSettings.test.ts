import assert from 'node:assert/strict';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  mock,
  type MockFunctionContext,
} from 'node:test';

import ScriptoriumAPI, {
  type ScriptoriumClientConfig,
  type ScriptoriumWhoami,
} from '@server/books/api/scriptorium';
import {
  preserveScriptoriumApiKey,
  resolveScriptoriumConfig,
  testScriptorium,
} from '@server/books/lib/scriptoriumSettings';

const stored: ScriptoriumClientConfig = {
  url: 'http://scriptorium.test',
  apiKey: 'stored-test-key',
};

let whoamiMock: MockFunctionContext<() => Promise<ScriptoriumWhoami>>;

beforeEach(() => {
  whoamiMock = mock.method(ScriptoriumAPI.prototype, 'whoami').mock;
  whoamiMock.mockImplementation(async () => ({ client: 'seerr' }));
});

afterEach(() => mock.restoreAll());

describe('scriptorium settings helpers', () => {
  it('preserves a stored key for the masked placeholder', () => {
    assert.equal(
      preserveScriptoriumApiKey('********', stored.apiKey),
      stored.apiKey
    );
    assert.equal(
      preserveScriptoriumApiKey('new-key', stored.apiKey),
      'new-key'
    );
    assert.equal(preserveScriptoriumApiKey('', stored.apiKey), '');
  });

  it('resolves submitted connection fields over stored fields', () => {
    assert.deepEqual(resolveScriptoriumConfig({}, stored), {
      url: 'http://scriptorium.test',
      apiKey: 'stored-test-key',
    });
    assert.deepEqual(
      resolveScriptoriumConfig(
        {
          url: 'http://replacement.test/',
          apiKey: '********',
        },
        stored
      ),
      { url: 'http://replacement.test/', apiKey: stored.apiKey }
    );
  });

  it('returns the client identity on a successful test', async () => {
    assert.deepEqual(await testScriptorium(stored), {
      ok: true,
      client: { client: 'seerr' },
    });
    assert.equal(whoamiMock.callCount(), 1);
  });

  it('returns the error without logging connection details', async () => {
    whoamiMock.mockImplementation(async () => {
      throw new Error('Unable to communicate with scriptorium.');
    });

    assert.deepEqual(await testScriptorium(stored), {
      ok: false,
      error: 'Unable to communicate with scriptorium.',
    });
  });
});
