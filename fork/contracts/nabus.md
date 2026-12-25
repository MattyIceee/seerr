# nabus contract

The nabus HTTP API as the fork's client (`server/books/api/nabus.ts`) uses it. nabus does not publish an
OpenAPI file yet, so this document is the contract. When nabus publishes one, copy it to
`fork/contracts/nabus.openapi.json` and switch the nabus contract test to the same comparison the
scriptorium contract test uses.

All calls are made against `/api/v1` and carry the `X-Api-Key` header.

| Call | Client method | Use |
| --- | --- | --- |
| `GET /system/status` | `getSystemStatus` | connection test |
| `GET /rootfolders` | `getRootFolders` | settings dropdown |
| `GET /profiles` | `getProfiles` | settings dropdown; profiles carry their format |
| `POST /requests` | `addRequest` | dispatch one edition; `seerrRequestId` is the idempotency key; audiobooks may include `asin` |
| `DELETE /requests/{id}` | `cancelRequest` | cancel a dispatched request |
| `GET /queue` | `getQueue` | download progress; match by `externalId`, or by `asin`/`hardcoverBookId` when `externalId` is null |

The block below is read by `server/books/contracts/nabus.contract.test.ts`. Types are written the way the
client declares them: `string`, `number`, `boolean`, string literals, `|` for unions and `[]` for arrays.

```json contract
{
  "endpoints": [
    { "method": "GET", "path": "/system/status", "client": "getSystemStatus", "response": "NabusSystemStatus" },
    { "method": "GET", "path": "/rootfolders", "client": "getRootFolders", "response": "NabusRootFolder[]" },
    { "method": "GET", "path": "/profiles", "client": "getProfiles", "response": "NabusProfile[]" },
    { "method": "POST", "path": "/requests", "client": "addRequest", "request": "NabusRequestOptions", "response": "NabusRequest" },
    { "method": "DELETE", "path": "/requests/{id}", "client": "cancelRequest" },
    { "method": "GET", "path": "/queue", "client": "getQueue", "response": "NabusQueueItem[]" },
    { "method": "GET", "path": "/library/audiobooks", "client": "getLibraryAudiobooks", "response": "NabusLibraryAudiobook[]" }
  ],
  "types": {
    "NabusSystemStatus": { "version": "string", "healthy": "boolean" },
    "NabusRootFolder": { "id": "number", "path": "string" },
    "NabusProfile": { "id": "number", "name": "string", "format": "'audiobook'|'ebook'" },
    "NabusRequest": { "id": "number", "status": "string" },
    "NabusRequestOptions": {
      "hardcoverBookId": "number",
      "hardcoverEditionId?": "null|number",
      "asin?": "null|string",
      "format": "'audiobook'|'ebook'",
      "rootFolder": "string",
      "profileId": "number",
      "seerrRequestId": "number"
    },
    "NabusQueueItem": {
      "externalId": "null|number",
      "asin?": "null|string",
      "hardcoverBookId?": "null|number",
      "size": "number",
      "sizeLeft": "number",
      "status": "string",
      "timeLeft": "string|null",
      "estimatedCompletionTime": "string|null",
      "title": "string",
      "downloadId": "string|null"
    },
    "NabusLibraryAudiobook": {
      "hardcoverBookId": "number",
      "hardcoverEditionId": "null|number",
      "asin": "string",
      "path": "string"
    }
  }
}
```
