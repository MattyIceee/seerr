import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import sqlite3 from 'sqlite3';
import { DataSource } from 'typeorm';

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const postgresUrl = process.env.TEST_POSTGRES_URL;
const postgresContainer = process.env.TEST_POSTGRES_CONTAINER;
const upstreamImage = 'ghcr.io/seerr-team/seerr:v3.5.2';
const migrationBand = 1900000000000;
const seededTables = [
  'user',
  'media',
  'season',
  'media_request',
  'season_request',
  'watchlist',
  'blocklist',
  'issue',
  'issue_comment',
];

if (!postgresUrl) {
  throw new Error('TEST_POSTGRES_URL is required');
}

const parsedPostgresUrl = new URL(postgresUrl);
const postgresHostname = parsedPostgresUrl.hostname.replace(/^\[|\]$/g, '');
assert.ok(
  ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(
    postgresHostname
  ),
  'TEST_POSTGRES_URL must point to a local throwaway database'
);

const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const migrationTimestamp = (migration) => {
  const match = /(\d{13})-[^/\\]+\.js$/.exec(migration);
  assert.ok(match, `invalid migration filename ${migration}`);
  return Number(match[1]);
};

const migrationsFor = async (database, forkOnly = false) => {
  const directory = join(root, 'dist', 'migration', database);
  const files = [];
  for (const file of await readdir(directory)) {
    if (file.endsWith('.js')) {
      files.push({ file, path: join(directory, file) });
    }
  }
  return files
    .filter(({ file }) => {
      const isFork = migrationTimestamp(file) >= migrationBand;
      return forkOnly ? isFork : !isFork;
    })
    .map(({ path }) => path)
    .sort();
};

const expectedForkMigrations = async (database) =>
  (await readdir(join(root, 'server', 'migration', database)))
    .filter((file) => /^\d{13}-.+\.ts$/.test(file))
    .filter((file) => Number(file.slice(0, 13)) >= 1900000000000)
    .sort()
    .map((file) => {
      const [timestamp, name] = file.replace(/\.ts$/, '').split('-');
      return `${name}${timestamp}`;
    });

const createDataSource = (database, options) =>
  new DataSource({
    type: database,
    ...(database === 'postgres'
      ? { url: postgresUrl }
      : { database: options.databaseFile }),
    entities: [],
    migrations: options.migrations,
    migrationsRun: false,
    synchronize: false,
    logging: false,
    migrationsTransactionMode: 'all',
  });

const openPostgres = async () => {
  const client = new pg.Client({ connectionString: postgresUrl });
  await client.connect();
  return client;
};

const resetPostgres = async () => {
  const client = await openPostgres();
  try {
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    await client.end();
  }
};

const openSqlite = (databaseFile) => {
  const database = new sqlite3.Database(databaseFile);
  return {
    database,
    all: promisify(database.all).bind(database),
    exec: promisify(database.exec).bind(database),
  };
};

const closeSqlite = async ({ database }) => {
  await promisify(database.close).bind(database)();
};

const queryPostgres = async (sql, parameters = []) => {
  const client = await openPostgres();
  try {
    const result = await client.query(sql, parameters);
    return result.rows;
  } finally {
    await client.end();
  }
};

const querySqlite = async (databaseFile, sql, parameters = []) => {
  const client = openSqlite(databaseFile);
  try {
    return await client.all(sql.replace(/\$(\d+)/g, '?'), parameters);
  } finally {
    await closeSqlite(client);
  }
};

const execute = async (database, databaseFile, sql, parameters = []) =>
  database === 'postgres'
    ? queryPostgres(sql, parameters)
    : querySqlite(databaseFile, sql, parameters);

const executeScript = async (database, databaseFile, sql, verify) => {
  if (database === 'postgres') {
    await queryPostgres(sql);
    return;
  }
  const client = openSqlite(databaseFile);
  try {
    for (const statement of sql
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)) {
      await client.all(statement);
    }
    if (verify) {
      await verify(client);
    }
  } catch (error) {
    await client.exec('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await closeSqlite(client);
  }
};

const postgresColumns = async (table) => {
  const rows = await queryPostgres(
    `SELECT "column_name" FROM "information_schema"."columns"
     WHERE "table_schema" = 'public' AND "table_name" = $1
     ORDER BY "ordinal_position"`,
    [table]
  );
  return rows.map((row) => row.column_name);
};

const sqliteColumns = async (databaseFile, table) => {
  const rows = await querySqlite(
    databaseFile,
    `PRAGMA table_info(${quote(table)})`
  );
  return rows.map((row) => row.name);
};

const selectRows = async (database, databaseFile, table, columns) => {
  const columnList = columns.map(quote).join(', ');
  return execute(
    database,
    databaseFile,
    `SELECT ${columnList} FROM ${quote(table)} ORDER BY "id"`
  );
};

const snapshotRows = async (database, databaseFile) => {
  const snapshot = {};
  for (const table of seededTables) {
    const columns =
      database === 'postgres'
        ? await postgresColumns(table)
        : await sqliteColumns(databaseFile, table);
    snapshot[table] = {
      columns,
      rows: await selectRows(database, databaseFile, table, columns),
    };
  }
  return snapshot;
};

const snapshotMigrations = async (database, databaseFile) =>
  execute(
    database,
    databaseFile,
    'SELECT "id", "timestamp", "name" FROM "migrations" ORDER BY "timestamp", "id"'
  );

const canonicalSql = (sql) =>
  sql
    .split('\n')
    .filter(
      (line) =>
        !line.trimStart().startsWith('--') &&
        !line.trimStart().startsWith('\\restrict') &&
        !line.trimStart().startsWith('\\unrestrict')
    )
    .join('\n')
    .split(';')
    .map((statement) => statement.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .sort();

const postgresDump = () => {
  const command = postgresContainer
    ? [
        'exec',
        postgresContainer,
        'pg_dump',
        '-U',
        decodeURIComponent(parsedPostgresUrl.username),
        '-d',
        decodeURIComponent(parsedPostgresUrl.pathname.slice(1)),
        '--schema-only',
        '--no-owner',
        '--no-privileges',
      ]
    : [
        'run',
        '--rm',
        '--network',
        'host',
        'postgres:17',
        'pg_dump',
        postgresUrl,
        '--schema-only',
        '--no-owner',
        '--no-privileges',
      ];
  return execFileSync('docker', command, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
};

const sqliteSchema = async (databaseFile) => {
  const rows = await querySqlite(
    databaseFile,
    `SELECT "sql" FROM "sqlite_master" WHERE "sql" IS NOT NULL ORDER BY "name"`
  );
  return rows.map((row) => row.sql).join(';\n');
};

const snapshotSchema = async (database, databaseFile) =>
  database === 'postgres' ? postgresDump() : sqliteSchema(databaseFile);

const assertSchemasEqual = (database, expected, actual) => {
  assert.deepEqual(
    canonicalSql(actual),
    canonicalSql(expected),
    `${database} schema differs from pristine upstream`
  );
};

const assertRowsEqual = async (
  database,
  databaseFile,
  baseline,
  label = 'revert'
) => {
  for (const table of seededTables) {
    const rows = await selectRows(
      database,
      databaseFile,
      table,
      baseline[table].columns
    );
    assert.deepEqual(
      rows,
      baseline[table].rows,
      `${database} ${table} ${label}`
    );
  }
};

const seed = async (database, databaseFile) => {
  const sharedSeed = await readFile(
    join(root, 'fork/tests/migrations/seed.sql'),
    'utf8'
  );
  const additionalSeed = `
    INSERT INTO "season_request" ("id", "seasonNumber", "status", "createdAt", "updatedAt", "requestId")
    VALUES (303, 1, 1, '2026-01-12 10:00:00+00:00', '2026-01-13 10:00:00+00:00', 302);

    INSERT INTO "issue" ("id", "issueType", "status", "problemSeason", "problemEpisode", "createdAt", "updatedAt", "mediaId", "createdById", "modifiedById")
    VALUES (701, 1, 1, 0, 0, '2026-01-17 10:00:00+00:00', '2026-01-18 10:00:00+00:00', 101, 1, 2);

    INSERT INTO "issue_comment" ("id", "message", "createdAt", "updatedAt", "userId", "issueId")
    VALUES (702, 'Example issue comment', '2026-01-17 11:00:00+00:00', '2026-01-18 11:00:00+00:00', 2, 701);
  `;
  await executeScript(
    database,
    databaseFile,
    `${sharedSeed}\n${additionalSeed}`
  );
};

const bookSeed = `
  INSERT INTO "media" ("id", "mediaType", "hardcoverId", "status", "status4k")
  VALUES (1001, 'book', 7001, 1, 1);

  INSERT INTO "edition" ("id", "mediaId", "hardcoverEditionId", "format", "status")
  VALUES (1001, 1001, 8001, 'audiobook', 1),
         (1002, 1001, 8002, 'ebook', 1),
         (1003, 1001, NULL, 'audiobook', 1);

  INSERT INTO "media_request" ("id", "status", "type", "mediaId", "requestedById", "modifiedById", "is4k")
  VALUES (1001, 1, 'book', 1001, 1, 2, false);

  INSERT INTO "media" ("id", "mediaType", "externalSource", "externalId", "status", "status4k")
  VALUES (1002, 'manga', 'mangabaka', '377', 1, 1),
         (1003, 'comic', 'comicvine', '160294', 1, 1);

  INSERT INTO "media_request" ("id", "status", "type", "mediaId", "requestedById", "modifiedById", "is4k")
  VALUES (1002, 2, 'manga', 1002, 1, 2, false),
         (1003, 1, 'comic', 1003, 1, 2, false);

  INSERT INTO "serial_request" ("id", "requestId", "fromUnit", "toUnit", "extraUnits", "thothRequestId")
  VALUES (1001, 1002, '1', NULL, '[]', 5),
         (1002, 1003, '1', '12', '["Annual 1"]', NULL);

  INSERT INTO "edition_request" ("id", "requestId", "format", "hardcoverEditionId", "status", "asin")
  VALUES (1001, 1001, 'audiobook', 8001, 1, 'B000000001'),
         (1002, 1001, 'ebook', 8002, 1, NULL);

  INSERT INTO "watchlist" ("id", "ratingKey", "mediaType", "title", "hardcoverId", "requestedById", "mediaId")
  VALUES (1001, 'book-1001', 'book', 'Example Book', 7001, 1, 1001);

  INSERT INTO "blocklist" ("id", "mediaType", "title", "hardcoverId", "userId", "mediaId")
  VALUES (1001, 'book', 'Example Book', 7001, 2, 1001);

  INSERT INTO "issue" ("id", "issueType", "status", "problemSeason", "problemEpisode", "mediaId", "createdById", "modifiedById")
  VALUES (1001, 1, 1, 0, 0, 1001, 1, 2);

  INSERT INTO "issue_comment" ("id", "message", "userId", "issueId")
  VALUES (1001, 'Example book issue', 2, 1001);

  INSERT INTO "discover_slider" ("type", "order", "isBuiltIn", "enabled", "title", "data")
  VALUES (22, 12, false, true, 'Example Book List', 'example-list'),
         (23, 13, true, true, NULL, NULL),
         (24, 14, true, true, NULL, 'anilist-trending-manga'),
         (25, 15, true, true, NULL, 'metron-new-this-week');

  UPDATE "user"
  SET "permissionsExt" = 255, "bookQuotaLimit" = 2, "bookQuotaDays" = 7
  WHERE "id" = 1;
`;

const applyMigrations = async (database, databaseFile, forkOnly) => {
  const dataSource = createDataSource(database, {
    databaseFile,
    migrations: await migrationsFor(database, forkOnly),
  });
  await dataSource.initialize();
  try {
    if (database === 'sqlite') {
      await dataSource.query('PRAGMA foreign_keys = OFF');
    }
    const applied = await dataSource.runMigrations({ transaction: 'all' });
    if (forkOnly) {
      assert.deepEqual(
        applied.map((migration) => migration.name),
        await expectedForkMigrations(database)
      );
    }
  } finally {
    if (dataSource.isInitialized) {
      if (database === 'sqlite') {
        await dataSource.query('PRAGMA foreign_keys = ON');
        assert.deepEqual(
          await dataSource.query('PRAGMA foreign_key_check'),
          []
        );
      }
      await dataSource.destroy();
    }
  }
};

const runRevert = async (database, databaseFile) => {
  const script = await readFile(
    join(root, 'fork/revert', `revert.${database}.sql`),
    'utf8'
  );
  await executeScript(database, databaseFile, script, async (client) => {
    const [foreignKeys] = await client.all('PRAGMA foreign_keys');
    assert.equal(foreignKeys.foreign_keys, 1);
    assert.deepEqual(await client.all('PRAGMA foreign_key_check'), []);
  });
};

const assertNoBookRows = async (database, databaseFile) => {
  const checks = [
    [
      'media',
      `SELECT COUNT(*) AS "count" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic')`,
    ],
    [
      'media_request',
      `SELECT COUNT(*) AS "count" FROM "media_request" WHERE "type" IN ('book', 'manga', 'comic')`,
    ],
    [
      'watchlist',
      `SELECT COUNT(*) AS "count" FROM "watchlist" WHERE "mediaType" = 'book'`,
    ],
    [
      'blocklist',
      `SELECT COUNT(*) AS "count" FROM "blocklist" WHERE "mediaType" = 'book'`,
    ],
    [
      'issue',
      `SELECT COUNT(*) AS "count" FROM "issue"
       INNER JOIN "media" ON "media"."id" = "issue"."mediaId"
       WHERE "media"."mediaType" = 'book'`,
    ],
    [
      'discover_slider',
      `SELECT COUNT(*) AS "count" FROM "discover_slider" WHERE "type" IN (22, 23, 24, 25)`,
    ],
  ];
  for (const [table, sql] of checks) {
    const [result] = await execute(database, databaseFile, sql);
    assert.equal(
      Number(result.count),
      0,
      `${database} ${table} retains book rows`
    );
  }

  for (const table of ['edition', 'edition_request']) {
    const exists =
      database === 'postgres'
        ? (
            await queryPostgres(`SELECT to_regclass($1) AS "name"`, [
              `public.${table}`,
            ])
          )[0].name
        : (
            await querySqlite(
              databaseFile,
              `SELECT "name" FROM "sqlite_master" WHERE "type" = 'table' AND "name" = ?`,
              [table]
            )
          )[0]?.name;
    assert.equal(exists ?? null, null, `${database} ${table} still exists`);
  }
};

const assertReverted = async (
  database,
  databaseFile,
  baselineSchema,
  baselineRows,
  baselineMigrations
) => {
  const schema = await snapshotSchema(database, databaseFile);
  assertSchemasEqual(database, baselineSchema, schema);
  await assertRowsEqual(database, databaseFile, baselineRows);
  assert.deepEqual(
    await snapshotMigrations(database, databaseFile),
    baselineMigrations,
    `${database} migration history differs`
  );
  assert.deepEqual(
    await execute(
      database,
      databaseFile,
      `SELECT "name", "timestamp" FROM "migrations"
       WHERE "name" LIKE '%Books%' AND "timestamp" >= ${migrationBand}`
    ),
    [],
    `${database} fork migration remains`
  );
  await assertNoBookRows(database, databaseFile);
  if (database === 'sqlite') {
    assert.deepEqual(
      await querySqlite(databaseFile, 'PRAGMA foreign_key_check'),
      []
    );
  }
};

const assertGuard = async (database, databaseFile) => {
  await assert.rejects(
    () => runRevert(database, databaseFile),
    /no Books fork migration|books_revert_guard|CHECK constraint failed/
  );
};

const dockerPort = (container) => {
  const output = execFileSync('docker', ['port', container, '5055/tcp'], {
    encoding: 'utf8',
  }).trim();
  return output.split('\n')[0].split(':').at(-1);
};

const assertUpstreamStarts = async (database, databaseFile) => {
  const container = `seerr-books-revert-${process.pid}-${database}`;
  const args = [
    'run',
    '--rm',
    '-d',
    '--name',
    container,
    '--add-host',
    'host.docker.internal:host-gateway',
    '-p',
    '127.0.0.1::5055',
    '-e',
    'NODE_ENV=production',
  ];

  if (database === 'postgres') {
    args.push(
      '-e',
      'DB_TYPE=postgres',
      '-e',
      'DB_HOST=host.docker.internal',
      '-e',
      `DB_PORT=${parsedPostgresUrl.port || 5432}`,
      '-e',
      `DB_USER=${decodeURIComponent(parsedPostgresUrl.username)}`,
      '-e',
      `DB_PASS=${decodeURIComponent(parsedPostgresUrl.password)}`,
      '-e',
      `DB_NAME=${decodeURIComponent(parsedPostgresUrl.pathname.slice(1))}`
    );
  } else {
    const configDirectory = dirname(dirname(databaseFile));
    await chmod(configDirectory, 0o777);
    await chmod(dirname(databaseFile), 0o777);
    await chmod(databaseFile, 0o666);
    args.push('-v', `${configDirectory}:/app/config`);
  }
  args.push(upstreamImage);

  try {
    execFileSync('docker', args, { encoding: 'utf8' });
    const port = dockerPort(container);
    let lastError;
    for (let attempt = 0; attempt < 90; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/v1/status`, {
          headers: { connection: 'close' },
          signal: AbortSignal.timeout(2000),
        });
        if (response.status === 200) {
          return;
        }
        lastError = new Error(`upstream status returned ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      await delay(1000);
    }
    throw new Error(
      `upstream ${database} did not return status 200: ${lastError?.message ?? 'unknown error'}`
    );
  } catch (error) {
    try {
      const logs = execFileSync('docker', ['logs', container], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      process.stderr.write(logs);
    } catch {
      process.stderr.write('Upstream container logs are unavailable.\n');
    }
    throw error;
  } finally {
    try {
      execFileSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
    } catch {
      process.stderr.write(`Could not remove ${container}.\n`);
    }
  }
};

const assertSettingsRevert = async (temporaryDirectory) => {
  const settingsPath = join(temporaryDirectory, 'settings.json');
  const original = `${JSON.stringify(
    {
      main: { applicationTitle: 'Example' },
      books: { enabled: true },
      serials: { mangaEnabled: true, comicsEnabled: false },
      nested: { books: 'retained' },
    },
    null,
    4
  )}\n`;
  await writeFile(settingsPath, original, 'utf8');
  const script = resolve(root, 'fork/revert/revert-settings.mjs');
  execFileSync(process.execPath, [script, settingsPath]);
  assert.equal(
    await readFile(`${settingsPath}.books-backup`, 'utf8'),
    original
  );
  assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), {
    main: { applicationTitle: 'Example' },
    nested: { books: 'retained' },
  });
  const reverted = await readFile(settingsPath, 'utf8');
  assert.throws(
    () =>
      execFileSync(process.execPath, [script, settingsPath], { stdio: 'pipe' }),
    /EEXIST/
  );
  assert.equal(await readFile(settingsPath, 'utf8'), reverted);
  assert.equal(
    await readFile(`${settingsPath}.books-backup`, 'utf8'),
    original
  );
};

const prepareSqlite = async (databaseFile) => {
  await mkdir(dirname(databaseFile), { recursive: true });
  await rm(databaseFile, { force: true });
  await rm(`${databaseFile}-wal`, { force: true });
  await rm(`${databaseFile}-shm`, { force: true });
};

const runRoundTrip = async (database, databaseFile, withBookData) => {
  if (database === 'postgres') {
    await resetPostgres();
  }

  await applyMigrations(database, databaseFile, false);
  await seed(database, databaseFile);
  const baselineSchema = await snapshotSchema(database, databaseFile);
  const baselineRows = await snapshotRows(database, databaseFile);
  const baselineMigrations = await snapshotMigrations(database, databaseFile);

  await assertGuard(database, databaseFile);
  assertSchemasEqual(
    database,
    baselineSchema,
    await snapshotSchema(database, databaseFile)
  );
  await assertRowsEqual(database, databaseFile, baselineRows, 'guard');
  assert.deepEqual(
    await snapshotMigrations(database, databaseFile),
    baselineMigrations
  );

  await applyMigrations(database, databaseFile, true);
  if (withBookData) {
    await executeScript(database, databaseFile, bookSeed);
    const [books] = await execute(
      database,
      databaseFile,
      `SELECT COUNT(*) AS "count" FROM "media" WHERE "mediaType" = 'book'`
    );
    const [serialRequests] = await execute(
      database,
      databaseFile,
      'SELECT COUNT(*) AS "count" FROM "serial_request"'
    );
    assert.equal(Number(serialRequests.count), 2);
    const [editions] = await execute(
      database,
      databaseFile,
      'SELECT COUNT(*) AS "count" FROM "edition"'
    );
    const [editionRequests] = await execute(
      database,
      databaseFile,
      'SELECT COUNT(*) AS "count" FROM "edition_request"'
    );
    assert.equal(Number(books.count), 1);
    assert.equal(Number(editions.count), 3);
    assert.equal(Number(editionRequests.count), 2);

    await execute(
      database,
      databaseFile,
      `INSERT INTO "media" ("mediaType", "hardcoverId") VALUES ('movie', 7002)`
    );
    await assert.rejects(() => runRevert(database, databaseFile), /tmdbId/);
    const [remainingBooks] = await execute(
      database,
      databaseFile,
      `SELECT COUNT(*) AS "count" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic')`
    );
    assert.equal(
      Number(remainingBooks.count),
      3,
      `${database} failed revert was not rolled back`
    );
    await execute(
      database,
      databaseFile,
      `DELETE FROM "media" WHERE "mediaType" = 'movie' AND "hardcoverId" = 7002`
    );
  }

  await runRevert(database, databaseFile);
  await assertReverted(
    database,
    databaseFile,
    baselineSchema,
    baselineRows,
    baselineMigrations
  );

  if (withBookData) {
    await assertUpstreamStarts(database, databaseFile);
  }

  console.log(
    `PASS ${database}: ${withBookData ? 'book data' : 'no book data'} round trip${withBookData ? ' and upstream v3.5.2 startup' : ''}`
  );
};

const temporaryDirectory = await mkdtemp(join(tmpdir(), 'seerr-books-revert-'));
try {
  const populatedSqlite = join(
    temporaryDirectory,
    'populated',
    'db',
    'db.sqlite3'
  );
  const emptySqlite = join(temporaryDirectory, 'empty', 'db', 'db.sqlite3');
  await prepareSqlite(populatedSqlite);
  await prepareSqlite(emptySqlite);

  await runRoundTrip('postgres', undefined, true);
  await runRoundTrip('postgres', undefined, false);
  await runRoundTrip('sqlite', populatedSqlite, true);
  await runRoundTrip('sqlite', emptySqlite, false);
  await assertSettingsRevert(temporaryDirectory);
  console.log('All revert checks passed.');
} finally {
  // Seerr containers write logs into the mounted config directory as their own user, which the runner may not
  // be allowed to delete. A temporary directory that can't be fully removed must not fail a passing run.
  await rm(temporaryDirectory, { recursive: true, force: true }).catch(
    (error) => {
      console.warn(
        `Could not fully remove ${temporaryDirectory}: ${error.code ?? error.message}`
      );
    }
  );
}
