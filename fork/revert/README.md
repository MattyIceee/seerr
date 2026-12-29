# Revert the books fork

These scripts return a books-fork database to the upstream Seerr `v3.5.2` schema. Use them only with Seerr
stopped, after taking a fresh backup. They delete **all book data** and preserve movie, TV, user, request, and
other upstream data.

## Before you start

1. Stop Seerr and confirm no process is still writing to the database or settings file.
2. Take a fresh database backup. For Postgres, use `pg_dump`; for SQLite, use SQLite's backup command so any
   write-ahead log is included.
3. Keep the backup and `settings.json.books-backup` secure. They can contain credentials and personal data;
   never commit them to this public repository.
4. Check out the same fork revision that created the database. The scripts undo every fork migration (timestamps
   `1900000000000` and later); the round-trip test covers all of them.

## Postgres

Run these commands from the repository root, with `DATABASE_URL` pointing at the stopped Seerr database:

```sh
pg_dump --format=custom --file=seerr-before-books-revert.dump "$DATABASE_URL"
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file=fork/revert/revert.postgres.sql
```

The SQL is one transaction. It refuses to run unless a `Books` migration with timestamp `1900000000000` or
later is recorded. It also fails rather than substituting values if a surviving non-book row has a NULL
`tmdbId`; investigate that row and the backup before retrying.

## SQLite

Run these commands from the repository root, adjusting the database path if `CONFIG_DIRECTORY` is not the
current directory:

```sh
sqlite3 config/db/db.sqlite3 ".backup 'seerr-before-books-revert.sqlite3'"
sqlite3 -bail config/db/db.sqlite3 < fork/revert/revert.sqlite.sql
sqlite3 config/db/db.sqlite3 'PRAGMA foreign_key_check;'
```

`-bail` is required: it makes the SQLite client stop immediately when the fork-migration guard fails. The
script disables foreign keys on the connection before beginning its transaction, rebuilds the three affected
tables exactly as the fork migration's `down` does, commits, and re-enables foreign keys. `foreign_key_check`
must print no rows. Do not wrap the script in another transaction; SQLite ignores `PRAGMA foreign_keys`
inside one, which can cascade-delete unrelated rows while rebuilding `media`.

## Settings

With Seerr still stopped:

```sh
node fork/revert/revert-settings.mjs config/settings.json
```

The script copies the original file to `config/settings.json.books-backup`, then removes only the top-level
`books` key. Every other setting is retained. It refuses to overwrite an existing backup; move that backup to
a safe location before deliberately running the script again.

## Start upstream and verify

1. Start upstream Seerr `v3.5.2` or newer against the reverted database and the edited settings file.
2. Confirm `GET /api/v1/status` returns HTTP 200, the UI loads, and movie/TV requests, lists, and users are
   intact.
3. Confirm there are no book media, editions, book requests, book watchlist/blocklist entries, or book issues.

If verification fails, stop Seerr and restore the database backup and original settings file.

## What is removed and retained

Removed: book media, editions (including book-level editions with no Hardcover edition id), edition requests, book media requests and their dependents, book watchlist and
blocklist entries, book issues and comments, the book list and book genre Discover sliders, the `edition`/`edition_request` tables (and with them the partial unique index and the `asin` column added by later fork migrations), Hardcover columns and
constraints, book user permission/quota columns, every recorded `Books` fork migration, and the top-level `books`
settings key.

Retained: all upstream tables and columns, migration history before the fork's timestamp band, users, movie
and TV media, seasons, requests, watchlists, blocklists, issues, and every non-book setting.

## Test the round trip

```sh
bash fork/tests/revert/run.sh
```

The test requires Docker and uses only throwaway local SQLite files and Postgres containers/databases. It runs
both database round trips, checks the non-fork guard and empty-book case, verifies the settings backup rule,
and starts the published upstream `v3.5.2` image against each reverted database.
