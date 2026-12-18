import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-282: Meta connections (one per restaurant), their assets and the OAuth state of the login flow. */
export class MetaConnections1797600000000 implements MigrationInterface {
  name = 'MetaConnections1797600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "meta_connections" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "status" character varying(12) NOT NULL DEFAULT 'pending',
      "meta_user_id" character varying(64),
      "credentials_encrypted" bytea,
      "token_kind" character varying(16),
      "token_expires_at" TIMESTAMP WITH TIME ZONE,
      "granted_scopes" jsonb NOT NULL DEFAULT '[]',
      "connected_by" uuid,
      "connected_at" TIMESTAMP WITH TIME ZONE,
      "last_validated_at" TIMESTAMP WITH TIME ZONE,
      "last_error" character varying(500),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_meta_connections" PRIMARY KEY ("id"),
      CONSTRAINT "CK_meta_connections_status" CHECK ("status" IN ('pending','connected','error','disconnected')),
      CONSTRAINT "FK_meta_connections_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_meta_connections_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meta_connections_restaurant" ON "meta_connections" ("restaurant_id")`);
    await q.query(`CREATE INDEX "IDX_meta_connections_meta_user" ON "meta_connections" ("meta_user_id")`);

    await q.query(`CREATE TABLE "meta_assets" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "connection_id" uuid NOT NULL,
      "kind" character varying(20) NOT NULL,
      "external_id" character varying(64) NOT NULL,
      "name" character varying(200) NOT NULL,
      "selected" boolean NOT NULL DEFAULT false,
      "token_encrypted" bytea,
      "metadata" jsonb NOT NULL DEFAULT '{}',
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_meta_assets" PRIMARY KEY ("id"),
      CONSTRAINT "CK_meta_assets_kind" CHECK ("kind" IN ('page','instagram_account','ad_account')),
      CONSTRAINT "FK_meta_assets_connection" FOREIGN KEY ("connection_id") REFERENCES "meta_connections"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meta_assets_connection_kind_external" ON "meta_assets" ("connection_id", "kind", "external_id")`);

    await q.query(`CREATE TABLE "meta_oauth_states" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "state_hash" character varying(64) NOT NULL,
      "user_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      "used_at" TIMESTAMP WITH TIME ZONE,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_meta_oauth_states" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_meta_oauth_states_hash" UNIQUE ("state_hash"),
      CONSTRAINT "FK_meta_oauth_states_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_meta_oauth_states_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "meta_oauth_states"`);
    await q.query(`DROP TABLE "meta_assets"`);
    await q.query(`DROP TABLE "meta_connections"`);
  }
}
