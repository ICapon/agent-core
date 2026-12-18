import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { Job } from '../database/entities';

export type JobHandler = (job: Job) => Promise<void>;

/** Throw from a handler to fail the job right away (no retries): bad payload, resource gone, revoked access. */
export class FatalJobError extends Error {
  override name = 'FatalJobError';
}

export interface EnqueueOptions {
  /** Do not run before this moment (scheduled jobs). Default: now. */
  runAt?: Date;
  /** Same (type, key) enqueued twice yields one job: the second call returns the first. */
  idempotencyKey?: string;
  maxAttempts?: number;
}

const MAX_ERROR = 500;
const backoffMs = (attempts: number) => Math.min(2 ** attempts * 5_000, 60 * 60 * 1000);

/**
 * Generic job queue on Postgres (KAN-278). Producers call `enqueue`; modules register one handler per job type in
 * `onModuleInit`. The worker claims due jobs with `FOR UPDATE SKIP LOCKED` in a short transaction (so a slow handler
 * never holds a DB lock), runs them, and retries with exponential backoff until `maxAttempts`. Safe with several API
 * instances; a crashed instance's `running` jobs are re-queued once the lease expires.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(JobsService.name);
  private readonly handlers = new Map<string, JobHandler>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastPurge = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  onModuleInit(): void {
    const s = this.config.jobs.workerIntervalSeconds;
    if (s <= 0) return;
    this.timer = setInterval(() => void this.runOnce().catch((e) => this.log.error(`jobs worker: ${(e as Error).message}`)), s * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Register the handler for a job type. Only registered types are claimed by this instance. */
  register(type: string, handler: JobHandler): void {
    if (this.handlers.has(type)) throw new Error(`Job handler for "${type}" already registered`);
    this.handlers.set(type, handler);
  }

  async enqueue(type: string, payload: Record<string, unknown>, opts: EnqueueOptions = {}): Promise<{ id: string; created: boolean }> {
    const repo = this.ds.getRepository(Job);
    const values: QueryDeepPartialEntity<Job> = {
      type,
      payload: payload as QueryDeepPartialEntity<Job>['payload'],
      idempotencyKey: opts.idempotencyKey ?? null,
      runAt: opts.runAt ?? new Date(),
      ...(opts.maxAttempts ? { maxAttempts: opts.maxAttempts } : {}),
    };
    const res = await repo.createQueryBuilder().insert().values(values).orIgnore().returning('id').execute();
    const id = (res.raw as Array<{ id: string }>)[0]?.id;
    if (id) return { id, created: true };
    const existing = await repo.findOneOrFail({ where: { type, idempotencyKey: opts.idempotencyKey as string } });
    return { id: existing.id, created: false };
  }

  /** Process due jobs once. Returns how many were run. Concurrent calls in one instance are skipped. */
  async runOnce(): Promise<number> {
    if (this.running || this.handlers.size === 0) return 0;
    this.running = true;
    try {
      await this.requeueAbandoned();
      let n = 0;
      for (;;) {
        const batch = await this.claim();
        for (const job of batch) await this.execute(job);
        n += batch.length;
        if (batch.length < this.config.jobs.batchSize) break;
      }
      await this.purgeIfDue();
      return n;
    } finally {
      this.running = false;
    }
  }

  private async claim(): Promise<Job[]> {
    const types = [...this.handlers.keys()];
    return this.ds.transaction(async (m) => {
      const due = await m
        .getRepository(Job)
        .createQueryBuilder('j')
        .where('j.status = :s AND j.run_at <= now() AND j.type IN (:...types)', { s: 'pending', types })
        .orderBy('j.run_at', 'ASC')
        .limit(this.config.jobs.batchSize)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany();
      for (const j of due) {
        j.status = 'running';
        j.lockedAt = new Date();
        j.attempts += 1;
      }
      return due.length ? m.getRepository(Job).save(due) : [];
    });
  }

  private async execute(job: Job): Promise<void> {
    const handler = this.handlers.get(job.type) as JobHandler;
    const repo = this.ds.getRepository(Job);
    try {
      await handler(job);
      await repo.update(job.id, { status: 'done', finishedAt: new Date(), lockedAt: null, lastError: null });
    } catch (e) {
      const msg = ((e as Error).message ?? String(e)).slice(0, MAX_ERROR);
      const fatal = e instanceof FatalJobError;
      if (fatal || job.attempts >= job.maxAttempts) {
        this.log.error(`Job ${job.id} (${job.type}) failed after ${job.attempts} attempt(s): ${msg}`);
        await repo.update(job.id, { status: 'failed', finishedAt: new Date(), lockedAt: null, lastError: msg });
      } else {
        await repo.update(job.id, { status: 'pending', lockedAt: null, lastError: msg, runAt: new Date(Date.now() + backoffMs(job.attempts)) });
      }
    }
  }

  /** A `running` job whose lock outlived the lease (instance died mid-run) goes back to the queue or fails. */
  private async requeueAbandoned(): Promise<void> {
    const lease = this.config.jobs.leaseSeconds;
    await this.ds.query(
      `UPDATE jobs SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
         finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,
         locked_at = NULL, last_error = 'lease expired', updated_at = now()
       WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)`,
      [lease],
    );
  }

  private async purgeIfDue(): Promise<void> {
    if (Date.now() - this.lastPurge < 60 * 60 * 1000) return;
    this.lastPurge = Date.now();
    await this.ds.query(`DELETE FROM jobs WHERE status = 'done' AND finished_at < now() - make_interval(days => $1)`, [this.config.jobs.retentionDays]);
  }
}
