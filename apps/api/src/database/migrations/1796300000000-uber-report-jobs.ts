import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-154: jobs de la Reporting API de Uber Eats y CSV crudo. */
export class UberReportJobs1796300000000 implements MigrationInterface {
  name = 'UberReportJobs1796300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "uber_report_jobs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "report_type" character varying(64) NOT NULL,
        "store_ids" text array NOT NULL,
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        "workflow_id" character varying(128),
        "status" character varying(16) NOT NULL DEFAULT 'requested',
        "attempts" integer NOT NULL DEFAULT 0,
        "last_error" character varying(500),
        "download_urls" jsonb NOT NULL DEFAULT '[]',
        "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_uber_report_jobs_id" PRIMARY KEY ("id")
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_report_jobs_status" ON "uber_report_jobs" ("status")`);
    await q.query(`CREATE INDEX "IDX_uber_report_jobs_type_requested" ON "uber_report_jobs" ("report_type", "requested_at")`);
    await q.query(
      `CREATE TABLE "uber_report_files" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "job_id" uuid NOT NULL,
        "part" integer NOT NULL DEFAULT 0,
        "content" text NOT NULL,
        "sha256" character(64) NOT NULL,
        "byte_size" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "UQ_uber_report_files_job_part" UNIQUE ("job_id", "part"),
        CONSTRAINT "PK_uber_report_files_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_uber_report_files_job" FOREIGN KEY ("job_id") REFERENCES "uber_report_jobs"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_uber_report_files_job_id" ON "uber_report_files" ("job_id")`);
    await q.query(`CREATE INDEX "IDX_uber_report_files_expires_at" ON "uber_report_files" ("expires_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "uber_report_files"`);
    await q.query(`DROP TABLE "uber_report_jobs"`);
  }
}
