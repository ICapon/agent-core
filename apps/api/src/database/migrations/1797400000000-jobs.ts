import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-278: generic jobs table (SKIP LOCKED worker, retries, idempotency). */
export class Jobs1797400000000 implements MigrationInterface {
  name = 'Jobs1797400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "jobs" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "type" character varying(64) NOT NULL,
      "payload" jsonb NOT NULL DEFAULT '{}',
      "status" character varying(12) NOT NULL DEFAULT 'pending',
      "idempotency_key" character varying(200),
      "attempts" integer NOT NULL DEFAULT 0,
      "max_attempts" integer NOT NULL DEFAULT 5,
      "run_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "locked_at" TIMESTAMP WITH TIME ZONE,
      "finished_at" TIMESTAMP WITH TIME ZONE,
      "last_error" character varying(500),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_jobs" PRIMARY KEY ("id"),
      CONSTRAINT "CK_jobs_status" CHECK ("status" IN ('pending','running','done','failed'))
    )`);
    await q.query(`CREATE INDEX "IDX_jobs_due" ON "jobs" ("status", "run_at")`);
    await q.query(`CREATE UNIQUE INDEX "UQ_jobs_type_idempotency" ON "jobs" ("type", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "jobs"`);
  }
}
