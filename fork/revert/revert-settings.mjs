import { constants } from 'node:fs';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const settingsPath = process.argv[2];

if (!settingsPath || process.argv.length !== 3) {
  throw new Error(
    'Usage: node fork/revert/revert-settings.mjs <path-to-settings.json>'
  );
}

const resolvedSettingsPath = resolve(settingsPath);
const backupPath = `${resolvedSettingsPath}.books-backup`;
const originalSettings = await readFile(resolvedSettingsPath, 'utf8');
const settings = JSON.parse(originalSettings);

if (
  settings === null ||
  typeof settings !== 'object' ||
  Array.isArray(settings)
) {
  throw new Error('Settings must be a JSON object');
}

await copyFile(resolvedSettingsPath, backupPath, constants.COPYFILE_EXCL);

// `serials`: the manga and comics switches.
if (Object.hasOwn(settings, 'books') || Object.hasOwn(settings, 'serials')) {
  delete settings.books;
  delete settings.serials;
  await writeFile(
    resolvedSettingsPath,
    `${JSON.stringify(settings, null, 2)}\n`,
    'utf8'
  );
}
