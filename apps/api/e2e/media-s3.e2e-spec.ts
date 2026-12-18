import { CreateBucketCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { DataSource } from 'typeorm';
import { MediaAsset, Membership, User } from '../src/database/entities';
import { S3StorageService } from '../src/media/s3-storage.service';
import { STORAGE_PORT } from '../src/media/storage.port';
import { pngBytes } from '../src/media/testing/fixtures';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

/**
 * Real S3 API (KAN-254): runs against a local S3-compatible server (`pnpm s3:up`, SeaweedFS) only when
 * S3_TEST_ENDPOINT is set, e.g. S3_TEST_ENDPOINT=http://localhost:8333. CI without it skips the suite.
 */
const ENDPOINT = process.env.S3_TEST_ENDPOINT;
const d = ENDPOINT ? describe : describe.skip;

d('Media against a real S3 API (e2e)', () => {
  const bucket = `agent-core-media-test-${randomUUID().slice(0, 8)}`;
  const cfg = {
    bucket, region: 'us-east-1', endpoint: ENDPOINT ?? '', forcePathStyle: true, publicBaseUrl: '', maxBytes: 10 * 1024 * 1024, presignTtlSeconds: 60,
    allowedMime: ['image/jpeg', 'image/png', 'image/webp'], pendingExpiryMinutes: 30, cleanupIntervalSeconds: 0,
  };
  let t: TestApp;
  let storage: S3StorageService;
  let s3: S3Client;

  beforeAll(async () => {
    process.env.AWS_ACCESS_KEY_ID ??= 'test';
    process.env.AWS_SECRET_ACCESS_KEY ??= 'test';
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    s3 = new S3Client({ region: cfg.region, endpoint: cfg.endpoint, forcePathStyle: true });
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    storage = new S3StorageService(cfg);
    t = await createTestApp([{ provide: STORAGE_PORT, useValue: storage }]);
  });
  afterAll(async () => {
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
    await t?.close();
  });

  it('put / presigned GET / delete round trip', async () => {
    const key = `local/test/${randomUUID()}/original.png`;
    const body = pngBytes(5, 5);
    await storage.put({ key, body, contentType: 'image/png', checksumSha256: 'abc' });
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    expect(head.ContentType).toBe('image/png');
    const url = await storage.presignGet(key, 60);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(body)).toBe(true);
    await storage.delete(key);
    await expect(s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))).rejects.toMatchObject({ name: 'NoSuchKey' });
  });

  it('uploads through the API and serves the image back via the presigned url', async () => {
    const server = t.app.getHttpServer();
    const email = `s3-${randomUUID()}@example.com`;
    const reg = await request(server).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(reg.status).toBe(201);
    const user = await t.ds.getRepository(User).findOneByOrFail({ email });
    const m = await t.ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    const cookie = `agent_core_access_token=${cookieValue(reg, 'agent_core_access_token')}`;
    const bytes = pngBytes(12, 7);
    const up = await request(server).post(`/api/v1/organizations/${m.organizationId}/media`).set('Cookie', cookie).field('kind', 'menu_item').attach('file', bytes, { filename: 'a.png', contentType: 'image/png' });
    expect(up.status).toBe(201);
    const row = await t.ds.getRepository(MediaAsset).findOneByOrFail({ id: up.body.id });
    expect(row.bucket).toBe(bucket);
    const fetched = await fetch(up.body.url);
    expect(fetched.status).toBe(200);
    // the original is re-encoded without metadata: compare what it decodes to, not the bytes
    expect(await sharp(Buffer.from(await fetched.arrayBuffer())).metadata()).toMatchObject({ format: 'png', width: 12, height: 7 });
  });

  it('direct upload: presigned POST enforces size and type, and complete verifies the real object', async () => {
    const server = t.app.getHttpServer();
    const email = `s3d-${randomUUID()}@example.com`;
    const reg = await request(server).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    const user = await t.ds.getRepository(User).findOneByOrFail({ email });
    const m = await t.ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    const cookie = `agent_core_access_token=${cookieValue(reg, 'agent_core_access_token')}`;
    const base = `/api/v1/organizations/${m.organizationId}/media`;
    const bytes = pngBytes(30, 20);
    const start = await request(server).post(`${base}/uploads`).set('Cookie', cookie).send({ kind: 'menu_item', content_type: 'image/png', size_bytes: bytes.length, filename: 'a.png' });
    expect(start.status).toBe(201);

    const post = async (data: Buffer, contentType = 'image/png') => {
      const form = new FormData();
      for (const [k, v] of Object.entries(start.body.fields as Record<string, string>)) form.append(k, k === 'Content-Type' ? contentType : v);
      form.append('file', new Blob([new Uint8Array(data)], { type: contentType }), 'a.png');
      return fetch(start.body.url, { method: 'POST', body: form });
    };
    expect((await post(Buffer.concat([bytes, Buffer.alloc(3)]))).status).toBeGreaterThanOrEqual(400); // wrong size
    expect((await post(bytes, 'image/jpeg')).status).toBeGreaterThanOrEqual(400); // wrong type
    expect((await post(bytes)).status).toBe(204);

    const done = await request(server).post(`${base}/${start.body.asset_id}/complete`).set('Cookie', cookie);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'ready', width: 30, height: 20, content_type: 'image/png' });
    expect(Object.keys(done.body.variants).sort()).toEqual(['thumb', 'w1080']);
    expect((await fetch(done.body.variants.thumb.url)).status).toBe(200);
    const fetched = await fetch(done.body.url);
    expect(fetched.status).toBe(200); // the original is re-encoded without metadata, so the bytes may differ from the upload
  });

  it('listPrefixes / deletePrefix purge a whole organization prefix', async () => {
    const orgA = randomUUID();
    const orgB = randomUUID();
    for (const [org, n] of [[orgA, 3], [orgB, 1]] as const) {
      for (let i = 0; i < n; i++) await storage.put({ key: `purge/${org}/other/${randomUUID()}/original.png`, body: pngBytes(), contentType: 'image/png' });
    }
    expect((await storage.listPrefixes('purge/')).sort()).toEqual([`purge/${orgA}/`, `purge/${orgB}/`].sort());
    expect(await storage.deletePrefix(`purge/${orgA}/`)).toBe(3);
    expect(await storage.deletePrefix(`purge/${orgA}/`)).toBe(0); // nothing left (some S3 servers keep empty folder markers in listings)
    expect(await storage.deletePrefix(`purge/${orgB}/`)).toBe(1);
  });
});
