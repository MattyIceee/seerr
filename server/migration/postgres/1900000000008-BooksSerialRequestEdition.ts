import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork, catalog plan §7): the collected edition a request names; null = Standard. */
export class BooksSerialRequestEdition1900000000008 implements MigrationInterface {
  name = 'BooksSerialRequestEdition1900000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "editionSourceId" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "editionName" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "editionKind" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "editionUnitCount" integer`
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
