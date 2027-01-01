import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork): `media_unit`, per-volume/issue availability from Kavita. */
export class BooksMediaUnits1900000000006 implements MigrationInterface {
  name = 'BooksMediaUnits1900000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "media_unit" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "kind" varchar NOT NULL, "number" varchar NOT NULL, "status" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "mediaId" integer NOT NULL, CONSTRAINT "FK_0dffc2b4e1f7b7881b6c420e1bc" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_34d4091f61155745df4cb1e664" ON "media_unit" ("mediaId", "kind", "number") `
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_34d4091f61155745df4cb1e664"`);
    await queryRunner.query(`DROP TABLE "media_unit"`);
  }
}
