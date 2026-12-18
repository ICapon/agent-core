import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MediaAsset, Membership, Role, User } from '../src/database/entities';
import { MediaService } from '../src/media/media.service';
import { STORAGE_PORT } from '../src/media/storage.port';
import { FakeStorage } from '../src/media/testing/fake-storage';
import { jpegWithGps, pngBytes, realJpeg, SVG_BYTES } from '../src/media/testing/fixtures';
import sharp from 'sharp';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';

/** Image library (KAN-240 F1): multipart upload, validation, isolation by organization, roles, soft delete. */
describe('Media (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const storage = new FakeStorage();
  const server = () => app.getHttpServer();

  async function register(label = 'media') {
    const email = `${label}-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, orgId: m.organizationId, userId: user.id };
  }
  async function member(owner: { orgId: string }, role: Role) {
    const u = await register('member');
    await ds.getRepository(Membership).delete({ userId: u.userId });
    await ds.getRepository(Membership).save({ userId: u.userId, organizationId: owner.orgId, role });
    return u;
  }
  type Acc = { cookie: string; orgId: string };
  const base = (a: Acc) => `/api/v1/organizations/${a.orgId}/media`;
  const upload = (a: Acc, file: Buffer | null, fields: Record<string, string> = { kind: 'marketing_post' }, filename = 'promo.png', type = 'image/png') => {
    let r = request(server()).post(base(a)).set('Cookie', a.cookie);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return file ? r.attach('file', file, { filename, contentType: type }) : r;
  };

  beforeAll(async () => {
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    t = await createTestApp([{ provide: STORAGE_PORT, useValue: storage }]);
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
    await t.close();
  });
  beforeEach(() => {
    storage.failPut = false;
  });

  it('uploads a png, detects the real type and stores it under a deterministic key', async () => {
    const a = await register();
    const res = await upload(a, pngBytes(8, 6), { kind: 'marketing_post' }, '../../etc/promo birria.png');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      organization_id: a.orgId, kind: 'marketing_post', status: 'ready', content_type: 'image/png', width: 8, height: 6, visibility: 'private',
      original_filename: 'promo birria.png',
    });
    expect(Object.keys(res.body.variants).sort()).toEqual(['thumb', 'w1080']);
    expect(res.body.variants.thumb.url).toContain('/thumb.webp');
    expect(res.body.checksum_sha256).toMatch(/^[0-9a-f]{64}$/);
    const row = await ds.getRepository(MediaAsset).findOneByOrFail({ id: res.body.id });
    expect(row.objectKey).toBe(`local/${a.orgId}/marketing_post/${res.body.id}/original.png`);
    expect(storage.objects.get(row.objectKey)?.contentType).toBe('image/png');
    expect(res.body.url).toContain(row.objectKey);
  });

  it('ignores the declared mime/extension: a jpeg sent as .png is stored as jpeg', async () => {
    const a = await register();
    const res = await upload(a, await realJpeg(), { kind: 'other' }, 'x.png', 'image/png');
    expect(res.status).toBe(201);
    expect(res.body.content_type).toBe('image/jpeg');
    const row = await ds.getRepository(MediaAsset).findOneByOrFail({ id: res.body.id });
    expect(row.objectKey.endsWith('/original.jpg')).toBe(true);
  });

  it('rejects svg and non-images with 415, and a missing file / bad kind with 422', async () => {
    const a = await register();
    expect((await upload(a, SVG_BYTES, { kind: 'other' }, 'x.svg', 'image/svg+xml')).status).toBe(415);
    expect((await upload(a, Buffer.from('plain text'), { kind: 'other' }, 'x.png', 'image/png')).status).toBe(415);
    expect((await upload(a, null, { kind: 'other' })).status).toBe(422);
    expect((await upload(a, pngBytes(), { kind: 'nope' })).status).toBe(422);
  });

  it('rejects files over MEDIA_MAX_BYTES with 413 and stores nothing', async () => {
    const a = await register();
    const before = storage.objects.size;
    const big = Buffer.concat([pngBytes(), Buffer.alloc(10 * 1024 * 1024 + 1)]);
    expect((await upload(a, big, { kind: 'other' })).status).toBe(413);
    expect(storage.objects.size).toBe(before);
  });

  it('forces finance_receipt to private and validates the restaurant belongs to the client', async () => {
    const a = await register();
    const r = await upload(a, pngBytes(), { kind: 'finance_receipt', visibility: 'public' });
    expect(r.status).toBe(201);
    expect(r.body.visibility).toBe('private');
    expect((await upload(a, pngBytes(), { kind: 'other', restaurant_id: randomUUID() })).status).toBe(422);
  });

  it('does not leave an orphan row when S3 fails', async () => {
    const a = await register();
    storage.failPut = true;
    const res = await upload(a, pngBytes(), { kind: 'other' });
    expect(res.status).toBe(500);
    expect(await ds.getRepository(MediaAsset).countBy({ organizationId: a.orgId })).toBe(0);
  });

  it('lists with kind filter and pagination, and reads detail + url', async () => {
    const a = await register();
    const ids: string[] = [];
    for (const kind of ['marketing_post', 'marketing_post', 'menu_item']) ids.push((await upload(a, pngBytes(), { kind })).body.id);
    const all = await request(server()).get(base(a)).set('Cookie', a.cookie);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    const filtered = await request(server()).get(`${base(a)}?kind=marketing_post&limit=1`).set('Cookie', a.cookie);
    expect(filtered.body.total).toBe(2);
    expect(filtered.body.items).toHaveLength(1);
    const one = await request(server()).get(`${base(a)}/${ids[0]}`).set('Cookie', a.cookie);
    expect(one.status).toBe(200);
    expect(one.body.id).toBe(ids[0]);
    const url = await request(server()).get(`${base(a)}/${ids[0]}/url`).set('Cookie', a.cookie);
    expect(url.status).toBe(200);
    expect(url.body).toMatchObject({ expires_in: 300 });
    expect(url.body.url).toContain(`/${ids[0]}/original.png`);
  });

  it('isolates organizations: another client gets 404 and sees nothing', async () => {
    const a = await register('a');
    const b = await register('b');
    const { id } = (await upload(a, pngBytes())).body;
    expect((await request(server()).get(`${base(b)}/${id}`).set('Cookie', b.cookie)).status).toBe(404);
    // b asking through a's organization is not a member
    expect((await request(server()).get(`${base(a)}/${id}`).set('Cookie', b.cookie)).status).toBe(404);
    expect((await request(server()).get(base(b)).set('Cookie', b.cookie)).body).toEqual({ items: [], total: 0 });
    expect((await request(server()).delete(`${base(b)}/${id}`).set('Cookie', b.cookie)).status).toBe(404);
  });

  it('applies roles: approver/proposer only finance receipts, viewer nothing', async () => {
    const owner = await register();
    const approver = { ...(await member(owner, Role.approver)), orgId: owner.orgId };
    const viewer = { ...(await member(owner, Role.viewer)), orgId: owner.orgId };
    const post = (await upload(owner, pngBytes(), { kind: 'marketing_post' })).body.id as string;
    const receipt = (await upload(approver, pngBytes(), { kind: 'finance_receipt' }));
    expect(receipt.status).toBe(201);
    expect((await upload(approver, pngBytes(), { kind: 'marketing_post' })).status).toBe(403);
    // approver only sees receipts; the marketing post looks missing
    const list = await request(server()).get(base(owner)).set('Cookie', approver.cookie);
    expect(list.body.items.map((i: { kind: string }) => i.kind)).toEqual(['finance_receipt']);
    expect((await request(server()).get(`${base(owner)}/${post}`).set('Cookie', approver.cookie)).status).toBe(404);
    expect((await request(server()).delete(`${base(owner)}/${post}`).set('Cookie', approver.cookie)).status).toBe(404);
    expect((await request(server()).delete(`${base(owner)}/${receipt.body.id}`).set('Cookie', approver.cookie)).status).toBe(204);
    // viewer
    expect((await request(server()).get(base(owner)).set('Cookie', viewer.cookie)).status).toBe(403);
    expect((await upload(viewer, pngBytes(), { kind: 'finance_receipt' })).status).toBe(403);
  });

  it('soft-deletes: the image disappears from list/detail but the row stays', async () => {
    const a = await register();
    const { id } = (await upload(a, pngBytes())).body;
    expect((await request(server()).delete(`${base(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(204);
    expect((await request(server()).get(`${base(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(404);
    expect((await request(server()).get(base(a)).set('Cookie', a.cookie)).body.total).toBe(0);
    const row = await ds.getRepository(MediaAsset).findOneByOrFail({ id });
    expect(row.status).toBe('deleted');
    expect(row.deletedAt).not.toBeNull();
  });

  it('requires authentication and a valid uuid', async () => {
    const a = await register();
    expect((await request(server()).get(base(a))).status).toBe(401);
    expect((await request(server()).get(`${base(a)}/not-a-uuid`).set('Cookie', a.cookie)).status).toBe(422);
  });

  describe('normalization (F4)', () => {
    it('strips GPS/EXIF from the stored original and generates thumb + w1080', async () => {
      const a = await register();
      const res = await upload(a, await jpegWithGps(1600, 900), { kind: 'marketing_post' }, 'foto.jpg', 'image/jpeg');
      expect(res.status).toBe(201);
      const key = `local/${a.orgId}/marketing_post/${res.body.id}`;
      const original = storage.objects.get(`${key}/original.jpg`)!.body;
      expect((await sharp(original).metadata()).exif).toBeUndefined();
      expect(original.includes(Buffer.from('TestCam'))).toBe(false);
      expect(res.body.variants.thumb).toMatchObject({ w: 320, h: 320 });
      expect(res.body.variants.w1080).toMatchObject({ w: 1080, h: 608 });
      expect((await sharp(storage.objects.get(`${key}/thumb.webp`)!.body).metadata()).format).toBe('webp');
      expect(res.body.size_bytes).toBe(original.length);
    });

    it('rejects a file with image magic bytes that cannot be decoded (415) and stores nothing', async () => {
      const a = await register();
      const before = storage.objects.size;
      const broken = Buffer.concat([(await realJpeg()).subarray(0, 200), Buffer.alloc(80, 1)]);
      expect((await upload(a, broken, { kind: 'other' }, 'x.jpg', 'image/jpeg')).status).toBe(415);
      expect(storage.objects.size).toBe(before);
    });

    it('removes GPS from direct uploads too (the object is rewritten on complete)', async () => {
      const a = await register();
      const photo = await jpegWithGps(500, 300);
      const start = await request(server()).post(`${base(a)}/uploads`).set('Cookie', a.cookie).send({ kind: 'finance_receipt', content_type: 'image/jpeg', size_bytes: photo.length, filename: 'r.jpg' });
      storage.objects.set(start.body.fields.key, { body: photo, contentType: 'image/jpeg' });
      const done = await request(server()).post(`${base(a)}/${start.body.asset_id}/complete`).set('Cookie', a.cookie);
      expect(done.status).toBe(200);
      expect((await sharp(storage.objects.get(start.body.fields.key)!.body).metadata()).exif).toBeUndefined();
      expect(done.body.variants.thumb).toBeDefined();
    });

    it('failure storing a variant leaves no objects and no row', async () => {
      const a = await register();
      const before = storage.objects.size;
      const orig = storage.put.bind(storage);
      let n = 0;
      storage.put = async (i) => { if (++n === 2) throw new Error('variant boom'); return orig(i); };
      try {
        expect((await upload(a, pngBytes(30, 30))).status).toBe(500);
      } finally {
        storage.put = orig;
      }
      expect(storage.objects.size).toBe(before);
      expect(await ds.getRepository(MediaAsset).countBy({ organizationId: a.orgId })).toBe(0);
    });
  });

  describe('direct upload (presigned POST)', () => {
    const start = (a: Acc, body: Record<string, unknown>) => request(server()).post(`${base(a)}/uploads`).set('Cookie', a.cookie).send(body);
    const complete = (a: Acc, id: string) => request(server()).post(`${base(a)}/${id}/complete`).set('Cookie', a.cookie);
    const png = pngBytes(20, 10);
    const body = (over: Record<string, unknown> = {}) => ({ kind: 'marketing_post', content_type: 'image/png', size_bytes: png.length, filename: 'a.png', ...over });

    it('creates a pending asset bound to key, type and exact size, then completes it', async () => {
      const a = await register();
      const res = await start(a, body());
      expect(res.status).toBe(201);
      const id = res.body.asset_id as string;
      const key = `local/${a.orgId}/marketing_post/${id}/original.png`;
      expect(res.body.fields.key).toBe(key);
      expect(res.body.expires_in).toBe(300);
      expect(storage.lastPost).toMatchObject({ key, contentType: 'image/png', minBytes: png.length, maxBytes: png.length });
      expect((await ds.getRepository(MediaAsset).findOneByOrFail({ id })).status).toBe('pending');
      // pending assets are not listed
      expect((await request(server()).get(base(a)).set('Cookie', a.cookie)).body.total).toBe(0);
      expect((await complete(a, id)).status).toBe(409); // not uploaded yet

      storage.objects.set(key, { body: png, contentType: 'image/png' }); // the browser uploads to S3
      const done = await complete(a, id);
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ id, status: 'ready', content_type: 'image/png', width: 20, height: 10 });
      expect(Object.keys(done.body.variants).sort()).toEqual(['thumb', 'w1080']);
      expect(storage.objects.has(`local/${a.orgId}/marketing_post/${id}/thumb.webp`)).toBe(true);
      expect((await complete(a, id)).status).toBe(200); // idempotent
      expect((await request(server()).get(base(a)).set('Cookie', a.cookie)).body.total).toBe(1);
    });

    it('rejects bad declarations: type 415, size 413, restaurant 422, role 403', async () => {
      const a = await register();
      expect((await start(a, body({ content_type: 'image/svg+xml' }))).status).toBe(415);
      expect((await start(a, body({ size_bytes: 10 * 1024 * 1024 + 1 }))).status).toBe(413);
      expect((await start(a, body({ restaurant_id: randomUUID() }))).status).toBe(422);
      expect((await start(a, body({ size_bytes: 0 }))).status).toBe(422);
      const viewer = { ...(await member(a, Role.viewer)), orgId: a.orgId };
      expect((await start(viewer, body({ kind: 'finance_receipt' }))).status).toBe(403);
    });

    it('fails and deletes the object when the size or content do not match what was declared', async () => {
      const a = await register();
      const mk = async () => {
        const r = await start(a, body());
        return { id: r.body.asset_id as string, key: r.body.fields.key as string };
      };
      const wrongSize = await mk();
      storage.objects.set(wrongSize.key, { body: Buffer.concat([png, Buffer.alloc(5)]), contentType: 'image/png' });
      expect((await complete(a, wrongSize.id)).status).toBe(422);
      expect(storage.objects.has(wrongSize.key)).toBe(false);
      expect((await ds.getRepository(MediaAsset).findOneByOrFail({ id: wrongSize.id })).status).toBe('failed');
      expect((await complete(a, wrongSize.id)).status).toBe(409);

      const wrongType = await mk();
      storage.objects.set(wrongType.key, { body: Buffer.from('x'.repeat(png.length)), contentType: 'image/png' });
      expect((await complete(a, wrongType.id)).status).toBe(415);
      expect(storage.objects.has(wrongType.key)).toBe(false);

      const jpg = await realJpeg();
      const sized = await start(a, body({ size_bytes: jpg.length }));
      storage.objects.set(sized.body.fields.key, { body: jpg, contentType: 'image/png' });
      const r = await complete(a, sized.body.asset_id);
      expect(r.status).toBe(415); // jpeg bytes under a png declaration never become ready
      expect((await ds.getRepository(MediaAsset).findOneByOrFail({ id: sized.body.asset_id })).status).toBe('failed');
    });

    it('isolates complete by organization and by role', async () => {
      const a = await register('a');
      const b = await register('b');
      const id = (await start(a, body())).body.asset_id as string;
      expect((await complete(b, id)).status).toBe(404);
      expect((await request(server()).post(`${base(a)}/${id}/complete`).set('Cookie', b.cookie)).status).toBe(404);
      const approver = { ...(await member(a, Role.approver)), orgId: a.orgId };
      expect((await complete(approver, id)).status).toBe(404); // marketing_post is invisible to approver
    });

    it('expires stale pending uploads: marks them failed and deletes the object', async () => {
      const a = await register();
      const r = await start(a, body());
      const key = r.body.fields.key as string;
      storage.objects.set(key, { body: png, contentType: 'image/png' });
      const media = app.get(MediaService);
      expect(await media.expirePending(new Date())).toBe(0); // too fresh (other tests' pendings are fresh too)
      const later = new Date(Date.now() + 31 * 60_000);
      expect(await media.expirePending(later)).toBeGreaterThanOrEqual(1);
      expect((await ds.getRepository(MediaAsset).findOneByOrFail({ id: r.body.asset_id })).status).toBe('failed');
      expect(storage.objects.has(key)).toBe(false);
      expect((await complete(a, r.body.asset_id)).status).toBe(409);
    });
  });

  describe('usages, purge and reconciliation (F3)', () => {
    const media = () => app.get(MediaService);

    it('blocks deleting an image in use with 409 and shows usage_count; frees it after detach', async () => {
      const a = await register();
      const { id } = (await upload(a, pngBytes())).body;
      await media().attachUsage(a.orgId, id, 'marketing_post', 'post-1');
      await media().attachUsage(a.orgId, id, 'marketing_post', 'post-1'); // idempotent
      await media().attachUsage(a.orgId, id, 'menu_item', 'item-9');
      expect((await request(server()).get(`${base(a)}/${id}`).set('Cookie', a.cookie)).body.usage_count).toBe(2);
      expect((await request(server()).get(base(a)).set('Cookie', a.cookie)).body.items[0].usage_count).toBe(2);
      const blocked = await request(server()).delete(`${base(a)}/${id}`).set('Cookie', a.cookie);
      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toContain('2 referencias');
      await media().detachUsage(id, 'marketing_post', 'post-1');
      expect((await request(server()).delete(`${base(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(409);
      await media().detachUsage(id, 'menu_item', 'item-9');
      expect((await request(server()).delete(`${base(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(204);
    });

    it('does not let another organization attach usages to an image', async () => {
      const a = await register('a');
      const b = await register('b');
      const { id } = (await upload(a, pngBytes())).body;
      await expect(media().attachUsage(b.orgId, id, 'x', '1')).rejects.toThrow(/no existe/);
    });

    it('hard-purges deleted assets after the retention period (object, then row)', async () => {
      const a = await register();
      const { id } = (await upload(a, pngBytes())).body;
      const key = (await ds.getRepository(MediaAsset).findOneByOrFail({ id })).objectKey;
      await request(server()).delete(`${base(a)}/${id}`).set('Cookie', a.cookie);
      expect(await media().purgeDeleted(new Date())).toBe(0); // inside retention
      expect(storage.objects.has(key)).toBe(true);
      expect(await media().purgeDeleted(new Date(Date.now() + 8 * 86_400_000))).toBeGreaterThanOrEqual(1);
      expect(storage.objects.has(key)).toBe(false);
      expect(await ds.getRepository(MediaAsset).countBy({ id })).toBe(0);
    });

    it('deleting the organization purges its S3 prefix (and only its own)', async () => {
      const a = await register('a');
      const b = await register('b');
      const mine = (await upload(a, pngBytes())).body.id as string;
      const theirs = (await upload(b, pngBytes())).body.id as string;
      const prefix = (o: Acc) => `local/${o.orgId}/`;
      expect([...storage.objects.keys()].some((k) => k.startsWith(prefix(a)))).toBe(true);
      const del = await request(server()).delete(`/api/v1/tenants/${a.orgId}`).set('Cookie', a.cookie);
      expect(del.status).toBeLessThan(300);
      expect([...storage.objects.keys()].some((k) => k.startsWith(prefix(a)))).toBe(false);
      expect([...storage.objects.keys()].some((k) => k.startsWith(prefix(b)))).toBe(true);
      expect(await ds.getRepository(MediaAsset).countBy({ id: mine })).toBe(0);
      expect(await ds.getRepository(MediaAsset).countBy({ id: theirs })).toBe(1);
    });

    it('reconciler purges prefixes of organizations deleted while S3 was down', async () => {
      const a = await register();
      await upload(a, pngBytes());
      storage.failDeletePrefix = true;
      expect((await request(server()).delete(`/api/v1/tenants/${a.orgId}`).set('Cookie', a.cookie)).status).toBeLessThan(300); // still deletes the org
      storage.failDeletePrefix = false;
      expect([...storage.objects.keys()].some((k) => k.startsWith(`local/${a.orgId}/`))).toBe(true); // orphan left behind
      const live = await register('live');
      await upload(live, pngBytes());
      expect(await media().reconcileOrphans()).toBeGreaterThanOrEqual(1);
      expect([...storage.objects.keys()].some((k) => k.startsWith(`local/${a.orgId}/`))).toBe(false);
      expect([...storage.objects.keys()].some((k) => k.startsWith(`local/${live.orgId}/`))).toBe(true); // live orgs untouched
    });
  });
});
