import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksEditionNullableHardcoverEditionId1900000000001
  implements MigrationInterface
{
  name = 'BooksEditionNullableHardcoverEditionId1900000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "edition" ALTER COLUMN "hardcoverEditionId" DROP NOT NULL`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_edition_media_book_level_format" ON "edition" ("mediaId", "format") WHERE "hardcoverEditionId" IS NULL`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_edition_media_book_level_format"`
    );
    await queryRunner.query(
      `ALTER TABLE "edition" ALTER COLUMN "hardcoverEditionId" SET NOT NULL`
    );
  }
}
