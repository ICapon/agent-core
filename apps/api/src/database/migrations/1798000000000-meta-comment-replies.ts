import { MigrationInterface, QueryRunner } from 'typeorm';

/** Replies to Facebook comments sent by Agent Core: one row per approved proposal (idempotency). */
export class MetaCommentReplies1798000000000 implements MigrationInterface {
  name = 'MetaCommentReplies1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "meta_comment_replies" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "organization_id" uuid NOT NULL,
      "restaurant_id" uuid NOT NULL,
      "proposal_id" uuid NOT NULL,
      "page_id" character varying(64) NOT NULL,
      "comment_id" character varying(160) NOT NULL,
      "message" text NOT NULL,
      "status" character varying(10) NOT NULL DEFAULT 'pending',
      "external_comment_id" character varying(160),
      "last_error" character varying(500),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_meta_comment_replies" PRIMARY KEY ("id"),
      CONSTRAINT "CK_meta_comment_replies_status" CHECK ("status" IN ('pending','sent','failed')),
      CONSTRAINT "FK_meta_comment_replies_restaurant" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX "UQ_meta_comment_replies_proposal" ON "meta_comment_replies" ("proposal_id")`);
    await q.query(`CREATE INDEX "IDX_meta_comment_replies_restaurant" ON "meta_comment_replies" ("restaurant_id", "created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "meta_comment_replies"`);
  }
}
