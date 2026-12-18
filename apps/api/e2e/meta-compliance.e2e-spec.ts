import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Job, MetaDataDeletionRequest } from '../src/database/entities';
import { JobsService } from '../src/jobs/jobs.service';
import { signRequest } from '../src/integrations/meta/signed-request';
import { createTestApp, TestApp } from './support/test-app';

const SECRET = 'e2e-meta-app-secret';
const BASE = '/api/v1/integrations/meta';
const PUBLIC = 'https://app.example.test';

describe('Meta compliance callbacks (e2e) KAN-274', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let jobs: JobsService;

  const form = (path: string, signed?: string) => {
    const req = request(app.getHttpServer()).post(`${BASE}/${path}`).type('form');
    return signed === undefined ? req.send({}) : req.send({ signed_request: signed });
  };

  beforeAll(async () => {
    process.env.AGENT_CORE_META_APP_SECRET = SECRET;
    process.env.AGENT_CORE_META_PUBLIC_BASE_URL = `${PUBLIC}/`;
    process.env.AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS = '0';
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
    jobs = app.get(JobsService);
  });
  afterAll(async () => {
    await ds.query(`DELETE FROM meta_data_deletion_requests WHERE meta_user_id LIKE 'e2e-%'`);
    await ds.query(`DELETE FROM jobs WHERE type = 'meta.erase_user_data'`);
    await t.close();
    delete process.env.AGENT_CORE_META_APP_SECRET;
    delete process.env.AGENT_CORE_META_PUBLIC_BASE_URL;
    delete process.env.AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS;
  });

  it('deauthorize: valid signature -> 200 empty body', async () => {
    const res = await form('deauthorize', signRequest({ user_id: 'e2e-1' }, SECRET));
    expect(res.status).toBe(200);
    expect(res.text).toBe('');
  });

  it.each([
    ['bad signature', () => signRequest({ user_id: 'e2e-1' }, 'wrong-secret'), 400],
    ['malformed', () => 'not-a-signed-request', 400],
    ['missing field', () => undefined, 422],
  ])('deauthorize and data-deletion reject %s with %i (and create nothing)', async (_n, make, status) => {
    const before = await ds.getRepository(MetaDataDeletionRequest).count();
    for (const path of ['deauthorize', 'data-deletion']) {
      const res = await form(path, make());
      expect(res.status).toBe(status);
    }
    expect(await ds.getRepository(MetaDataDeletionRequest).count()).toBe(before);
  });

  it('data-deletion: returns url + code, status is pending, then completed after the job runs', async () => {
    const res = await form('data-deletion', signRequest({ user_id: 'e2e-2' }, SECRET));
    expect(res.status).toBe(200);
    const { url, confirmation_code: code } = res.body as { url: string; confirmation_code: string };
    expect(code).toMatch(/^[0-9a-f]{32}$/);
    expect(url).toBe(`${PUBLIC}${BASE}/data-deletion/status?code=${code}`);

    const pending = await request(app.getHttpServer()).get(`${BASE}/data-deletion/status`).query({ code });
    expect(pending.status).toBe(200);
    expect(pending.body).toMatchObject({ confirmation_code: code, status: 'pending', completed_at: null });

    await jobs.runOnce();
    const done = await request(app.getHttpServer()).get(`${BASE}/data-deletion/status`).query({ code });
    expect(done.body).toMatchObject({ status: 'completed' });
    expect(done.body.completed_at).toEqual(expect.any(String));
    expect(JSON.stringify(done.body)).not.toContain('e2e-2'); // the public status never exposes the Meta user id
  });

  it('data-deletion: a Meta retry while pending returns the same code and queues one job', async () => {
    const sr = signRequest({ user_id: 'e2e-3' }, SECRET);
    const a = await form('data-deletion', sr);
    const b = await form('data-deletion', signRequest({ user_id: 'e2e-3' }, SECRET));
    expect(b.body.confirmation_code).toBe(a.body.confirmation_code);
    expect(await ds.getRepository(Job).count({ where: { type: 'meta.erase_user_data', idempotencyKey: a.body.confirmation_code } })).toBe(1);
    expect(await ds.getRepository(MetaDataDeletionRequest).count({ where: { metaUserId: 'e2e-3' } })).toBe(1);
  });

  it('status: unknown code -> 404, missing code -> 404', async () => {
    expect((await request(app.getHttpServer()).get(`${BASE}/data-deletion/status`).query({ code: 'nope' })).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`${BASE}/data-deletion/status`)).status).toBe(404);
  });
});

describe('Meta compliance callbacks without configuration (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    process.env.AGENT_CORE_META_APP_SECRET = ''; // empty (not deleted): a developer's apps/api/.env must not leak into the test
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
    delete process.env.AGENT_CORE_META_APP_SECRET;
  });

  it('answers 503 when the app secret is missing', async () => {
    for (const path of ['deauthorize', 'data-deletion']) {
      const res = await request(t.app.getHttpServer()).post(`/api/v1/integrations/meta/${path}`).type('form').send({ signed_request: 'a.b' });
      expect(res.status).toBe(503);
    }
  });
});
