import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-249: image library metadata (the bytes live in S3). */
export class MediaAssets1796800000000 implements MigrationInterface {
  name = 'MediaAssets1796800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "media_assets" (
      "id" uuid NOT NULL,
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid,
      "kind" character varying(24) NOT NULL,
      "status" character varying(12) NOT NULL DEFAULT 'pending',
      "bucket" character varying(63) NOT NULL,
      "object_key" character varying(512) NOT NULL,
      "content_type" character varying(64) NOT NULL,
      "size_bytes" bigint NOT NULL DEFAULT 0,
      "checksum_sha256" character varying(64),
      "width" integer,
      "height" integer,
      "original_filename" character varying(200),
      "visibility" character varying(8) NOT NULL DEFAULT 'private',
      "variants" jsonb NOT NULL DEFAULT '{}',
      "meta" jsonb NOT NULL DEFAULT '{}',
      "created_by" uuid,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "uploaded_at" TIMESTAMP WITH TIME ZONE,
      "deleted_at" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_media_assets_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_media_assets_bucket_key" UNIQUE ("bucket", "object_key"),
      CONSTRAINT "CK_media_assets_kind" CHECK ("kind" IN ('marketing_post','menu_item','menu_category','finance_receipt','other')),
      CONSTRAINT "CK_media_assets_status" CHECK ("status" IN ('pending','ready','failed','deleted')),
      CONSTRAINT "CK_media_assets_visibility" CHECK ("visibility" IN ('private','public')),
      CONSTRAINT "FK_media_assets_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_media_assets_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE SET NULL,
      CONSTRAINT "FK_media_assets_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE INDEX "IDX_media_assets_org_kind_created" ON "media_assets" ("organization_id", "kind", "created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "media_assets"`);
  }
}
