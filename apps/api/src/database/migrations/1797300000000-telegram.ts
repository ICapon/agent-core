import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-357: Telegram channel (link tokens, account links, processed webhook updates). */
export class Telegram1797300000000 implements MigrationInterface {
  name = 'Telegram1797300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "telegram_link_tokens" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "user_id" uuid NOT NULL,
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid,
      "token_hash" character varying(64) NOT NULL,
      "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      "used_at" TIMESTAMP WITH TIME ZONE,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_telegram_link_tokens" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_telegram_link_tokens_hash" UNIQUE ("token_hash"),
      CONSTRAINT "FK_telegram_link_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_telegram_link_tokens_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE INDEX "IDX_telegram_link_tokens_user" ON "telegram_link_tokens" ("user_id")`);

    await q.query(`CREATE TABLE "telegram_links" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "user_id" uuid NOT NULL,
      "organization_id" uuid NOT NULL,
      "telegram_user_id" bigint NOT NULL,
      "telegram_chat_id" bigint NOT NULL,
      "telegram_username" character varying(64),
      "restaurant_id" uuid,
      "branch_id" uuid,
      "conversation_id" character varying(64),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "revoked_at" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_telegram_links" PRIMARY KEY ("id"),
      CONSTRAINT "FK_telegram_links_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_telegram_links_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_telegram_links_active_tg_user" ON "telegram_links" ("telegram_user_id") WHERE "revoked_at" IS NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_telegram_links_active_user" ON "telegram_links" ("user_id") WHERE "revoked_at" IS NULL`);
    await q.query(`CREATE INDEX "IDX_telegram_links_org" ON "telegram_links" ("organization_id")`);

    await q.query(`CREATE TABLE "telegram_processed_updates" (
      "update_id" bigint NOT NULL,
      "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_telegram_processed_updates" PRIMARY KEY ("update_id")
    )`);
    await q.query(`CREATE INDEX "IDX_telegram_processed_updates_received" ON "telegram_processed_updates" ("received_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "telegram_processed_updates"`);
    await q.query(`DROP TABLE "telegram_links"`);
    await q.query(`DROP TABLE "telegram_link_tokens"`);
  }
}
