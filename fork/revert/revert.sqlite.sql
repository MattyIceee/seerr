CREATE TEMP TABLE "books_revert_guard" (
  "present" integer NOT NULL CHECK ("present" = 1)
);

INSERT INTO "temp"."books_revert_guard" ("present")
SELECT CASE
  WHEN EXISTS (
    SELECT 1
    FROM "migrations"
    WHERE "name" LIKE '%Books%'
      AND "timestamp" >= 1900000000000
  ) THEN 1
  ELSE 0
END;

DROP TABLE "temp"."books_revert_guard";

PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

DELETE FROM "edition_request";
DELETE FROM "edition";

DELETE FROM "issue_comment"
WHERE "issueId" IN (
  SELECT "issue"."id"
  FROM "issue"
  INNER JOIN "media" ON "media"."id" = "issue"."mediaId"
  WHERE "media"."mediaType" IN ('book', 'manga', 'comic')
);

DELETE FROM "issue"
WHERE "mediaId" IN (
  SELECT "id" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic')
);

DELETE FROM "season_request"
WHERE "requestId" IN (
  SELECT "media_request"."id"
  FROM "media_request"
  INNER JOIN "media" ON "media"."id" = "media_request"."mediaId"
  WHERE "media"."mediaType" IN ('book', 'manga', 'comic')
);

DELETE FROM "media_request"
WHERE "mediaId" IN (
  SELECT "id" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic')
);

DELETE FROM "watchlist"
WHERE "mediaType" IN ('book', 'manga', 'comic')
  OR "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic'));

DELETE FROM "blocklist"
WHERE "mediaType" IN ('book', 'manga', 'comic')
  OR "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic'));

DELETE FROM "season"
WHERE "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic'));

DELETE FROM "media" WHERE "mediaType" IN ('book', 'manga', 'comic');

-- Fork Discover sliders: BOOK_LIST (22), BOOK_GENRES (23), MANGA_LIST (24) and COMIC_LIST (25).
DELETE FROM "discover_slider" WHERE "type" IN (22, 23, 24, 25);

-- Dropping these tables also removes everything later fork migrations added to
-- them (the edition.hardcoverEditionId nullability, the partial unique index
-- IDX_edition_media_book_level_format and edition_request.asin). Rows with a
-- NULL hardcoverEditionId were deleted above, so no NOT NULL restore is needed.
DROP TABLE "media_unit";
DROP TABLE "serial_request";
DROP TABLE "edition_request";
DROP TABLE "edition";

DROP INDEX "IDX_blocklist_hardcover";

ALTER TABLE "user" DROP COLUMN "bookQuotaDays";
ALTER TABLE "user" DROP COLUMN "bookQuotaLimit";
ALTER TABLE "user" DROP COLUMN "permissionsExt";

CREATE TABLE "temporary_blocklist" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "mediaType" varchar NOT NULL, "title" varchar, "tmdbId" integer NOT NULL, "blocklistedTags" varchar, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "userId" integer, "mediaId" integer, CONSTRAINT "REL_62b7ade94540f9f8d8bede54b9" UNIQUE ("mediaId"), CONSTRAINT "UQ_81504e02db89b4c1e3152729fa6" UNIQUE ("tmdbId", "mediaType"), CONSTRAINT "FK_5c8af2d0e83b3be6d250eccc19d" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT "FK_356721a49f145aa439c16e6b999" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION);
INSERT INTO "temporary_blocklist" ("id", "mediaType", "title", "tmdbId", "blocklistedTags", "createdAt", "userId", "mediaId") SELECT "id", "mediaType", "title", "tmdbId", "blocklistedTags", "createdAt", "userId", "mediaId" FROM "blocklist";
DROP TABLE "blocklist";
ALTER TABLE "temporary_blocklist" RENAME TO "blocklist";
CREATE INDEX "IDX_356721a49f145aa439c16e6b99" ON "blocklist" ("userId");
CREATE INDEX "IDX_09b94c932e84635c5461f3c0a9" ON "blocklist" ("tmdbId");

CREATE TABLE "temporary_watchlist" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "ratingKey" varchar NOT NULL, "mediaType" varchar NOT NULL, "title" varchar NOT NULL, "tmdbId" integer NOT NULL, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "requestedById" integer, "mediaId" integer, CONSTRAINT "UNIQUE_USER_DB" UNIQUE ("tmdbId", "mediaType", "requestedById"), CONSTRAINT "FK_6641da8d831b93dfcb429f8b8bc" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT "FK_ae34e6b153a90672eb9dc4857d7" FOREIGN KEY ("requestedById") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION);
INSERT INTO "temporary_watchlist" ("id", "ratingKey", "mediaType", "title", "tmdbId", "createdAt", "updatedAt", "requestedById", "mediaId") SELECT "id", "ratingKey", "mediaType", "title", "tmdbId", "createdAt", "updatedAt", "requestedById", "mediaId" FROM "watchlist";
DROP TABLE "watchlist";
ALTER TABLE "temporary_watchlist" RENAME TO "watchlist";
CREATE INDEX "IDX_939f205946256cc0d2a1ac51a8" ON "watchlist" ("tmdbId");
CREATE INDEX "IDX_ae34e6b153a90672eb9dc4857d" ON "watchlist" ("requestedById");
CREATE INDEX "IDX_6641da8d831b93dfcb429f8b8b" ON "watchlist" ("mediaId");

CREATE TABLE "temporary_media" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "mediaType" varchar NOT NULL, "tmdbId" integer NOT NULL, "tvdbId" integer, "imdbId" varchar, "status" integer NOT NULL DEFAULT (1), "status4k" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "lastSeasonChange" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "mediaAddedAt" datetime DEFAULT (CURRENT_TIMESTAMP), "serviceId" integer, "serviceId4k" integer, "externalServiceId" integer, "externalServiceId4k" integer, "externalServiceSlug" varchar, "externalServiceSlug4k" varchar, "ratingKey" varchar, "ratingKey4k" varchar, "jellyfinMediaId" varchar, "jellyfinMediaId4k" varchar, CONSTRAINT "UQ_41a289eb1fa489c1bc6f38d9c3c" UNIQUE ("tvdbId"));
INSERT INTO "temporary_media" ("id", "mediaType", "tmdbId", "tvdbId", "imdbId", "status", "status4k", "createdAt", "updatedAt", "lastSeasonChange", "mediaAddedAt", "serviceId", "serviceId4k", "externalServiceId", "externalServiceId4k", "externalServiceSlug", "externalServiceSlug4k", "ratingKey", "ratingKey4k", "jellyfinMediaId", "jellyfinMediaId4k") SELECT "id", "mediaType", "tmdbId", "tvdbId", "imdbId", "status", "status4k", "createdAt", "updatedAt", "lastSeasonChange", "mediaAddedAt", "serviceId", "serviceId4k", "externalServiceId", "externalServiceId4k", "externalServiceSlug", "externalServiceSlug4k", "ratingKey", "ratingKey4k", "jellyfinMediaId", "jellyfinMediaId4k" FROM "media";
DROP TABLE "media";
ALTER TABLE "temporary_media" RENAME TO "media";
CREATE INDEX "IDX_7157aad07c73f6a6ae3bbd5ef5" ON "media" ("tmdbId");
CREATE INDEX "IDX_41a289eb1fa489c1bc6f38d9c3" ON "media" ("tvdbId");
CREATE INDEX "IDX_7ff2d11f6a83cb52386eaebe74" ON "media" ("imdbId");
CREATE INDEX "IDX_c730c2d67f271a372c39a07b7e" ON "media" ("status");
CREATE INDEX "IDX_5d6218de4f547909391a5c1347" ON "media" ("status4k");
CREATE INDEX "IDX_f8233358694d1677a67899b90a" ON "media" ("tmdbId", "mediaType");

DELETE FROM "migrations"
WHERE "name" LIKE '%Books%'
  AND "timestamp" >= 1900000000000;

COMMIT;
PRAGMA foreign_keys = ON;
