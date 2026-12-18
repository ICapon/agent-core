import { MigrationInterface, QueryRunner } from 'typeorm';

const CATEGORIES = `'expense_receipt','supplier_invoice','sales_report','bank_statement','payroll','tax_document','inventory_sheet','contract','menu_or_price_list','other'`;

/** KAN-329: tabla `documents` (1:1 sobre `media_assets`): clasificacion, indexado y cola de jobs. */
export class Documents1797200000000 implements MigrationInterface {
  name = 'Documents1797200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "documents" (
      "media_asset_id" uuid NOT NULL,
      "category" character varying(32),
      "doc_type" character varying(80),
      "title" character varying(200),
      "period_from" date,
      "period_to" date,
      "vendor" character varying(200),
      "amount" numeric(14,2),
      "currency" character(3),
      "extracted_meta" jsonb NOT NULL DEFAULT '{}',
      "classification_status" character varying(16) NOT NULL DEFAULT 'pending',
      "classification_confidence" numeric(4,3),
      "classified_by" character varying(4),
      "confirmed_by" uuid,
      "confirmed_at" TIMESTAMP WITH TIME ZONE,
      "error_code" character varying(40),
      "error_detail" character varying(300),
      "index_status" character varying(16) NOT NULL DEFAULT 'none',
      "chunk_count" integer NOT NULL DEFAULT 0,
      "indexed_at" TIMESTAMP WITH TIME ZONE,
      "job_attempts" integer NOT NULL DEFAULT 0,
      "job_next_attempt_at" TIMESTAMP WITH TIME ZONE,
      "job_locked_until" TIMESTAMP WITH TIME ZONE,
      "job_claim_id" uuid,
      "job_claim_type" character varying(16),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_documents_media_asset_id" PRIMARY KEY ("media_asset_id"),
      CONSTRAINT "CK_documents_category" CHECK ("category" IS NULL OR "category" IN (${CATEGORIES})),
      CONSTRAINT "CK_documents_classification_status" CHECK ("classification_status" IN ('pending','classified','needs_review','confirmed','failed')),
      CONSTRAINT "CK_documents_classified_by" CHECK ("classified_by" IS NULL OR "classified_by" IN ('ai','user')),
      CONSTRAINT "CK_documents_index_status" CHECK ("index_status" IN ('none','indexed','sync_pending','purge_pending','purged')),
      CONSTRAINT "CK_documents_period" CHECK ("period_from" IS NULL OR "period_to" IS NULL OR "period_to" >= "period_from"),
      CONSTRAINT "FK_documents_media_asset" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_documents_confirmed_by" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE INDEX "IDX_documents_status_job" ON "documents" ("classification_status", "job_next_attempt_at") WHERE "classification_status" = 'pending'`);
    await q.query(`CREATE INDEX "IDX_documents_index_status" ON "documents" ("index_status") WHERE "index_status" IN ('sync_pending','purge_pending')`);
    await q.query(`CREATE INDEX "IDX_documents_category" ON "documents" ("category")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "documents"`);
  }
}
