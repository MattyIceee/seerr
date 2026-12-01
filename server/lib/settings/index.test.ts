import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import type SettingsClass from '@server/lib/settings';

let Settings: typeof SettingsClass;
let configDirectory: string;
const originalConfigDirectory = process.env.CONFIG_DIRECTORY;

before(async () => {
  configDirectory = await mkdtemp(join(tmpdir(), 'seerr-books-settings-'));
  process.env.CONFIG_DIRECTORY = configDirectory;
  Settings = (await import('@server/lib/settings')).default;
});

after(async () => {
  if (originalConfigDirectory === undefined) {
    delete process.env.CONFIG_DIRECTORY;
  } else {
    process.env.CONFIG_DIRECTORY = originalConfigDirectory;
  }
  await rm(configDirectory, { recursive: true, force: true });
});

describe('books settings defaults', () => {
  it('loads an old settings.json without a books key', async () => {
    const migrationNames = (await readdir(join(__dirname, 'migrations')))
      .filter((file) => /\.(ts|js)$/.test(file))
      .map((file) => file.replace(/\.(ts|js)$/, ''))
      .sort();
    const initial = new Settings();
    initial.migrations = migrationNames;
    await initial.load();

    const settingsPath = join(configDirectory, 'settings.json');
    const legacySettings = JSON.parse(
      await readFile(settingsPath, 'utf8')
    ) as Record<string, unknown>;
    delete legacySettings.books;
    await writeFile(settingsPath, JSON.stringify(legacySettings));

    const loaded = new Settings();
    await loaded.load();

    const expectedBooks = {
      enabled: false,
      scriptorium: { url: '', apiKey: '' },
      nabus: [],
      kavita: { url: '', apiKey: '', libraryIds: [] },
      plexAudiobookLibraryIds: [],
      jellyfinAudiobookLibraryIds: [],
      defaultQuota: {},
      defaultPermissionsExt: 0,
      bulkGrantDone: false,
    };
    assert.deepEqual(loaded.books, expectedBooks);

    const persisted = JSON.parse(
      await readFile(settingsPath, 'utf8')
    ) as Record<string, unknown>;
    assert.deepEqual(persisted.books, expectedBooks);
    assert.equal(loaded.fullPublicSettings.booksEnabled, false);
    assert.equal('books' in loaded.fullPublicSettings, false);
    assert.equal('scriptorium' in loaded.fullPublicSettings, false);
  });
});
