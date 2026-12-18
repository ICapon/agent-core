import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-274: Meta data-deletion requests (compliance callback required to take the app Live). */
export class MetaDataDeletion1797500000000 implements MigrationInterface {
  name = 'MetaDataDeletion1797500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "meta_data_deletion_requests" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "confirmation_code" character varying(32) NOT NULL,
      "meta_user_id" character varying(64) NOT NULL,
      "status" character varying(12) NOT NULL DEFAULT 'pending',
      "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "completed_at" TIMESTAMP WITH TIME ZONE,
      "last_error" character varying(500),
      CONSTRAINT "PK_meta_data_deletion_requests" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_meta_data_deletion_requests_code" UNIQUE ("confirmation_code"),
      CONSTRAINT "CK_meta_data_deletion_requests_status" CHECK ("status" IN ('pending','completed','failed'))
    )`);
    await q.query(`CREATE INDEX "IDX_meta_data_deletion_requests_user" ON "meta_data_deletion_requests" ("meta_user_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "meta_data_deletion_requests"`);
  }
}
