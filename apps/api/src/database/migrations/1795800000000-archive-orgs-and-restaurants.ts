import { MigrationInterface, QueryRunner } from 'typeorm';

export class ArchiveOrgsAndRestaurants1795800000000 implements MigrationInterface {
  name = 'ArchiveOrgsAndRestaurants1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "organizations" ADD "archived_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "restaurants" ADD "archived_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "archived_at"`);
    await queryRunner.query(`ALTER TABLE "organizations" DROP COLUMN "archived_at"`);
  }
}
