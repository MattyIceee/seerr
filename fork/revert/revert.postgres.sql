BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "migrations"
    WHERE "name" LIKE '%Books%'
      AND "timestamp" >= 1900000000000
  ) THEN
    RAISE EXCEPTION 'Refusing to revert: no Books fork migration is recorded';
  END IF;
END
$$;

DELETE FROM "edition_request";
DELETE FROM "edition";

DELETE FROM "issue_comment"
WHERE "issueId" IN (
  SELECT "issue"."id"
  FROM "issue"
  INNER JOIN "media" ON "media"."id" = "issue"."mediaId"
  WHERE "media"."mediaType" = 'book'
);

DELETE FROM "issue"
WHERE "mediaId" IN (
  SELECT "id" FROM "media" WHERE "mediaType" = 'book'
);

DELETE FROM "season_request"
WHERE "requestId" IN (
  SELECT "media_request"."id"
  FROM "media_request"
  INNER JOIN "media" ON "media"."id" = "media_request"."mediaId"
  WHERE "media"."mediaType" = 'book'
);

DELETE FROM "media_request"
WHERE "mediaId" IN (
  SELECT "id" FROM "media" WHERE "mediaType" = 'book'
);

DELETE FROM "watchlist"
WHERE "mediaType" = 'book'
  OR "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" = 'book');

DELETE FROM "blocklist"
WHERE "mediaType" = 'book'
  OR "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" = 'book');

DELETE FROM "season"
WHERE "mediaId" IN (SELECT "id" FROM "media" WHERE "mediaType" = 'book');

DELETE FROM "media" WHERE "mediaType" = 'book';

-- Fork Discover sliders: BOOK_LIST (22), BOOK_GENRES (23), MANGA_LIST (24) and COMIC_LIST (25).
DELETE FROM "discover_slider" WHERE "type" IN (22, 23, 24, 25);

-- Dropping these tables also removes everything later fork migrations added to
-- them (the edition.hardcoverEditionId nullability, the partial unique index
-- IDX_edition_media_book_level_format and edition_request.asin). Rows with a
-- NULL hardcoverEditionId were deleted above, so no NOT NULL restore is needed.
DROP TABLE "edition_request";
DROP TABLE "edition";

ALTER TABLE "media" DROP CONSTRAINT "CHK_media_identity";
ALTER TABLE "watchlist" DROP CONSTRAINT "CHK_watchlist_identity";
ALTER TABLE "blocklist" DROP CONSTRAINT "CHK_blocklist_identity";
DROP INDEX "public"."IDX_media_hardcover";
DROP INDEX "public"."IDX_blocklist_hardcover";

ALTER TABLE "media" DROP COLUMN "hardcoverId";
ALTER TABLE "watchlist" DROP COLUMN "hardcoverId";
ALTER TABLE "blocklist" DROP COLUMN "hardcoverId";
ALTER TABLE "user" DROP COLUMN "permissionsExt";
ALTER TABLE "user" DROP COLUMN "bookQuotaLimit";
ALTER TABLE "user" DROP COLUMN "bookQuotaDays";

ALTER TABLE "media" ALTER COLUMN "tmdbId" SET NOT NULL;
ALTER TABLE "watchlist" ALTER COLUMN "tmdbId" SET NOT NULL;
ALTER TABLE "blocklist" ALTER COLUMN "tmdbId" SET NOT NULL;

DELETE FROM "migrations"
WHERE "name" LIKE '%Books%'
  AND "timestamp" >= 1900000000000;

COMMIT;
