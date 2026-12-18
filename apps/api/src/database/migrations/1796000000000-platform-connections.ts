import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlatformConnections1796000000000 implements MigrationInterface {
  name = 'PlatformConnections1796000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "platform_accounts" ADD "connected_by" uuid`);
    await queryRunner.query(`ALTER TABLE "platform_accounts" ADD "connected_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "platform_accounts" ADD CONSTRAINT "FK_9ae5605254453a6228806d11b46" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    // una tienda de una plataforma solo puede estar enlazada a una sucursal
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_platform_accounts_platform_store" ON "platform_accounts" ("platform", "external_store_id") WHERE external_store_id IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "oauth_states" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "state_hash" character varying(64) NOT NULL,
        "user_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform" "public"."platform" NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "used_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_oauth_states_state_hash" UNIQUE ("state_hash"),
        CONSTRAINT "PK_oauth_states_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `ALTER TABLE "oauth_states" ADD CONSTRAINT "FK_73e9bb2ca346c18abb52343c456" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "oauth_states" ADD CONSTRAINT "FK_671bb5a79cc09d49e2a79891e17" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "oauth_states"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_platform_accounts_platform_store"`);
    await queryRunner.query(`ALTER TABLE "platform_accounts" DROP CONSTRAINT "FK_9ae5605254453a6228806d11b46"`);
    await queryRunner.query(`ALTER TABLE "platform_accounts" DROP COLUMN "connected_at"`);
    await queryRunner.query(`ALTER TABLE "platform_accounts" DROP COLUMN "connected_by"`);
  }
}
