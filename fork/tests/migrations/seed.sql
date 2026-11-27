INSERT INTO "user" ("id", "email", "username", "userType", "permissions", "avatar", "movieQuotaLimit", "movieQuotaDays", "tvQuotaLimit", "tvQuotaDays", "createdAt", "updatedAt") VALUES
  (1, 'ada@example.test', 'Ada Example', 1, 2, '/images/avatar-1.png', 5, 7, 3, 14, '2026-01-01 10:00:00+00:00', '2026-01-02 10:00:00+00:00'),
  (2, 'brunke@example.test', 'Brunke Fictional', 1, 0, '/images/avatar-2.png', NULL, NULL, NULL, NULL, '2026-01-03 10:00:00+00:00', '2026-01-04 10:00:00+00:00');

INSERT INTO "media" ("id", "mediaType", "tmdbId", "tvdbId", "imdbId", "status", "status4k", "createdAt", "updatedAt", "lastSeasonChange", "mediaAddedAt", "serviceId", "serviceId4k", "externalServiceId", "externalServiceId4k", "externalServiceSlug", "externalServiceSlug4k", "ratingKey", "ratingKey4k", "jellyfinMediaId", "jellyfinMediaId4k") VALUES
  (101, 'movie', 10001, 20001, 'tt0000101', 1, 1, '2026-01-05 10:00:00+00:00', '2026-01-06 10:00:00+00:00', '2026-01-05 10:00:00+00:00', '2026-01-07 10:00:00+00:00', 11, 12, 30001, 30002, 'example-movie', 'example-movie-4k', '40001', '40002', 'example-jellyfin-1', 'example-jellyfin-2'),
  (102, 'tv', 10002, 20002, 'tt0000102', 1, 1, '2026-01-08 10:00:00+00:00', '2026-01-09 10:00:00+00:00', '2026-01-08 10:00:00+00:00', NULL, 21, 22, 30003, 30004, 'example-series', 'example-series-4k', '40003', '40004', 'example-jellyfin-3', 'example-jellyfin-4');

INSERT INTO "season" ("id", "seasonNumber", "status", "status4k", "createdAt", "updatedAt", "mediaId") VALUES
  (201, 1, 1, 1, '2026-01-08 10:00:00+00:00', '2026-01-09 10:00:00+00:00', 102),
  (202, 2, 1, 1, '2026-01-08 10:00:00+00:00', '2026-01-09 10:00:00+00:00', 102);

INSERT INTO "media_request" ("id", "status", "createdAt", "updatedAt", "type", "mediaId", "requestedById", "modifiedById", "is4k", "serverId", "profileId", "rootFolder", "languageProfileId", "tags", "isAutoRequest", "ignoreQuota") VALUES
  (301, 1, '2026-01-10 10:00:00+00:00', '2026-01-11 10:00:00+00:00', 'movie', 101, 1, 2, false, 11, 31, NULL, 41, '["example"]', false, false),
  (302, 1, '2026-01-12 10:00:00+00:00', '2026-01-13 10:00:00+00:00', 'tv', 102, 2, 1, false, 21, 32, NULL, 42, '["example"]', false, false);

INSERT INTO "watchlist" ("id", "ratingKey", "mediaType", "title", "tmdbId", "createdAt", "updatedAt", "requestedById", "mediaId") VALUES
  (401, '50001', 'movie', 'Example Movie', 10001, '2026-01-14 10:00:00+00:00', '2026-01-15 10:00:00+00:00', 2, 101);

INSERT INTO "blocklist" ("id", "mediaType", "title", "tmdbId", "blocklistedTags", "createdAt", "userId", "mediaId") VALUES
  (501, 'tv', 'Example Series', 10002, 'example-tag', '2026-01-16 10:00:00+00:00', 1, 102);
