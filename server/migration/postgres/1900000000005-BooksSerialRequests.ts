import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork): `media.externalSource` / `externalId` and `serial_request`. */
export class BooksSerialRequests1900000000005 implements MigrationInterface {
  name = 'BooksSerialRequests1900000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "serial_request" ("id" SERIAL NOT NULL, "unitKind" character varying, "fromUnit" character varying, "toUnit" character varying, "extraUnits" text NOT NULL DEFAULT '[]', "followFuture" boolean NOT NULL DEFAULT false, "isLoose" boolean NOT NULL DEFAULT false, "tradeCvIssueId" integer, "thothRequestId" integer, "thothSeriesId" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "requestId" integer NOT NULL, CONSTRAINT "PK_ba3869643850ccab15ecaf350c0" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_210dd783ea81f382c4e65702cf" ON "serial_request" ("requestId") `
    );
    await queryRunner.query(
      `ALTER TABLE "media" ADD "externalSource" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "media" ADD "externalId" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "media" DROP CONSTRAINT "CHK_media_identity"`
    );
    await queryRunner.query(
      `ALTER TABLE "media" ADD CONSTRAINT "CHK_media_identity" CHECK ("tmdbId" IS NOT NULL OR "hardcoverId" IS NOT NULL OR "externalId" IS NOT NULL)`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_media_external" ON "media" ("externalSource", "externalId") WHERE "externalId" IS NOT NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD CONSTRAINT "FK_210dd783ea81f382c4e65702cf6" FOREIGN KEY ("requestId") REFERENCES "media_request"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP CONSTRAINT "FK_210dd783ea81f382c4e65702cf6"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_media_external"`);
    await queryRunner.query(
      `DELETE FROM "media" WHERE "tmdbId" IS NULL AND "hardcoverId" IS NULL`
    );
    await queryRunner.query(
      `ALTER TABLE "media" DROP CONSTRAINT "CHK_media_identity"`
    );
    await queryRunner.query(
      `ALTER TABLE "media" ADD CONSTRAINT "CHK_media_identity" CHECK ("tmdbId" IS NOT NULL OR "hardcoverId" IS NOT NULL)`
    );
    await queryRunner.query(`ALTER TABLE "media" DROP COLUMN "externalId"`);
    await queryRunner.query(`ALTER TABLE "media" DROP COLUMN "externalSource"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_210dd783ea81f382c4e65702cf"`
    );
    await queryRunner.query(`DROP TABLE "serial_request"`);
  }
}
