import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork, catalog plan §7): the collected edition a request names; null = Standard. */
export class BooksSerialRequestEdition1900000000008 implements MigrationInterface {
  name = 'BooksSerialRequestEdition1900000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD COLUMN "editionSourceId" varchar`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD COLUMN "editionName" varchar`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD COLUMN "editionKind" varchar`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD COLUMN "editionUnitCount" integer`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "editionUnitCount"`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "editionKind"`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "editionName"`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "editionSourceId"`
    );
  }
}
