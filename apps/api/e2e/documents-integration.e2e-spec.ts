import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Document, MediaAsset, Membership, Role, User } from '../src/database/entities';
import { STORAGE_PORT } from '../src/media/storage.port';
import { FakeStorage } from '../src/media/testing/fake-storage';
import { pngBytes } from '../src/media/testing/fixtures';
import { pdfBytes } from './helpers/document-files';
import { cookieValue, createTestApp, TestApp, useIsolatedDatabase } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const TOKEN = 'doc-int-service-token';
type Acc = { cookie: string; orgId: string; userId: string };

/** Documentos F7: lectura /internal, vinculo con finanzas, cuotas y usos. BD propia: las cuotas y el claim son por organizacion/globales. */
describe('Documents integration (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let isolatedDb: { drop(): Promise<void> };
  const storage = new FakeStorage();
  const server = () => app.getHttpServer();
  const QUOTA_ENV = ['DOCUMENTS_QUOTA_MAX_DOCUMENTS', 'DOCUMENTS_QUOTA_MAX_BYTES', 'DOCUMENTS_QUOTA_MAX_UPLOADS_PER_DAY'] as const;

  async function register(label = 'int'): Promise<Acc> {
    const email = `${label}-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, orgId: m.organizationId, userId: user.id };
  }
  async function member(owner: Acc, role: Role): Promise<Acc> {
    const u = await register('member');
    await ds.getRepository(Membership).delete({ userId: u.userId });
    await ds.getRepository(Membership).save({ userId: u.userId, organizationId: owner.orgId, role });
    return { ...u, orgId: owner.orgId };
  }
  const media = (a: Acc) => `/api/v1/organizations/${a.orgId}/media`;
  const docs = (a: Acc) => `/api/v1/organizations/${a.orgId}/documents`;
  const internal = (r: request.Test) => r.set('X-Service-Token', TOKEN);
  const pdf = () => pdfBytes(`% unique ${randomUUID()}\n`);

  async function startUpload(a: Acc, bytes: Buffer, kind = 'business_document') {
    return request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind, content_type: 'application/pdf', size_bytes: bytes.length, filename: 'doc.pdf' });
  }
  async function newDoc(a: Acc, kind = 'business_document'): Promise<string> {
    const bytes = pdf();
    const up = await startUpload(a, bytes, kind);
    expect(up.status).toBe(201);
    storage.objects.set(up.body.fields.key, { body: bytes, contentType: 'application/pdf' });
    const done = await request(server()).post(`${media(a)}/${up.body.asset_id}/complete`).set('Cookie', a.cookie);
    expect(done.status).toBe(200);
    return done.body.id;
  }
  const classify = (id: string, patch: Partial<Document>) => ds.getRepository(Document).update({ mediaAssetId: id }, patch);

  beforeAll(async () => {
    isolatedDb = await useIsolatedDatabase('docint');
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    process.env.AGENT_CORE_SERVICE_TOKEN = TOKEN;
    process.env.DOCUMENTS_QUOTA_MAX_DOCUMENTS = '4';
    process.env.DOCUMENTS_QUOTA_MAX_BYTES = '100000';
    process.env.DOCUMENTS_QUOTA_MAX_UPLOADS_PER_DAY = '6';
    t = await createTestApp([{ provide: STORAGE_PORT, useValue: storage }]);
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
    delete process.env.AGENT_CORE_SERVICE_TOKEN;
    for (const k of QUOTA_ENV) delete process.env[k];
    await t.close();
    await isolatedDb.drop();
  });

  describe('GET /internal/tenants/{tenantId}/documents[/{id}]', () => {
    const list = (a: Acc, qs = '') => internal(request(server()).get(`/internal/tenants/${a.orgId}/documents${qs}`));
    const one = (a: Acc, id: string, qs = '') => internal(request(server()).get(`/internal/tenants/${a.orgId}/documents/${id}${qs}`));

    it('requires the service token and validates ids and filters', async () => {
      const a = await register();
      expect((await request(server()).get(`/internal/tenants/${a.orgId}/documents`)).status).toBe(401);
      expect((await request(server()).get(`/internal/tenants/${a.orgId}/documents`).set('X-Service-Token', 'bad')).status).toBe(403);
      expect((await list(a, '?limit=51')).status).toBe(422);
      expect((await list(a, '?category=nope')).status).toBe(422);
      expect((await list(a, '?exclude_sensitive=maybe')).status).toBe(422);
      expect((await internal(request(server()).get('/internal/tenants/not-a-uuid/documents'))).status).toBe(422);
      expect((await internal(request(server()).get(`/internal/tenants/${randomUUID()}/documents`))).status).toBe(404);
    });

    it('lists with filters, pagination and the documented shape; stays inside the tenant', async () => {
      const a = await register();
      const other = await register('other');
      const inv = await newDoc(a);
      const pay = await newDoc(a, 'report');
      const raw = await newDoc(a);
      const foreign = await newDoc(other);
      await classify(inv, { category: 'supplier_invoice', classificationStatus: 'classified', classificationConfidence: '0.930', vendor: 'Acme Supplies', amount: '1884.00', currency: 'MXN', periodFrom: '2026-12-01', periodTo: '2026-12-31', title: 'Factura' });
      await classify(pay, { category: 'payroll', classificationStatus: 'confirmed' });
      const res = await list(a);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(3);
      expect(res.body.items.map((i: { media_asset_id: string }) => i.media_asset_id)).not.toContain(foreign);
      const item = res.body.items.find((i: { media_asset_id: string }) => i.media_asset_id === inv);
      expect(item).toEqual({
        media_asset_id: inv, tenant_id: a.orgId, title: 'Factura', category: 'supplier_invoice', doc_type: null, period_from: '2026-12-01', period_to: '2026-12-31',
        vendor: 'Acme Supplies', amount: '1884.00', currency: 'MXN', classification_status: 'classified', classification_confidence: 0.93, extracted_meta: {}, created_by: a.userId,
        created_at: expect.any(String),
      });
      expect(Object.keys(item).sort()).toEqual(['amount', 'category', 'classification_confidence', 'classification_status', 'created_at', 'created_by', 'currency', 'doc_type', 'extracted_meta', 'media_asset_id', 'period_from', 'period_to', 'tenant_id', 'title', 'vendor']);
      expect((await list(a, '?category=payroll')).body.items.map((i: { media_asset_id: string }) => i.media_asset_id)).toEqual([pay]);
      expect((await list(a, '?status=pending')).body.items.map((i: { media_asset_id: string }) => i.media_asset_id)).toEqual([raw]);
      expect((await list(a, '?period_from=2026-12-15&period_to=2027-01-10')).body.items.map((i: { media_asset_id: string }) => i.media_asset_id)).toEqual([inv]);
      expect((await list(a, '?period_from=2027-02-01')).body.total).toBe(0);
      const page = await list(a, '?limit=2&offset=2');
      expect([page.body.items.length, page.body.total]).toEqual([1, 3]);
    });

    it('exclude_sensitive hides payroll, bank_statement and uncategorized documents; the detail answers 404', async () => {
      const a = await register();
      const ok = await newDoc(a);
      const pay = await newDoc(a);
      const bank = await newDoc(a);
      const none = await newDoc(a);
      await classify(ok, { category: 'expense_receipt' });
      await classify(pay, { category: 'payroll' });
      await classify(bank, { category: 'bank_statement' });
      const ids = (r: request.Response) => r.body.items.map((i: { media_asset_id: string }) => i.media_asset_id);
      expect(ids(await list(a)).sort()).toEqual([ok, pay, bank, none].sort());
      const safe = await list(a, '?exclude_sensitive=true');
      expect(ids(safe)).toEqual([ok]);
      expect(safe.body.total).toBe(1);
      expect((await one(a, pay)).status).toBe(200);
      for (const hidden of [pay, bank, none]) expect((await one(a, hidden, '?exclude_sensitive=true')).status).toBe(404);
      expect((await one(a, ok, '?exclude_sensitive=true')).body.category).toBe('expense_receipt');
    });

    it('detail is 404 for another tenant, unknown ids and deleted documents', async () => {
      const a = await register();
      const other = await register('other');
      const id = await newDoc(a);
      expect((await one(a, id)).status).toBe(200);
      expect((await one(other, id)).status).toBe(404);
      expect((await one(a, randomUUID())).status).toBe(404);
      await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      expect((await one(a, id)).status).toBe(404);
      expect((await list(a)).body.total).toBe(0);
    });
  });

  describe('quotas', () => {
    it('getDocumentQuota reports used/limit; viewer is forbidden, outsiders get 404', async () => {
      const a = await register();
      await newDoc(a);
      const res = await request(server()).get(`${docs(a)}/quota`).set('Cookie', a.cookie);
      expect(res.status).toBe(200);
      expect(res.body.documents).toEqual({ used: 1, limit: 4 });
      expect(res.body.uploads_today).toEqual({ used: 1, limit: 6 });
      expect(res.body.bytes.limit).toBe(100000);
      expect(res.body.bytes.used).toBeGreaterThan(0);
      expect((await request(server()).get(`${docs(a)}/quota`).set('Cookie', (await member(a, Role.viewer)).cookie)).status).toBe(403);
      expect((await request(server()).get(`${docs(a)}/quota`).set('Cookie', (await register('out')).cookie)).status).toBe(404);
      expect((await request(server()).get(`${docs(a)}/quota`)).status).toBe(401);
    });

    it('max_documents: 413 with code quota_exceeded; deleting frees the quota; images and other organizations are unaffected', async () => {
      const a = await register();
      const ids = [await newDoc(a), await newDoc(a), await newDoc(a), await newDoc(a)];
      const res = await startUpload(a, pdf());
      expect(res.status).toBe(413);
      expect(res.body).toEqual({ detail: expect.stringContaining('4 documentos'), code: 'quota_exceeded', quota: 'max_documents', limit: 4, used: 4 });
      expect((await request(server()).post(media(a)).set('Cookie', a.cookie).field('kind', 'other').attach('file', pngBytes(8, 8), { filename: 't.png', contentType: 'image/png' })).status).toBe(201);
      expect((await startUpload(await register('other'), pdf())).status).toBe(201);
      expect((await request(server()).delete(`${docs(a)}/${ids[0]}`).set('Cookie', a.cookie)).status).toBe(204);
      expect((await startUpload(a, pdf())).status).toBe(201);
    });

    it('max_bytes: 413 when the declared size would exceed the organization total', async () => {
      const a = await register();
      const big = Buffer.concat([pdf(), Buffer.alloc(60_000)]);
      expect((await startUpload(a, big)).status).toBe(201);
      const res = await startUpload(a, big);
      expect(res.status).toBe(413);
      expect(res.body).toMatchObject({ code: 'quota_exceeded', quota: 'max_bytes', limit: 100000, used: big.length });
      expect((await startUpload(a, pdf())).status).toBe(201); // aun cabe uno pequeno
    });

    it('max_uploads_per_day: 429 once the rolling 24 h window is full, even if documents were deleted or failed', async () => {
      const a = await register();
      for (let i = 0; i < 3; i++) expect((await startUpload(a, pdf())).status).toBe(201);
      const created = await ds.getRepository(MediaAsset).find({ where: { organizationId: a.orgId } });
      await ds.getRepository(MediaAsset).update(created.map((c) => c.id), { status: 'failed' }); // no ocupan documentos vivos, si cuentan como subidas
      for (let i = 0; i < 3; i++) expect((await startUpload(a, pdf())).status).toBe(201);
      const res = await startUpload(a, pdf());
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ code: 'quota_exceeded', quota: 'max_uploads_per_day', limit: 6, used: 6 });
      // las subidas de hace mas de 24 h salen de la ventana
      await ds.getRepository(MediaAsset).update(created.map((c) => c.id), { createdAt: new Date(Date.now() - 25 * 3600_000) });
      expect((await startUpload(a, pdf())).status).toBe(201);
    });
  });
});
