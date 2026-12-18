import { MigrationInterface, QueryRunner } from 'typeorm';

export class PendingAgentCleanups1795700000000 implements MigrationInterface {
  name = 'PendingAgentCleanups1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "pending_agent_cleanups" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenant_id" uuid NOT NULL, "user_id" uuid, "attempts" integer NOT NULL DEFAULT '0', "last_error" text, "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_pending_agent_cleanups" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_pending_agent_cleanups_tenant" ON "pending_agent_cleanups" ("tenant_id") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_pending_agent_cleanups_next_attempt" ON "pending_agent_cleanups" ("next_attempt_at") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_pending_agent_cleanups_next_attempt"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_pending_agent_cleanups_tenant"`);
    await queryRunner.query(`DROP TABLE "pending_agent_cleanups"`);
  }
}
