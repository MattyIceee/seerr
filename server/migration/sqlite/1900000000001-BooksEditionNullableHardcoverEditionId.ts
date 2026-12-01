import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksEditionNullableHardcoverEditionId1900000000001
  implements MigrationInterface
{
  name = 'BooksEditionNullableHardcoverEditionId1900000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`PRAGMA foreign_keys = OFF`);

    await queryRunner.query(
      `CREATE TABLE "temporary_edition" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "mediaId" integer NOT NULL, "hardcoverEditionId" integer, "format" varchar NOT NULL, "status" integer NOT NULL DEFAULT (1), "externalServiceId" integer, "serviceId" integer, "ratingKey" varchar, "kavitaSeriesId" integer, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), CONSTRAINT "UQ_9e3f5e593342b286a4bc475a4e4" UNIQUE ("mediaId", "hardcoverEditionId"), CONSTRAINT "FK_9fb2d817e0ba4f010c3377e1642" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `INSERT INTO "temporary_edition" ("id", "mediaId", "hardcoverEditionId", "format", "status", "externalServiceId", "serviceId", "ratingKey", "kavitaSeriesId", "createdAt", "updatedAt") SELECT "id", "mediaId", "hardcoverEditionId", "format", "status", "externalServiceId", "serviceId", "ratingKey", "kavitaSeriesId", "createdAt", "updatedAt" FROM "edition"`
    );
    await queryRunner.query(`DROP TABLE "edition"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_edition" RENAME TO "edition"`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2348434cd59c11004ab029422" ON "edition" ("hardcoverEditionId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9fb2d817e0ba4f010c3377e164" ON "edition" ("mediaId")`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_edition_media_book_level_format" ON "edition" ("mediaId", "format") WHERE "hardcoverEditionId" IS NULL`
    );

    await queryRunner.query(`PRAGMA foreign_keys = ON`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`PRAGMA foreign_keys = OFF`);

    await queryRunner.query(
      `DROP INDEX "IDX_edition_media_book_level_format"`
    );
    await queryRunner.query(
      `CREATE TABLE "temporary_edition" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "mediaId" integer NOT NULL, "hardcoverEditionId" integer NOT NULL, "format" varchar NOT NULL, "status" integer NOT NULL DEFAULT (1), "externalServiceId" integer, "serviceId" integer, "ratingKey" varchar, "kavitaSeriesId" integer, "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), CONSTRAINT "UQ_9e3f5e593342b286a4bc475a4e4" UNIQUE ("mediaId", "hardcoverEditionId"), CONSTRAINT "FK_9fb2d817e0ba4f010c3377e1642" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `INSERT INTO "temporary_edition" ("id", "mediaId", "hardcoverEditionId", "format", "status", "externalServiceId", "serviceId", "ratingKey", "kavitaSeriesId", "createdAt", "updatedAt") SELECT "id", "mediaId", "hardcoverEditionId", "format", "status", "externalServiceId", "serviceId", "ratingKey", "kavitaSeriesId", "createdAt", "updatedAt" FROM "edition" WHERE "hardcoverEditionId" IS NOT NULL`
    );
    await queryRunner.query(`DROP TABLE "edition"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_edition" RENAME TO "edition"`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2348434cd59c11004ab029422" ON "edition" ("hardcoverEditionId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9fb2d817e0ba4f010c3377e164" ON "edition" ("mediaId")`
    );

    await queryRunner.query(`PRAGMA foreign_keys = ON`);
  }
}
