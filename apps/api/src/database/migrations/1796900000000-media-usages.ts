import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-267: references to images (blocks deleting an asset that is in use). */
export class MediaUsages1796900000000 implements MigrationInterface {
  name = 'MediaUsages1796900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "media_usages" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "media_asset_id" uuid NOT NULL,
      "owner_type" character varying(40) NOT NULL,
      "owner_id" character varying(64) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_media_usages_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_media_usages_asset_owner" UNIQUE ("media_asset_id", "owner_type", "owner_id"),
      CONSTRAINT "FK_media_usages_asset" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE INDEX "IDX_media_usages_owner" ON "media_usages" ("owner_type", "owner_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "media_usages"`);
  }
}
