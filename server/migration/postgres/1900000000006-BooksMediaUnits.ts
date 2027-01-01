import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork): `media_unit`, per-volume/issue availability from Kavita. */
export class BooksMediaUnits1900000000006 implements MigrationInterface {
  name = 'BooksMediaUnits1900000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "media_unit" ("id" SERIAL NOT NULL, "kind" character varying NOT NULL, "number" character varying NOT NULL, "status" integer NOT NULL DEFAULT '1', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "mediaId" integer NOT NULL, CONSTRAINT "PK_07e3a8dc4ebe9c701e03e77fc93" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_34d4091f61155745df4cb1e664" ON "media_unit" ("mediaId", "kind", "number") `
    );
    await queryRunner.query(
      `ALTER TABLE "media_unit" ADD CONSTRAINT "FK_0dffc2b4e1f7b7881b6c420e1bc" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "media_unit" DROP CONSTRAINT "FK_0dffc2b4e1f7b7881b6c420e1bc"`
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_34d4091f61155745df4cb1e664"`
    );
    await queryRunner.query(`DROP TABLE "media_unit"`);
  }
}
