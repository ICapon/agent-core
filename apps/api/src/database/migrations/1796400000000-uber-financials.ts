import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-155: finanzas por pedido, items vendidos y payouts de Uber Eats. */
export class UberFinancials1796400000000 implements MigrationInterface {
  name = 'UberFinancials1796400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "uber_order_financials" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "external_order_id" character varying(128) NOT NULL,
        "external_order_ref" uuid,
        "order_date" date NOT NULL,
        "currency" character(3) NOT NULL,
        "gross_sales_minor" bigint NOT NULL DEFAULT '0',
        "discounts_minor" bigint NOT NULL DEFAULT '0',
        "uber_fee_minor" bigint NOT NULL DEFAULT '0',
        "taxes_minor" bigint NOT NULL DEFAULT '0',
        "tips_minor" bigint NOT NULL DEFAULT '0',
        "refunds_minor" bigint NOT NULL DEFAULT '0',
        "net_payout_minor" bigint,
        "source" character varying(16) NOT NULL DEFAULT 'report',
        "settled_at" TIMESTAMP WITH TIME ZONE,
        "provisional_gross_minor" bigint,
        "provisional_net_minor" bigint,
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_order_financials_account_order" UNIQUE ("platform_account_id", "external_order_id"),
        CONSTRAINT "PK_uber_order_financials_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_order_financials_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_uber_order_financials_external_order" FOREIGN KEY ("external_order_ref") REFERENCES "external_orders"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_uber_order_financials_job" FOREIGN KEY ("report_job_id") REFERENCES "uber_report_jobs"("id") ON DELETE SET NULL
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_order_financials_restaurant_date" ON "uber_order_financials" ("restaurant_id", "order_date")`);
    await q.query(`CREATE INDEX "IDX_uber_order_financials_branch" ON "uber_order_financials" ("branch_id")`);
    await q.query(
      `CREATE TABLE "uber_order_item_sales" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "external_order_id" character varying(128) NOT NULL,
        "order_date" date NOT NULL,
        "line_no" integer NOT NULL,
        "item_external_id" character varying(128),
        "item_name" character varying(255) NOT NULL,
        "quantity" integer NOT NULL,
        "unit_price_minor" bigint NOT NULL DEFAULT '0',
        "gross_minor" bigint NOT NULL DEFAULT '0',
        "discount_minor" bigint NOT NULL DEFAULT '0',
        "currency" character(3) NOT NULL,
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_order_item_sales_line" UNIQUE ("platform_account_id", "external_order_id", "line_no"),
        CONSTRAINT "PK_uber_order_item_sales_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_order_item_sales_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_order_item_sales_restaurant_date" ON "uber_order_item_sales" ("restaurant_id", "order_date")`);
    await q.query(
      `CREATE TABLE "uber_payouts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "payout_key" character varying(128) NOT NULL,
        "period_start" date,
        "period_end" date,
        "paid_at" date,
        "currency" character(3) NOT NULL,
        "gross_minor" bigint NOT NULL DEFAULT '0',
        "fees_minor" bigint NOT NULL DEFAULT '0',
        "net_payout_minor" bigint NOT NULL DEFAULT '0',
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_payouts_account_key" UNIQUE ("platform_account_id", "payout_key"),
        CONSTRAINT "PK_uber_payouts_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_payouts_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_payouts_restaurant_period" ON "uber_payouts" ("restaurant_id", "period_end")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "uber_payouts"`);
    await q.query(`DROP TABLE "uber_order_item_sales"`);
    await q.query(`DROP TABLE "uber_order_financials"`);
  }
}
