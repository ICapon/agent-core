import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Job } from '../src/database/entities';
import { APP_CONFIG, type AppConfig } from '../src/config/configuration';
import { FatalJobError, JobsService } from '../src/jobs/jobs.service';
import { createTestApp, TestApp } from './support/test-app';

describe('Generic jobs (e2e) KAN-278', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let jobs: JobsService;
  const seen: string[] = [];
  let behave: (job: Job) => Promise<void> = async () => undefined;

  const type = `test.${randomUUID()}`;
  const get = (id: string) => ds.getRepository(Job).findOneByOrFail({ id });
  /** Pull the job's backoff forward so the next runOnce picks it up. */
  const makeDue = (id: string) => ds.getRepository(Job).update(id, { runAt: new Date(Date.now() - 1000) });

  beforeAll(async () => {
    process.env.AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS = '0';
    process.env.AGENT_CORE_JOBS_LEASE_SECONDS = '1';
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
    jobs = app.get(JobsService);
    jobs.register(type, (job) => behave(job));
  });
  afterAll(async () => {
    await ds.query(`DELETE FROM jobs`);
    await t.close();
    delete process.env.AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS;
    delete process.env.AGENT_CORE_JOBS_LEASE_SECONDS;
  });
  beforeEach(async () => {
    seen.length = 0;
    await ds.query(`DELETE FROM jobs`); // leftovers from other suites (their handlers are registered in every app)
    behave = async (job) => void seen.push(job.id);
  });

  it('runs a due job once and marks it done', async () => {
    const { id } = await jobs.enqueue(type, { a: 1 });
    expect(await jobs.runOnce()).toBe(1);
    const j = await get(id);
    expect(j).toMatchObject({ status: 'done', attempts: 1, lastError: null, lockedAt: null });
    expect(j.finishedAt).not.toBeNull();
    expect(seen).toEqual([id]);
    expect(await jobs.runOnce()).toBe(0);
  });

  it('idempotency key: the same (type, key) enqueued twice is one job that runs once', async () => {
    const a = await jobs.enqueue(type, {}, { idempotencyKey: 'k1' });
    const b = await jobs.enqueue(type, {}, { idempotencyKey: 'k1' });
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    await jobs.runOnce();
    expect(seen).toEqual([a.id]);
    expect((await jobs.enqueue(type, {}, { idempotencyKey: 'k2' })).created).toBe(true);
  });

  it('a scheduled job does not run before its runAt', async () => {
    const { id } = await jobs.enqueue(type, {}, { runAt: new Date(Date.now() + 60_000) });
    expect(await jobs.runOnce()).toBe(0);
    expect((await get(id)).status).toBe('pending');
    await makeDue(id);
    expect(await jobs.runOnce()).toBe(1);
  });

  it('failures retry with backoff and end as failed after maxAttempts', async () => {
    behave = async () => {
      throw new Error('boom');
    };
    const { id } = await jobs.enqueue(type, {}, { maxAttempts: 2 });
    await jobs.runOnce();
    let j = await get(id);
    expect(j).toMatchObject({ status: 'pending', attempts: 1, lastError: 'boom' });
    expect(j.runAt.getTime()).toBeGreaterThan(Date.now());
    expect(await jobs.runOnce()).toBe(0); // backoff not elapsed
    await makeDue(id);
    await jobs.runOnce();
    j = await get(id);
    expect(j).toMatchObject({ status: 'failed', attempts: 2, lastError: 'boom' });
    expect(j.finishedAt).not.toBeNull();
  });

  it('a FatalJobError fails at once without retrying', async () => {
    behave = async () => {
      throw new FatalJobError('resource gone');
    };
    const { id } = await jobs.enqueue(type, {});
    await jobs.runOnce();
    expect(await get(id)).toMatchObject({ status: 'failed', attempts: 1, lastError: 'resource gone' });
  });

  it('two workers at once never run the same job twice (SKIP LOCKED)', async () => {
    const ids = await Promise.all(Array.from({ length: 6 }, (_, i) => jobs.enqueue(type, { i }).then((r) => r.id)));
    behave = async (job) => {
      await new Promise((r) => setTimeout(r, 20));
      seen.push(job.id);
    };
    const other = new JobsService(app.get<AppConfig>(APP_CONFIG), ds);
    other.register(type, (job) => behave(job));
    await Promise.all([jobs.runOnce(), other.runOnce()]);
    expect([...seen].sort()).toEqual([...ids].sort());
  });

  it('a job abandoned mid-run (lease expired) goes back to the queue', async () => {
    const { id } = await jobs.enqueue(type, {});
    await ds.getRepository(Job).update(id, { status: 'running', attempts: 1, lockedAt: new Date(Date.now() - 5000) });
    await jobs.runOnce(); // requeues and, being due, runs it
    expect(await get(id)).toMatchObject({ status: 'done', attempts: 2 });
  });

  it('only claims types that have a handler in this instance', async () => {
    const { id } = await ds.getRepository(Job).save({ type: `${type}.other`, payload: {} } as Job);
    await jobs.runOnce();
    expect((await get(id)).status).toBe('pending');
    await ds.getRepository(Job).delete(id);
  });
});
