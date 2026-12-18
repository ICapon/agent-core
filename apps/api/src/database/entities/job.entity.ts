import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { jsonbObject, timestamptz } from './columns';

export type JobStatus = 'pending' | 'running' | 'done' | 'failed';
export const JOB_STATUSES: readonly JobStatus[] = ['pending', 'running', 'done', 'failed'];

/**
 * Generic background job (KAN-278). One row per unit of work (`type` + JSON `payload`); a worker claims due rows with
 * `FOR UPDATE SKIP LOCKED`, runs the handler registered for the type, and retries with exponential backoff.
 * `idempotencyKey` (unique per type) makes enqueueing the same logical job twice a no-op.
 */
@Entity('jobs')
@Check('CK_jobs_status', `"status" IN ('pending','running','done','failed')`)
@Index('IDX_jobs_due', ['status', 'runAt'])
@Index('UQ_jobs_type_idempotency', ['type', 'idempotencyKey'], { unique: true, where: '"idempotency_key" IS NOT NULL' })
export class Job {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  type!: string;

  @Column(jsonbObject)
  payload!: Record<string, unknown>;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status!: JobStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  idempotencyKey!: string | null;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ type: 'int', default: 5 })
  maxAttempts!: number;

  /** Earliest moment the job may run (scheduled jobs, backoff). */
  @Column({ ...timestamptz(), default: () => 'now()' })
  runAt!: Date;

  /** Set while `running`; a job whose lock is older than the lease is considered abandoned and re-queued. */
  @Column(timestamptz(true))
  lockedAt!: Date | null;

  @Column(timestamptz(true))
  finishedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
