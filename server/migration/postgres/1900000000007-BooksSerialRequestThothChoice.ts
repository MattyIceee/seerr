import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Manga and comics (fork): the Thoth root folder and profile an advanced requester chose. */
export class BooksSerialRequestThothChoice1900000000007 implements MigrationInterface {
  name = 'BooksSerialRequestThothChoice1900000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "thothRootFolder" character varying`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" ADD "thothProfileId" integer`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "thothProfileId"`
    );
    await queryRunner.query(
      `ALTER TABLE "serial_request" DROP COLUMN "thothRootFolder"`
    );
  }
}
