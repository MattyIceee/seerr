import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksEditionAsin1900000000004 implements MigrationInterface {
  name = 'BooksEditionAsin1900000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "edition" ADD "asin" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "edition" DROP COLUMN "asin"`);
  }
}
