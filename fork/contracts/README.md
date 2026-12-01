# API contracts

Copies of the external contracts the fork's clients are written against, and the tests that keep the clients
honest.

| File | What | Checked by |
| --- | --- | --- |
| `scriptorium.openapi.json` | scriptorium's committed OpenAPI file | `server/books/contracts/scriptorium.contract.test.ts` |
| `nabus.md` | the nabus API as the client uses it | `server/books/contracts/nabus.contract.test.ts` |

The route coverage test (`server/books/contracts/routes.contract.test.ts`) checks the fork's own API against
`seerr-api.yml`.

## Refreshing the scriptorium copy

1. In the scriptorium repository, regenerate and commit `openapi.json` there.
2. Copy that file over `fork/contracts/scriptorium.openapi.json` without editing it.
3. Run `pnpm test server/books/contracts`.
4. Fix what it reports. A difference between the client's declared types and the contract is either a client
   bug (fix `server/books/api/scriptorium.ts`) or a contract change the client must follow. Differences that
   are known and not yet fixed are listed with their reason in `KNOWN_DRIFT` in the test. The test also fails
   when a listed difference no longer exists, so remove entries as they are fixed.

The scriptorium file contains no personal data. Check that before copying a new version.

## Updating the nabus contract

Edit the table and the `contract` block in `nabus.md` together with `server/books/api/nabus.ts`. The test
compares the block with the types and the requests the client sends, so a change on one side fails until the
other side matches.
