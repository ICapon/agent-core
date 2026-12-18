import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-192: operational accounting ledger (catalogs, entries, chat drafts, audit log, settings). */
export class FinanceLedger1796700000000 implements MigrationInterface {
  name = 'FinanceLedger1796700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "finance_categories" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "parent_id" uuid,
      "name" character varying(120) NOT NULL,
      "type" character varying(8) NOT NULL,
      "summary_group" character varying(64) NOT NULL,
      "sort_order" integer NOT NULL DEFAULT 0,
      "is_active" boolean NOT NULL DEFAULT true,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_categories_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_finance_categories_org_type_name" UNIQUE ("organization_id", "type", "name"),
      CONSTRAINT "CK_finance_categories_type" CHECK ("type" IN ('income','expense')),
      CONSTRAINT "FK_finance_categories_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_finance_categories_parent" FOREIGN KEY ("parent_id") REFERENCES "finance_categories"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE INDEX "IDX_finance_categories_org" ON "finance_categories" ("organization_id")`);

    await q.query(`CREATE TABLE "finance_payment_methods" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "name" character varying(80) NOT NULL,
      "is_cash" boolean NOT NULL DEFAULT false,
      "account" character varying(8) NOT NULL DEFAULT 'bank',
      "is_active" boolean NOT NULL DEFAULT true,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_payment_methods_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_finance_payment_methods_org_name" UNIQUE ("organization_id", "name"),
      CONSTRAINT "CK_finance_payment_methods_account" CHECK ("account" IN ('cash','bank')),
      CONSTRAINT "FK_finance_payment_methods_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
    )`);

    await q.query(`CREATE TABLE "finance_counterparties" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "name" character varying(160) NOT NULL,
      "aliases" jsonb NOT NULL DEFAULT '[]',
      "type" character varying(16) NOT NULL DEFAULT 'supplier',
      "is_active" boolean NOT NULL DEFAULT true,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_counterparties_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_finance_counterparties_org_name" UNIQUE ("organization_id", "name"),
      CONSTRAINT "CK_finance_counterparties_type" CHECK ("type" IN ('supplier','employee','platform','other')),
      CONSTRAINT "FK_finance_counterparties_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
    )`);

    await q.query(`CREATE TABLE "finance_entries" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "date" date NOT NULL,
      "type" character varying(8) NOT NULL,
      "amount" numeric(14,2) NOT NULL,
      "category_id" uuid NOT NULL,
      "payment_method_id" uuid NOT NULL,
      "counterparty_id" uuid,
      "description" character varying(500) NOT NULL DEFAULT '',
      "status" character varying(8) NOT NULL DEFAULT 'paid',
      "paid_at" date,
      "source" character varying(16) NOT NULL DEFAULT 'manual',
      "external_ref" character varying(128),
      "idempotency_key" character varying(128),
      "created_by" uuid,
      "voided_at" TIMESTAMP WITH TIME ZONE,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_entries_id" PRIMARY KEY ("id"),
      CONSTRAINT "CK_finance_entries_type" CHECK ("type" IN ('income','expense')),
      CONSTRAINT "CK_finance_entries_status" CHECK ("status" IN ('paid','pending')),
      CONSTRAINT "CK_finance_entries_source" CHECK ("source" IN ('chat','manual','uber_eats','import')),
      CONSTRAINT "CK_finance_entries_amount" CHECK ("amount" > 0),
      CONSTRAINT "FK_finance_entries_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_finance_entries_category" FOREIGN KEY ("category_id") REFERENCES "finance_categories"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_finance_entries_payment_method" FOREIGN KEY ("payment_method_id") REFERENCES "finance_payment_methods"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_finance_entries_counterparty" FOREIGN KEY ("counterparty_id") REFERENCES "finance_counterparties"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE INDEX "IDX_finance_entries_restaurant_date" ON "finance_entries" ("restaurant_id", "date")`);
    await q.query(`CREATE INDEX "IDX_finance_entries_org_status" ON "finance_entries" ("organization_id", "status")`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_finance_entries_idempotency" ON "finance_entries" ("organization_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );

    await q.query(`CREATE TABLE "finance_entry_drafts" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "created_by" uuid NOT NULL,
      "conversation_id" character varying(128),
      "message_id" character varying(128),
      "payload" jsonb NOT NULL DEFAULT '[]',
      "status" character varying(12) NOT NULL DEFAULT 'proposed',
      "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_entry_drafts_id" PRIMARY KEY ("id"),
      CONSTRAINT "CK_finance_entry_drafts_status" CHECK ("status" IN ('proposed','confirmed','discarded'))
    )`);
    await q.query(`CREATE INDEX "IDX_finance_entry_drafts_org_status" ON "finance_entry_drafts" ("organization_id", "status")`);

    await q.query(`CREATE TABLE "finance_audit_log" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "entry_id" uuid,
      "action" character varying(16) NOT NULL,
      "old_value" jsonb,
      "new_value" jsonb,
      "actor" uuid,
      "channel" character varying(16) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_audit_log_id" PRIMARY KEY ("id")
    )`);
    await q.query(`CREATE INDEX "IDX_finance_audit_log_entry" ON "finance_audit_log" ("entry_id")`);

    await q.query(`CREATE TABLE "finance_settings" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "vat_pct" numeric(5,2) NOT NULL DEFAULT '16.00',
      "tax_deposit_pct" numeric(5,2) NOT NULL DEFAULT '0.00',
      "denominations" jsonb NOT NULL DEFAULT '[1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5]',
      "week_start" smallint NOT NULL DEFAULT 1,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_finance_settings_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_finance_settings_org" UNIQUE ("organization_id"),
      CONSTRAINT "CK_finance_settings_week_start" CHECK ("week_start" BETWEEN 1 AND 7),
      CONSTRAINT "FK_finance_settings_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['finance_settings', 'finance_audit_log', 'finance_entry_drafts', 'finance_entries', 'finance_counterparties', 'finance_payment_methods', 'finance_categories']) {
      await q.query(`DROP TABLE "${t}"`);
    }
  }
}
