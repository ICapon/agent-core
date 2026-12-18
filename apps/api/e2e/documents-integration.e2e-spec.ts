import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Document, FinanceEntry, MediaAsset, MediaUsage, Membership, Role, User } from '../src/database/entities';
import { STORAGE_PORT } from '../src/media/storage.port';
import { FakeStorage } from '../src/media/testing/fake-storage';
import { pngBytes } from '../src/media/testing/fixtures';
import { pdfBytes } from './helpers/document-files';
import { cookieValue, createTestApp, TestApp, useIsolatedDatabase } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const TOKEN = 'doc-int-service-token';
type Acc = { cookie: string; orgId: string; userId: string };

/** Documentos F7 (KAN-324): lectura /internal, vinculo con finanzas, cuotas y usos. BD propia: las cuotas y el claim son por organizacion/globales. */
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
  const fin = (a: Acc, p = '') => `/api/v1/organizations/${a.orgId}/finance${p}`;
  const internal = (r: request.Test) => r.set('X-Service-Token', TOKEN);
  const pdf = () => pdfBytes(`% unique ${randomUUID()}\n`);

  async function startUpload(a: Acc, bytes: Buffer, kind = 'finance_document') {
    return request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind, content_type: 'application/pdf', size_bytes: bytes.length, filename: 'doc.pdf' });
  }
  async function newDoc(a: Acc, kind = 'finance_document'): Promise<string> {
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
      await classify(inv, { category: 'supplier_invoice', classificationStatus: 'classified', classificationConfidence: '0.930', vendor: 'Su Karne', amount: '1884.00', currency: 'MXN', periodFrom: '2026-12-01', periodTo: '2026-12-31', title: 'Factura' });
      await classify(pay, { category: 'payroll', classificationStatus: 'confirmed' });
      const res = await list(a);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(3);
      expect(res.body.items.map((i: { media_asset_id: string }) => i.media_asset_id)).not.toContain(foreign);
      const item = res.body.items.find((i: { media_asset_id: string }) => i.media_asset_id === inv);
      expect(item).toEqual({
        media_asset_id: inv, tenant_id: a.orgId, restaurant_id: null, title: 'Factura', category: 'supplier_invoice', doc_type: null, period_from: '2026-12-01', period_to: '2026-12-31',
        vendor: 'Su Karne', amount: '1884.00', currency: 'MXN', classification_status: 'classified', classification_confidence: 0.93, extracted_meta: {}, created_by: a.userId,
        created_at: expect.any(String),
      });
      expect(Object.keys(item).sort()).toEqual(['amount', 'category', 'classification_confidence', 'classification_status', 'created_at', 'created_by', 'currency', 'doc_type', 'extracted_meta', 'media_asset_id', 'period_from', 'period_to', 'restaurant_id', 'tenant_id', 'title', 'vendor']);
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

  describe('finance link', () => {
    async function setup() {
      const a = await register();
      const r = await request(server()).post('/api/v1/restaurants').set('Cookie', a.cookie).send({ organization_id: a.orgId, name: 'Birria', branches: [{ name: 'Centro' }] });
      const cats = (await request(server()).get(fin(a, '/categories')).set('Cookie', a.cookie)).body as { id: string; name: string }[];
      const methods = (await request(server()).get(fin(a, '/payment-methods')).set('Cookie', a.cookie)).body as { id: string }[];
      const entry = (receipt?: string | null) => ({
        restaurant_id: r.body.id,
        entries: [{ date: '2026-12-03', type: 'expense', amount: '100.00', category_id: cats.find((c) => c.name === 'Compras de insumos')!.id, payment_method_id: methods[0].id, ...(receipt ? { receipt_media_id: receipt } : {}) }],
      });
      return { a, entry };
    }
    const createEntry = (a: Acc, body: object, who: Acc = a) => request(server()).post(fin(a, '/entries')).set('Cookie', who.cookie).send(body);
    const usages = (id: string) => ds.getRepository(MediaUsage).countBy({ mediaAssetId: id });

    it('a finance_document classified as supplier_invoice/expense_receipt backs an entry, shows usages and blocks deletion; voiding frees it', async () => {
      const { a, entry } = await setup();
      for (const category of ['supplier_invoice', 'expense_receipt'] as const) {
        const id = await newDoc(a);
        await classify(id, { category, classificationStatus: 'classified' });
        const res = await createEntry(a, entry(id));
        expect([res.status, res.body.detail]).toEqual([201, undefined]);
        expect(res.body[0].receipt_media_id).toBe(id);
        const detail = await request(server()).get(`${docs(a)}/${id}`).set('Cookie', a.cookie);
        expect(detail.body.usage_count).toBe(1);
        expect(detail.body.usages).toEqual([{ owner_type: 'finance_entry', owner_id: res.body[0].id }]);
        expect((await request(server()).get(docs(a)).set('Cookie', a.cookie)).body.items.find((d: { media_asset_id: string }) => d.media_asset_id === id).usages).toBeUndefined();
        expect((await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(409);
        expect((await request(server()).delete(fin(a, `/entries/${res.body[0].id}`)).set('Cookie', a.cookie)).status).toBe(204);
        expect(await usages(id)).toBe(0);
        expect((await request(server()).get(`${docs(a)}/${id}`).set('Cookie', a.cookie)).body.usages).toEqual([]);
        expect((await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(204);
      }
    });

    it('rejects documents that are unclassified, of another category, sensitive, foreign or not ready (422) without writing anything', async () => {
      const { a, entry } = await setup();
      const other = await register('other');
      const unclassified = await newDoc(a);
      const contract = await newDoc(a);
      const payroll = await newDoc(a);
      const foreign = await newDoc(other);
      await classify(contract, { category: 'contract' });
      await classify(payroll, { category: 'payroll' });
      await classify(foreign, { category: 'supplier_invoice' });
      for (const bad of [unclassified, contract, payroll, foreign]) expect((await createEntry(a, entry(bad))).status).toBe(422);
      expect(await ds.getRepository(FinanceEntry).countBy({ organizationId: a.orgId })).toBe(0);
    });

    it('switching the receipt on update moves the usage and revalidates the new document', async () => {
      const { a, entry } = await setup();
      const first = await newDoc(a);
      const second = await newDoc(a);
      const bad = await newDoc(a);
      await classify(first, { category: 'expense_receipt' });
      await classify(second, { category: 'supplier_invoice' });
      await classify(bad, { category: 'tax_document' });
      const created = await createEntry(a, entry(first));
      const entryId = created.body[0].id;
      const patch = (receipt: string | null) => request(server()).patch(fin(a, `/entries/${entryId}`)).set('Cookie', a.cookie).send({ receipt_media_id: receipt });
      expect((await patch(bad)).status).toBe(422);
      expect(await usages(first)).toBe(1);
      expect((await patch(second)).status).toBe(200);
      expect([await usages(first), await usages(second)]).toEqual([0, 1]);
      expect((await patch(null)).status).toBe(200);
      expect(await usages(second)).toBe(0);
    });

    it('capture roles can link a non-sensitive document; a viewer cannot capture entries', async () => {
      const { a, entry } = await setup();
      const proposer = await member(a, Role.proposer);
      const id = await newDoc(proposer);
      await classify(id, { category: 'supplier_invoice' });
      expect((await createEntry(a, entry(id), proposer)).status).toBe(201);
      const viewer = await member(a, Role.viewer);
      const id2 = await newDoc(a);
      await classify(id2, { category: 'supplier_invoice' });
      expect((await createEntry(a, entry(id2), viewer)).status).toBe(403);
    });

    it('keeps accepting finance_receipt images (KAN-271 regression) and still rejects other image kinds', async () => {
      const { a, entry } = await setup();
      const up = await request(server()).post(media(a)).set('Cookie', a.cookie).field('kind', 'finance_receipt').attach('file', pngBytes(8, 8), { filename: 't.png', contentType: 'image/png' });
      expect(up.status).toBe(201);
      expect((await createEntry(a, entry(up.body.id))).status).toBe(201);
      const post = await request(server()).post(media(a)).set('Cookie', a.cookie).field('kind', 'marketing_post').attach('file', pngBytes(8, 8), { filename: 't.png', contentType: 'image/png' });
      expect((await createEntry(a, entry(post.body.id))).status).toBe(422);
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
      expect((await request(server()).post(media(a)).set('Cookie', a.cookie).field('kind', 'finance_receipt').attach('file', pngBytes(8, 8), { filename: 't.png', contentType: 'image/png' })).status).toBe(201);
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
