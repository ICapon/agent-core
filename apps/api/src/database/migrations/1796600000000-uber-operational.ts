import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-158: reportes operativos (downtime, errores, historial) y resenas de Uber Eats. */
export class UberOperational1796600000000 implements MigrationInterface {
  name = 'UberOperational1796600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "uber_store_downtime" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "row_key" character(64) NOT NULL,
        "started_at" TIMESTAMP WITH TIME ZONE,
        "ended_at" TIMESTAMP WITH TIME ZONE,
        "day" date NOT NULL,
        "duration_minutes" integer NOT NULL,
        "reason" character varying(255),
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_store_downtime_row" UNIQUE ("platform_account_id", "row_key"),
        CONSTRAINT "PK_uber_store_downtime_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_store_downtime_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_store_downtime_restaurant_day" ON "uber_store_downtime" ("restaurant_id", "day")`);
    await q.query(
      `CREATE TABLE "uber_order_errors" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "row_key" character(64) NOT NULL,
        "scope" character varying(8) NOT NULL,
        "external_order_id" character varying(128) NOT NULL,
        "order_date" date NOT NULL,
        "error_type" character varying(128) NOT NULL,
        "item_name" character varying(255),
        "lost_sales_minor" bigint NOT NULL DEFAULT '0',
        "currency" character(3) NOT NULL,
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_order_errors_row" UNIQUE ("platform_account_id", "row_key"),
        CONSTRAINT "PK_uber_order_errors_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_order_errors_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_order_errors_restaurant_date" ON "uber_order_errors" ("restaurant_id", "order_date")`);
    await q.query(
      `CREATE TABLE "uber_order_history" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "external_order_id" character varying(128) NOT NULL,
        "order_date" date NOT NULL,
        "status" character varying(32) NOT NULL,
        "fulfillment" character varying(64),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_order_history_order" UNIQUE ("platform_account_id", "external_order_id"),
        CONSTRAINT "PK_uber_order_history_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_order_history_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_order_history_restaurant_date" ON "uber_order_history" ("restaurant_id", "order_date")`);
    await q.query(
      `CREATE TABLE "uber_reviews" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "row_key" character(64) NOT NULL,
        "external_order_id" character varying(128),
        "review_date" date NOT NULL,
        "rating" smallint NOT NULL,
        "review_type" character varying(64),
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_reviews_row" UNIQUE ("platform_account_id", "row_key"),
        CONSTRAINT "PK_uber_reviews_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_reviews_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_reviews_restaurant_date" ON "uber_reviews" ("restaurant_id", "review_date")`);
    await q.query(
      `CREATE TABLE "uber_item_reviews" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "restaurant_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "row_key" character(64) NOT NULL,
        "item_external_id" character varying(128),
        "item_name" character varying(255) NOT NULL,
        "review_date" date NOT NULL,
        "rating" smallint NOT NULL,
        "report_job_id" uuid,
        "raw" jsonb NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_uber_item_reviews_row" UNIQUE ("platform_account_id", "row_key"),
        CONSTRAINT "PK_uber_item_reviews_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_item_reviews_account" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_item_reviews_restaurant_date" ON "uber_item_reviews" ("restaurant_id", "review_date")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['uber_item_reviews', 'uber_reviews', 'uber_order_history', 'uber_order_errors', 'uber_store_downtime']) {
      await q.query(`DROP TABLE "${t}"`);
    }
  }
}
