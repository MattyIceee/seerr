import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksInitial1900000000000 implements MigrationInterface {
  name = 'BooksInitial1900000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "media" ALTER COLUMN "tmdbId" DROP NOT NULL`
    );
    await queryRunner.query(`ALTER TABLE "media" ADD "hardcoverId" integer`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_media_hardcover" ON "media" ("hardcoverId", "mediaType") WHERE "hardcoverId" IS NOT NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "media" ADD CONSTRAINT "CHK_media_identity" CHECK ("tmdbId" IS NOT NULL OR "hardcoverId" IS NOT NULL)`
    );

    await queryRunner.query(
      `ALTER TABLE "watchlist" ALTER COLUMN "tmdbId" DROP NOT NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "watchlist" ADD "hardcoverId" integer`
    );
    await queryRunner.query(
      `ALTER TABLE "watchlist" ADD CONSTRAINT "CHK_watchlist_identity" CHECK ("tmdbId" IS NOT NULL OR "hardcoverId" IS NOT NULL)`
    );

    await queryRunner.query(
      `ALTER TABLE "blocklist" ALTER COLUMN "tmdbId" DROP NOT NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "blocklist" ADD "hardcoverId" integer`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_blocklist_hardcover" ON "blocklist" ("hardcoverId", "mediaType") WHERE "hardcoverId" IS NOT NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "blocklist" ADD CONSTRAINT "CHK_blocklist_identity" CHECK ("tmdbId" IS NOT NULL OR "hardcoverId" IS NOT NULL)`
    );

    await queryRunner.query(
      `ALTER TABLE "user" ADD "permissionsExt" integer NOT NULL DEFAULT '0'`
    );
    await queryRunner.query(`ALTER TABLE "user" ADD "bookQuotaLimit" integer`);
    await queryRunner.query(`ALTER TABLE "user" ADD "bookQuotaDays" integer`);

    await queryRunner.query(
      `CREATE TABLE "edition" ("id" SERIAL NOT NULL, "mediaId" integer NOT NULL, "hardcoverEditionId" integer NOT NULL, "format" character varying NOT NULL, "status" integer NOT NULL DEFAULT '1', "externalServiceId" integer, "serviceId" integer, "ratingKey" character varying, "kavitaSeriesId" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_059549460a1473d4477f2f041ff" PRIMARY KEY ("id"), CONSTRAINT "UQ_9e3f5e593342b286a4bc475a4e4" UNIQUE ("mediaId", "hardcoverEditionId"), CONSTRAINT "FK_9fb2d817e0ba4f010c3377e1642" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2348434cd59c11004ab029422" ON "edition" ("hardcoverEditionId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9fb2d817e0ba4f010c3377e164" ON "edition" ("mediaId")`
    );

    await queryRunner.query(
      `CREATE TABLE "edition_request" ("id" SERIAL NOT NULL, "requestId" integer NOT NULL, "format" character varying NOT NULL, "hardcoverEditionId" integer, "status" integer NOT NULL DEFAULT '1', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_eae3d55064b5ad573a9588ede8c" PRIMARY KEY ("id"), CONSTRAINT "FK_83b5a092c1923278742627fb800" FOREIGN KEY ("requestId") REFERENCES "media_request"("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_83b5a092c1923278742627fb80" ON "edition_request" ("requestId")`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "edition_request"`);
    await queryRunner.query(`DROP TABLE "edition"`);

    await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "bookQuotaDays"`);
    await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "bookQuotaLimit"`);
    await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "permissionsExt"`);

    await queryRunner.query(
      `ALTER TABLE "blocklist" DROP CONSTRAINT "CHK_blocklist_identity"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_blocklist_hardcover"`);
    await queryRunner.query(
      `ALTER TABLE "blocklist" DROP COLUMN "hardcoverId"`
    );
    await queryRunner.query(
      `ALTER TABLE "blocklist" ALTER COLUMN "tmdbId" SET NOT NULL`
    );

    await queryRunner.query(
      `ALTER TABLE "watchlist" DROP CONSTRAINT "CHK_watchlist_identity"`
    );
    await queryRunner.query(
      `ALTER TABLE "watchlist" DROP COLUMN "hardcoverId"`
    );
    await queryRunner.query(
      `ALTER TABLE "watchlist" ALTER COLUMN "tmdbId" SET NOT NULL`
    );

    await queryRunner.query(
      `ALTER TABLE "media" DROP CONSTRAINT "CHK_media_identity"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_media_hardcover"`);
    await queryRunner.query(`ALTER TABLE "media" DROP COLUMN "hardcoverId"`);
    await queryRunner.query(
      `ALTER TABLE "media" ALTER COLUMN "tmdbId" SET NOT NULL`
    );
  }
}
