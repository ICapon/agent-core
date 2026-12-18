import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-157: discrepancias de conciliacion y nuevo tipo de alerta. */
export class UberReconciliation1796500000000 implements MigrationInterface {
  name = 'UberReconciliation1796500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TYPE "public"."alert_kind" ADD VALUE IF NOT EXISTS 'reconciliation_discrepancy'`);
    await q.query(
      `CREATE TABLE "uber_discrepancies" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "kind" character varying(24) NOT NULL,
        "period_key" character varying(128) NOT NULL,
        "period_start" date,
        "period_end" date,
        "currency" character(3) NOT NULL,
        "expected_minor" bigint NOT NULL DEFAULT '0',
        "actual_minor" bigint NOT NULL DEFAULT '0',
        "diff_minor" bigint NOT NULL DEFAULT '0',
        "status" character varying(16) NOT NULL DEFAULT 'open',
        "details" jsonb NOT NULL DEFAULT '{}',
        "detected_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "resolved_at" TIMESTAMP WITH TIME ZONE,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_discrepancies_key" UNIQUE ("platform_account_id", "kind", "period_key"),
        CONSTRAINT "PK_uber_discrepancies_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_discrepancies_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_discrepancies_restaurant_status" ON "uber_discrepancies" ("restaurant_id", "status")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "uber_discrepancies"`);
    // Postgres no permite quitar un valor de un enum: se recrea el tipo sin el.
    await q.query(`DELETE FROM "alerts" WHERE "kind" = 'reconciliation_discrepancy'`);
    await q.query(`ALTER TYPE "public"."alert_kind" RENAME TO "alert_kind_old"`);
    await q.query(`CREATE TYPE "public"."alert_kind" AS ENUM('paused_by_mistake', 'price_inconsistency', 'connection_error', 'sales_anomaly')`);
    await q.query(`ALTER TABLE "alerts" ALTER COLUMN "kind" TYPE "public"."alert_kind" USING "kind"::text::"public"."alert_kind"`);
    await q.query(`DROP TYPE "public"."alert_kind_old"`);
  }
}
