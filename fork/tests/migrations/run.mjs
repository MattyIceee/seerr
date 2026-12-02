import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import sqlite3 from 'sqlite3';
import { DataSource } from 'typeorm';

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const postgresUrl = process.env.TEST_POSTGRES_URL;
const seededTables = [
  'user',
  'media',
  'season',
  'media_request',
  'watchlist',
  'blocklist',
];
const requiredIndexes = ['IDX_media_hardcover', 'IDX_blocklist_hardcover'];
const requiredChecks = [
  'CHK_media_identity',
  'CHK_watchlist_identity',
  'CHK_blocklist_identity',
];
const requiredUniqueConstraints = [
  'UQ_41a289eb1fa489c1bc6f38d9c3c',
  'UNIQUE_USER_DB',
  'REL_62b7ade94540f9f8d8bede54b9',
  'UQ_81504e02db89b4c1e3152729fa6',
  'UQ_e12875dfb3b1d92d7d7c5377e22',
  'UQ_9e3f5e593342b286a4bc475a4e4',
];
const mediaForeignKeyTables = [
  'media_request',
  'season',
  'watchlist',
  'blocklist',
  'issue',
];

if (!postgresUrl) {
  throw new Error('TEST_POSTGRES_URL is required');
}

const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const migrationFiles = async () => {
  const files = [];
  for (const database of ['postgres', 'sqlite']) {
    const directory = join(root, 'dist', 'migration', database);
    for (const file of await readdir(directory)) {
      if (file.endsWith('.js')) {
        files.push({ database, path: join(directory, file), file });
      }
    }
  }
  return files;
};

const migrationTimestamp = (migration) => {
  const match = /(\d{13})-[^/\\]+\.js$/.exec(migration);
  assert.ok(match, `invalid migration filename ${migration}`);
  return Number(match[1]);
};

const migrationsFor = async (database, forkOnly = false) => {
  const files = await migrationFiles();
  return files
    .filter((migration) => migration.database === database)
    .filter((migration) => {
      const isFork = Number(migration.file.slice(0, 13)) >= 1900000000000;
      return forkOnly ? isFork : true;
    })
    .map((migration) => migration.path)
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

const selectPostgres = async (table, columns) => {
  const columnList = columns.map(quote).join(', ');
  return queryPostgres(
    `SELECT ${columnList} FROM ${quote(table)} ORDER BY "id"`
  );
};

const selectSqlite = async (databaseFile, table, columns) => {
  const columnList = columns.map(quote).join(', ');
  return querySqlite(
    databaseFile,
    `SELECT ${columnList} FROM ${quote(table)} ORDER BY "id"`
  );
};

const snapshotPostgres = async () => {
  const snapshot = {};
  for (const table of seededTables) {
    const columns = await postgresColumns(table);
    snapshot[table] = {
      columns,
      rows: await selectPostgres(table, columns),
    };
  }
  return snapshot;
};

const snapshotSqlite = async (databaseFile) => {
  const snapshot = {};
  for (const table of seededTables) {
    const columns = await sqliteColumns(databaseFile, table);
    snapshot[table] = {
      columns,
      rows: await selectSqlite(databaseFile, table, columns),
    };
  }
  return snapshot;
};

const seedPostgres = async () => {
  const client = await openPostgres();
  try {
    await client.query(
      await readFile(join(root, 'fork/tests/migrations/seed.sql'), 'utf8')
    );
  } finally {
    await client.end();
  }
};

const seedSqlite = async (databaseFile) => {
  const client = openSqlite(databaseFile);
  try {
    await client.exec(
      await readFile(join(root, 'fork/tests/migrations/seed.sql'), 'utf8')
    );
  } finally {
    await closeSqlite(client);
  }
};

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
  const url = new URL(postgresUrl);
  const command = process.env.TEST_POSTGRES_CONTAINER
    ? [
        'exec',
        process.env.TEST_POSTGRES_CONTAINER,
        'pg_dump',
        '-U',
        decodeURIComponent(url.username),
        '-d',
        decodeURIComponent(url.pathname.slice(1)),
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

const assertSchemasEqual = (database, expected, actual) => {
  const expectedStatements = canonicalSql(expected);
  const actualStatements = canonicalSql(actual);
  assert.deepEqual(
    actualStatements,
    expectedStatements,
    `${database} down schema differs`
  );
};

const postgresIndexes = async () => {
  const rows = await queryPostgres(
    `SELECT "indexname", "indexdef" FROM "pg_indexes" WHERE "schemaname" = 'public'`
  );
  return rows;
};

const sqliteIndexes = async (databaseFile) => {
  const rows = await querySqlite(
    databaseFile,
    `SELECT "name", "sql" FROM "sqlite_master" WHERE "type" = 'index' AND "sql" IS NOT NULL`
  );
  return rows.map((row) => ({ indexname: row.name, indexdef: row.sql }));
};

const assertSchema = async (database, databaseFile, baselineIndexes = []) => {
  const columns =
    database === 'postgres'
      ? Object.fromEntries(
          (
            await queryPostgres(
              `SELECT "column_name", "is_nullable", "column_default"
               FROM "information_schema"."columns"
               WHERE "table_schema" = 'public' AND "table_name" = 'media'`
            )
          ).map((row) => [row.column_name, row])
        )
      : Object.fromEntries(
          (await querySqlite(databaseFile, 'PRAGMA table_info("media")')).map(
            (row) => [
              row.name,
              {
                is_nullable: row.notnull ? 'NO' : 'YES',
                column_default: row.dflt_value,
              },
            ]
          )
        );
  assert.equal(columns.tmdbId.is_nullable, 'YES');
  assert.equal(columns.hardcoverId.is_nullable, 'YES');

  const userColumns =
    database === 'postgres'
      ? (
          await queryPostgres(
            `SELECT "column_name", "is_nullable", "column_default"
             FROM "information_schema"."columns"
             WHERE "table_schema" = 'public' AND "table_name" = 'user'
               AND "column_name" = ANY($1)`,
            [['permissionsExt', 'bookQuotaLimit', 'bookQuotaDays']]
          )
        ).reduce((result, row) => ({ ...result, [row.column_name]: row }), {})
      : Object.fromEntries(
          (await querySqlite(databaseFile, 'PRAGMA table_info("user")'))
            .filter((row) =>
              ['permissionsExt', 'bookQuotaLimit', 'bookQuotaDays'].includes(
                row.name
              )
            )
            .map((row) => [
              row.name,
              {
                is_nullable: row.notnull ? 'NO' : 'YES',
                column_default: row.dflt_value,
              },
            ])
        );
  assert.equal(userColumns.permissionsExt.is_nullable, 'NO');
  assert.equal(
    String(userColumns.permissionsExt.column_default).replace(/\D/g, ''),
    '0'
  );
  assert.equal(userColumns.bookQuotaLimit.is_nullable, 'YES');
  assert.equal(userColumns.bookQuotaDays.is_nullable, 'YES');

  const indexes =
    database === 'postgres'
      ? await postgresIndexes()
      : await sqliteIndexes(databaseFile);
  const indexNames = new Set(indexes.map((index) => index.indexname));
  for (const index of baselineIndexes) {
    assert.ok(indexNames.has(index), `missing upstream index ${index}`);
  }
  for (const index of requiredIndexes) {
    const definition = indexes.find(
      (candidate) => candidate.indexname === index
    );
    assert.ok(definition, `missing index ${index}`);
    assert.match(definition.indexdef, /CREATE UNIQUE INDEX/i);
    assert.match(definition.indexdef, /WHERE/i);
  }

  const constraintDefinitions =
    database === 'postgres'
      ? (
          await queryPostgres(
            `SELECT "conname" FROM "pg_constraint" WHERE "conname" = ANY($1)`,
            [requiredChecks]
          )
        ).map((row) => row.conname)
      : (
          await querySqlite(
            databaseFile,
            `SELECT "sql" FROM "sqlite_master" WHERE "sql" IS NOT NULL`
          )
        ).flatMap((row) =>
          requiredChecks.filter((name) => row.sql.includes(name))
        );
  for (const check of requiredChecks) {
    assert.ok(constraintDefinitions.includes(check), `missing check ${check}`);
  }

  if (database === 'postgres') {
    const uniqueConstraints = await queryPostgres(
      `SELECT "conname" FROM "pg_constraint"
       WHERE "conname" = ANY($1) AND "contype" = 'u'`,
      [requiredUniqueConstraints]
    );
    const uniqueNames = new Set(uniqueConstraints.map((row) => row.conname));
    for (const constraint of requiredUniqueConstraints) {
      assert.ok(
        uniqueNames.has(constraint),
        `missing unique constraint ${constraint}`
      );
    }

    const foreignKeys = await queryPostgres(
      `SELECT "conname", "confdeltype" FROM "pg_constraint"
       WHERE "conname" = ANY($1) AND "contype" = 'f' AND "convalidated"`,
      [
        [
          'FK_a1aa713f41c99e9d10c48da75a0',
          'FK_087099b39600be695591da9a49c',
          'FK_6641da8d831b93dfcb429f8b8bc',
          'FK_5c8af2d0e83b3be6d250eccc19d',
          'FK_276e20d053f3cff1645803c95d8',
        ],
      ]
    );
    assert.equal(foreignKeys.length, mediaForeignKeyTables.length);
    assert.ok(
      foreignKeys.every((foreignKey) => foreignKey.confdeltype === 'c')
    );
  } else {
    const tableDefinitions = await querySqlite(
      databaseFile,
      `SELECT "sql" FROM "sqlite_master"
       WHERE "type" = 'table' AND "name" IN ('media', 'watchlist', 'blocklist', 'user', 'edition')`
    );
    const uniqueDefinitions = tableDefinitions.map((row) => row.sql).join('\n');
    for (const constraint of requiredUniqueConstraints) {
      assert.match(
        uniqueDefinitions,
        new RegExp(`CONSTRAINT "${constraint}" UNIQUE`),
        `missing unique constraint ${constraint}`
      );
    }

    for (const table of mediaForeignKeyTables) {
      const foreignKeys = await querySqlite(
        databaseFile,
        `PRAGMA foreign_key_list(${quote(table)})`
      );
      assert.ok(
        foreignKeys.some(
          (foreignKey) =>
            foreignKey.from === 'mediaId' &&
            foreignKey.table === 'media' &&
            foreignKey.on_delete === 'CASCADE'
        ),
        `missing media foreign key on ${table}`
      );
    }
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
    assert.ok(exists, `missing table ${table}`);
  }
};

const execute = async (database, databaseFile, sql, parameters = []) => {
  if (database === 'postgres') {
    const rows = await queryPostgres(sql, parameters);
    return rows;
  }
  return querySqlite(databaseFile, sql, parameters);
};

const expectConstraintFailure = async (
  database,
  databaseFile,
  sql,
  constraint,
  parameters = []
) => {
  const sqliteMessages = {
    IDX_media_hardcover:
      /UNIQUE constraint failed: media\.hardcoverId, media\.mediaType/,
    UQ_9e3f5e593342b286a4bc475a4e4:
      /UNIQUE constraint failed: edition\.mediaId, edition\.hardcoverEditionId/,
  };
  await assert.rejects(
    () => execute(database, databaseFile, sql, parameters),
    (error) => {
      const expected =
        database === 'sqlite' && sqliteMessages[constraint]
          ? sqliteMessages[constraint]
          : new RegExp(constraint);
      assert.match(error.message, expected);
      return true;
    }
  );
};

const assertConstraints = async (database, databaseFile) => {
  const invalidMovie = `INSERT INTO "media" ("mediaType") VALUES ('movie')`;
  await expectConstraintFailure(
    database,
    databaseFile,
    invalidMovie,
    'CHK_media_identity'
  );
  await expectConstraintFailure(
    database,
    databaseFile,
    invalidMovie,
    'CHK_media_identity'
  );

  const [book] = await execute(
    database,
    databaseFile,
    `INSERT INTO "media" ("mediaType", "hardcoverId") VALUES ('book', 7001) RETURNING "id", "tmdbId", "hardcoverId"`
  );
  assert.equal(book.tmdbId, null);
  assert.equal(book.hardcoverId, 7001);
  await expectConstraintFailure(
    database,
    databaseFile,
    `INSERT INTO "media" ("mediaType", "hardcoverId") VALUES ('book', 7001)`,
    'IDX_media_hardcover'
  );

  const [edition] = await execute(
    database,
    databaseFile,
    `INSERT INTO "edition" ("mediaId", "hardcoverEditionId", "format") VALUES ($1, 8001, 'audiobook') RETURNING "id", "status", "createdAt", "updatedAt"`,
    [book.id]
  );
  assert.equal(edition.status, 1);
  assert.ok(edition.createdAt);
  assert.ok(edition.updatedAt);
  await expectConstraintFailure(
    database,
    databaseFile,
    `INSERT INTO "edition" ("mediaId", "hardcoverEditionId", "format") VALUES ($1, 8001, 'ebook')`,
    'UQ_9e3f5e593342b286a4bc475a4e4',
    [book.id]
  );

  const [request] = await execute(
    database,
    databaseFile,
    `INSERT INTO "media_request" ("status", "type", "mediaId", "requestedById") VALUES (1, 'book', $1, 1) RETURNING "id"`,
    [book.id]
  );
  const [editionRequest] = await execute(
    database,
    databaseFile,
    `INSERT INTO "edition_request" ("requestId", "format") VALUES ($1, 'ebook') RETURNING "status", "hardcoverEditionId"`,
    [request.id]
  );
  assert.equal(editionRequest.status, 1);
  assert.equal(editionRequest.hardcoverEditionId, null);

  await execute(
    database,
    databaseFile,
    `DELETE FROM "edition_request" WHERE "requestId" = $1`,
    [request.id]
  );
  await execute(
    database,
    databaseFile,
    `DELETE FROM "edition" WHERE "id" = $1`,
    [edition.id]
  );
  await execute(
    database,
    databaseFile,
    `DELETE FROM "media_request" WHERE "id" = $1`,
    [request.id]
  );
  await execute(database, databaseFile, `DELETE FROM "media" WHERE "id" = $1`, [
    book.id,
  ]);
};

const initializeSqliteMigrations = async (dataSource) => {
  await dataSource.query('PRAGMA foreign_keys = OFF');
};

const finishSqliteMigrations = async (dataSource) => {
  await dataSource.query('PRAGMA foreign_keys = ON');
  const violations = await dataSource.query('PRAGMA foreign_key_check');
  assert.deepEqual(violations, []);
};

const runFresh = async (database, databaseFile) => {
  if (database === 'postgres') {
    await resetPostgres();
  }
  const dataSource = createDataSource(database, {
    databaseFile,
    migrations: await migrationsFor(database),
  });
  await dataSource.initialize();
  try {
    if (database === 'sqlite') {
      await initializeSqliteMigrations(dataSource);
    }
    const applied = await dataSource.runMigrations({ transaction: 'all' });
    assert.deepEqual(
      applied
        .map((migration) => migration.name)
        .filter((name) => Number(name.slice(-13)) >= 1900000000000),
      await expectedForkMigrations(database)
    );
    await assertSchema(database, databaseFile);
  } finally {
    if (dataSource.isInitialized) {
      if (database === 'sqlite') {
        await finishSqliteMigrations(dataSource);
      }
      await dataSource.destroy();
    }
  }
  console.log(`PASS ${database}: fresh migrations`);
};

const runUpgrade = async (database, databaseFile) => {
  if (database === 'postgres') {
    await resetPostgres();
  }
  const upstream = createDataSource(database, {
    databaseFile,
    migrations: (await migrationsFor(database)).filter(
      (migration) => migrationTimestamp(migration) < 1900000000000
    ),
  });
  await upstream.initialize();
  try {
    if (database === 'sqlite') {
      await initializeSqliteMigrations(upstream);
    }
    await upstream.runMigrations({ transaction: 'all' });
  } finally {
    if (upstream.isInitialized) {
      if (database === 'sqlite') {
        await finishSqliteMigrations(upstream);
      }
      await upstream.destroy();
    }
  }

  if (database === 'postgres') {
    await seedPostgres();
  } else {
    await seedSqlite(databaseFile);
  }

  const before =
    database === 'postgres'
      ? await snapshotPostgres()
      : await snapshotSqlite(databaseFile);
  const baselineSchema =
    database === 'postgres' ? postgresDump() : await sqliteSchema(databaseFile);
  const baselineIndexes =
    database === 'postgres'
      ? await postgresIndexes()
      : await sqliteIndexes(databaseFile);
  const baselineIndexNames = baselineIndexes.map((index) => index.indexname);

  const fork = createDataSource(database, {
    databaseFile,
    migrations: await migrationsFor(database, true),
  });
  await fork.initialize();
  try {
    if (database === 'sqlite') {
      await initializeSqliteMigrations(fork);
    }
    const applied = await fork.runMigrations({ transaction: 'all' });
    assert.deepEqual(
      applied.map((migration) => migration.name),
      await expectedForkMigrations(database)
    );
    await assertSchema(database, databaseFile, baselineIndexNames);

    for (const table of seededTables) {
      const rows =
        database === 'postgres'
          ? await selectPostgres(table, before[table].columns)
          : await selectSqlite(databaseFile, table, before[table].columns);
      assert.deepEqual(
        rows,
        before[table].rows,
        `${database} ${table} rows changed`
      );
    }

    if (database === 'postgres') {
      const users = await queryPostgres(
        `SELECT "permissionsExt", "bookQuotaLimit", "bookQuotaDays" FROM "user" ORDER BY "id"`
      );
      assert.deepEqual(users, [
        { permissionsExt: 0, bookQuotaLimit: null, bookQuotaDays: null },
        { permissionsExt: 0, bookQuotaLimit: null, bookQuotaDays: null },
      ]);
    } else {
      const users = await querySqlite(
        databaseFile,
        `SELECT "permissionsExt", "bookQuotaLimit", "bookQuotaDays" FROM "user" ORDER BY "id"`
      );
      assert.deepEqual(users, [
        { permissionsExt: 0, bookQuotaLimit: null, bookQuotaDays: null },
        { permissionsExt: 0, bookQuotaLimit: null, bookQuotaDays: null },
      ]);
    }

    await assertConstraints(database, databaseFile);

    if (database === 'sqlite') {
      await fork.query('PRAGMA foreign_keys = OFF');
    }
    for (const _migration of await expectedForkMigrations(database)) {
      await fork.undoLastMigration({ transaction: 'all' });
    }
    const downSchema =
      database === 'postgres'
        ? postgresDump()
        : await sqliteSchema(databaseFile);
    assertSchemasEqual(database, baselineSchema, downSchema);
  } finally {
    if (fork.isInitialized) {
      if (database === 'sqlite') {
        await finishSqliteMigrations(fork);
      }
      await fork.destroy();
    }
  }
  console.log(
    `PASS ${database}: upgrade with data, constraints, and down schema`
  );
};

const temporaryDirectory = await mkdtemp(
  join(tmpdir(), 'seerr-books-migrations-')
);
try {
  const freshSqliteFile = join(temporaryDirectory, 'fresh.sqlite3');
  const upgradeSqliteFile = join(temporaryDirectory, 'upgrade.sqlite3');
  await runFresh('postgres');
  await runFresh('sqlite', freshSqliteFile);
  await runUpgrade('postgres');
  await runUpgrade('sqlite', upgradeSqliteFile);
  console.log('All migration checks passed.');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
