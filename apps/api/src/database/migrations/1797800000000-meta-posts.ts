import { MigrationInterface, QueryRunner } from 'typeorm';

/** Facebook Page posts published by Agent Core: one row per approved proposal (idempotency). */
export class MetaPosts1797800000000 implements MigrationInterface {
  name = 'MetaPosts1797800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "meta_posts" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "proposal_id" uuid NOT NULL,
      "page_id" character varying(64) NOT NULL,
      "message" text NOT NULL,
      "status" character varying(10) NOT NULL DEFAULT 'pending',
      "external_post_id" character varying(128),
      "last_error" character varying(500),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_meta_posts" PRIMARY KEY ("id"),
      CONSTRAINT "CK_meta_posts_status" CHECK ("status" IN ('pending','published','failed')),
      CONSTRAINT "FK_meta_posts_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meta_posts_proposal" ON "meta_posts" ("proposal_id")`);
    await q.query(`CREATE INDEX "IDX_meta_posts_restaurant" ON "meta_posts" ("restaurant_id", "created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "meta_posts"`);
  }
}
