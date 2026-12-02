import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksEditionRequestAsin1900000000002
  implements MigrationInterface
{
  name = 'BooksEditionRequestAsin1900000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "edition_request" ADD "asin" character varying`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "edition_request" DROP COLUMN "asin"`
    );
  }
}
