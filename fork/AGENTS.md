# AGENTS.md — Seerr books fork

This is a downstream fork of seerr-team/seerr that adds books (audiobooks and ebooks). Work happens on the
`books` branch, which tracks upstream release tags.

## Hard rules

- This repository is PUBLIC. Never commit planning documents, personal data, hostnames, credentials, or
  library listings.
- Additive changes only. Add files, columns, enum members, settings keys, routes. Never rename, retype, or
  remove anything upstream owns. The single exception is making `tmdbId` nullable.
- Put fork code in fork locations: `server/books/`, `server/entity/books/`, `src/components/Books/`,
  `src/pages/book/`, `server/serials/`, `server/entity/serials/` and `src/components/Serials/` (manga and comics),
  `src/pages/manga/`, `src/pages/comics/`, `fork/`. Edits to upstream files must be the smallest possible hook into fork code.
- Every new database migration ships for BOTH Postgres and SQLite, with timestamps of 1900000000000 or
  later, named `<timestamp>-Books<Description>.ts`.
- All book behavior sits behind the books switch (`booksEnabled()`). With books off, behavior must be
  identical to upstream.
- Never edit, delete, or rename existing files under `.github/`. Fork CI lives only in
  `.github/workflows/fork-books.yml`.
- **Every new or changed `/api/v1` route must be documented in `seerr-api.yml`** (path, method, request body,
  responses). Seerr runs `express-openapi-validator` in production, which answers undocumented routes with
  `404 not found` — unit tests call routes directly and will not catch a missing entry. New request fields on
  existing routes must be added to those routes' schemas too.

## Before you finish any task

Run `pnpm lint`, `pnpm typecheck`, and `pnpm test`. All must pass.

## Conventions

- Follow the surrounding upstream code style; do not reformat files you did not need to change.
- New UI strings go in `src/i18n/locale/en.json` under `components.Books.*` (or the existing namespace of
  the component you are extending).
- Unit tests use Node's built-in test runner, next to the code as `*.test.ts`, like upstream's.
- Stay inside your task's scope. Report follow-ups in your handoff instead of doing them.
