import { MigrationInterface, QueryRunner } from 'typeorm';

export class UberWebhooks1796100000000 implements MigrationInterface {
  name = 'UberWebhooks1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "uber_webhook_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "idempotency_key" character varying(64) NOT NULL,
        "event_type" character varying(64) NOT NULL,
        "external_store_id" character varying(128),
        "resource_id" character varying(128),
        "resource_href" text,
        "platform_account_id" uuid,
        "status" character varying(16) NOT NULL DEFAULT 'received',
        "attempts" integer NOT NULL DEFAULT 0,
        "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_error" character varying(500),
        "payload" jsonb NOT NULL,
        "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "processed_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_uber_webhook_events_idempotency_key" UNIQUE ("idempotency_key"),
        CONSTRAINT "PK_uber_webhook_events_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_31d3134a004c4a9e6fe0c2536f" ON "uber_webhook_events" ("status")`);
    await queryRunner.query(`CREATE INDEX "IDX_46b84f4af571f1d1e62d19d665" ON "uber_webhook_events" ("platform_account_id")`);
    await queryRunner.query(
      `ALTER TABLE "uber_webhook_events" ADD CONSTRAINT "FK_46b84f4af571f1d1e62d19d665e" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "external_orders" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "platform" "public"."platform" NOT NULL,
        "external_order_id" character varying(128) NOT NULL,
        "platform_account_id" uuid NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'received',
        "resource_href" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_external_orders_platform_order" UNIQUE ("platform", "external_order_id"),
        CONSTRAINT "PK_external_orders_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_0a3f5f68d0c67aedb9ebf96791" ON "external_orders" ("platform_account_id")`);
    await queryRunner.query(
      `ALTER TABLE "external_orders" ADD CONSTRAINT "FK_0a3f5f68d0c67aedb9ebf967910" FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "external_orders"`);
    await queryRunner.query(`DROP TABLE "uber_webhook_events"`);
  }
}
