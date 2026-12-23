import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BooksEditionRequestService1900000000003 implements MigrationInterface {
  name = 'BooksEditionRequestService1900000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "edition_request" ADD "externalServiceId" integer`
    );
    await queryRunner.query(
      `ALTER TABLE "edition_request" ADD "serviceId" integer`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "edition_request" DROP COLUMN "serviceId"`
    );
    await queryRunner.query(
      `ALTER TABLE "edition_request" DROP COLUMN "externalServiceId"`
    );
  }
}
