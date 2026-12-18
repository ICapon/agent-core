import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Document, MediaAsset, MediaUsage, Membership, Role, User } from '../src/database/entities';
import { MediaService } from '../src/media/media.service';
import { STORAGE_PORT } from '../src/media/storage.port';
import { FakeStorage } from '../src/media/testing/fake-storage';
import { pngBytes } from '../src/media/testing/fixtures';
import { csvBytes, csvWithNul, docBytes, docxBytes, elfBytes, msgBytes, pdfBytes, xlsBytes, xlsmBytes, xlsWithMacrosBytes, xlsxBytes, zipBombBytes } from './helpers/document-files';
import { cookieValue, createTestApp, TestApp, useIsolatedDatabase } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const TOKEN = 'doc-service-token';

/** Documentos (KAN-318): subida por media, API publica /documents y cola /internal. */
describe('Documents (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const storage = new FakeStorage();
  const server = () => app.getHttpServer();
  type Acc = { cookie: string; orgId: string; userId: string };

  async function register(label = 'doc'): Promise<Acc> {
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

  /** Flujo completo: createMediaUpload -> "navegador" sube a S3 (FakeStorage) -> completeMediaUpload. */
  async function uploadDoc(a: Acc, bytes: Buffer, contentType: string, kind = 'finance_document', filename = 'doc.pdf') {
    const up = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind, content_type: contentType, size_bytes: bytes.length, filename });
    if (up.status !== 201) return up;
    storage.objects.set(up.body.fields.key, { body: bytes, contentType });
    return request(server()).post(`${media(a)}/${up.body.asset_id}/complete`).set('Cookie', a.cookie);
  }
  const pdf = (n = 0) => pdfBytes(`% unique ${n}-${randomUUID()}\n`);
  async function newDoc(a: Acc, kind = 'finance_document'): Promise<string> {
    const res = await uploadDoc(a, pdf(), 'application/pdf', kind);
    expect(res.status).toBe(200);
    return res.body.id;
  }

  let isolatedDb: { drop(): Promise<void> };
  beforeAll(async () => {
    // BD exclusiva: `purgeDeleted` y el claim de jobs son globales y contarian filas de otras ejecuciones (flaky).
    isolatedDb = await useIsolatedDatabase('docs');
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    process.env.AGENT_CORE_SERVICE_TOKEN = TOKEN;
    t = await createTestApp([{ provide: STORAGE_PORT, useValue: storage }]);
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
    delete process.env.AGENT_CORE_SERVICE_TOKEN;
    await t.close();
    await isolatedDb.drop();
  });

  describe('upload through media', () => {
    it('accepts pdf, docx, xlsx and csv, creates the documents row as pending and stores sha256', async () => {
      const a = await register();
      for (const [bytes, type, ext] of [[pdf(), 'application/pdf', 'pdf'], [docxBytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
        [xlsxBytes(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'], [csvBytes(), 'text/csv', 'csv']] as const) {
        const res = await uploadDoc(a, bytes, type, 'report', `f.${ext}`);
        expect([res.status, res.body.detail]).toEqual([200, undefined]);
        expect(res.body).toMatchObject({ kind: 'report', content_type: type, visibility: 'private', width: null, variants: {} });
        expect(res.body.checksum_sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(res.body.url).toContain(`original.${ext}`);
        const doc = await request(server()).get(`${docs(a)}/${res.body.id}`).set('Cookie', a.cookie);
        expect(doc.status).toBe(200);
        expect(doc.body).toMatchObject({ classification_status: 'pending', category: null, index_status: 'none', kind: 'report', usage_count: 0 });
        expect(doc.body.media.id).toBe(res.body.id);
      }
    });

    it('accepts .xls (OLE2 workbook) and resolves application/vnd.ms-excel by extension and content (KAN-324)', async () => {
      const a = await register();
      const xls = await uploadDoc(a, xlsBytes(), 'application/vnd.ms-excel', 'report', 'ventas.xls');
      expect([xls.status, xls.body.detail]).toEqual([200, undefined]);
      expect(xls.body).toMatchObject({ content_type: 'application/vnd.ms-excel', visibility: 'private', width: null });
      expect(xls.body.url).toContain('original.xls');
      // Windows manda csv como application/vnd.ms-excel: por extension se trata como text/csv y se verifica por contenido
      const csv = await uploadDoc(a, csvBytes(), 'application/vnd.ms-excel', 'report', 'ventas.csv');
      expect([csv.status, csv.body.detail]).toEqual([200, undefined]);
      expect(csv.body).toMatchObject({ content_type: 'text/csv' });
      expect(csv.body.url).toContain('original.csv');
      // un csv declarado .xls no pasa la firma OLE2 (415) y un .xls binario declarado csv tampoco
      expect((await uploadDoc(a, Buffer.concat([csvBytes(), Buffer.from('x\n')]), 'application/vnd.ms-excel', 'report', 'falso.xls')).status).toBe(415);
      expect((await uploadDoc(a, xlsBytes(), 'text/csv', 'report', 'falso.csv')).status).toBe(415);
    });

    it('accepts an .xlsx saved with a .xls extension (and the reverse) and stores the REAL detected type (KAN-324)', async () => {
      const a = await register();
      // muchos sistemas exportan un .xlsx con extension .xls: se acepta y el tipo guardado es el detectado (para que el extractor lo lea bien)
      const xlsxAsXls = await uploadDoc(a, xlsxBytes(), 'application/vnd.ms-excel', 'report', 'REPORTE-NOVIEMBRE.XLS');
      expect([xlsxAsXls.status, xlsxAsXls.body.detail]).toEqual([200, undefined]);
      expect(xlsxAsXls.body).toMatchObject({ content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      // al reves: un .xls binario declarado como xlsx
      const xlsAsXlsx = await uploadDoc(a, xlsBytes(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'report', 'ventas.xlsx');
      expect([xlsAsXlsx.status, xlsAsXlsx.body.detail]).toEqual([200, undefined]);
      expect(xlsAsXlsx.body).toMatchObject({ content_type: 'application/vnd.ms-excel' });
      // el cruce NO se extiende a otros tipos: un PDF o un docx declarados como .xls siguen rechazados
      expect((await uploadDoc(a, pdfBytes(), 'application/vnd.ms-excel', 'report', 'falso.xls')).status).toBe(415);
      expect((await uploadDoc(a, docxBytes(), 'application/vnd.ms-excel', 'report', 'falso2.xls')).status).toBe(415);
    });

    it('rejects .doc/.msg containers, xls with macros, truncated xls and non-xls extensions with ms-excel (KAN-324)', async () => {
      const a = await register();
      const doc = await uploadDoc(a, docBytes(), 'application/vnd.ms-excel', 'report', 'a.xls');
      expect(doc.status).toBe(415);
      expect((await uploadDoc(a, msgBytes(), 'application/vnd.ms-excel', 'report', 'a.xls')).status).toBe(415);
      const macro = await uploadDoc(a, xlsWithMacrosBytes(), 'application/vnd.ms-excel', 'report', 'macros.xls');
      expect([macro.status, macro.body.detail]).toEqual([415, expect.stringContaining('macros')]);
      expect((await uploadDoc(a, xlsBytes().subarray(0, 700), 'application/vnd.ms-excel', 'report', 'roto.xls')).status).toBe(422);
      const wrongExt = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie)
        .send({ kind: 'report', content_type: 'application/vnd.ms-excel', size_bytes: 10, filename: 'a.doc' });
      expect(wrongExt.status).toBe(415);
      const docMime = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie)
        .send({ kind: 'report', content_type: 'application/msword', size_bytes: 10, filename: 'a.doc' });
      expect(docMime.status).toBe(415);
      // xls bajo un kind de imagen tampoco
      expect((await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie)
        .send({ kind: 'marketing_post', content_type: 'application/vnd.ms-excel', size_bytes: 10, filename: 'a.xls' })).status).toBe(415);
    });

    it('accepts an image under a document kind, without variants', async () => {
      const a = await register();
      const res = await uploadDoc(a, pngBytes(8, 6), 'image/png', 'finance_document', 'ticket.png');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ content_type: 'image/png', width: 8, height: 6, variants: {} });
    });

    it('rejects macros, other formats, executables, zip bombs and binary text', async () => {
      const a = await register();
      const xlsm = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie)
        .send({ kind: 'report', content_type: 'application/vnd.ms-excel.sheet.macroEnabled.12', size_bytes: 10, filename: 'a.xlsm' });
      expect(xlsm.status).toBe(415);
      const macro = await uploadDoc(a, xlsmBytes(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      expect([macro.status, macro.body.detail]).toEqual([415, expect.any(String)]);
      expect((await uploadDoc(a, elfBytes(), 'application/pdf')).status).toBe(415);
      expect((await uploadDoc(a, zipBombBytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).status).toBe(422);
      expect((await uploadDoc(a, csvWithNul(), 'text/csv')).status).toBe(415);
      const rtf = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind: 'report', content_type: 'application/rtf', size_bytes: 10, filename: 'a.rtf' });
      expect(rtf.status).toBe(415);
      // un pdf bajo un kind de imagen tampoco
      const bad = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind: 'marketing_post', content_type: 'application/pdf', size_bytes: 10, filename: 'a.pdf' });
      expect(bad.status).toBe(415);
      const failed = await ds.getRepository(MediaAsset).count({ where: { organizationId: a.orgId, status: 'failed' } });
      expect(failed).toBe(4);
    });

    it('enforces the document size limit and private visibility', async () => {
      const a = await register();
      const big = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind: 'report', content_type: 'application/pdf', size_bytes: 26214401, filename: 'a.pdf' });
      expect(big.status).toBe(413);
      const pub = await request(server()).post(`${media(a)}/uploads`).set('Cookie', a.cookie).send({ kind: 'report', content_type: 'application/pdf', size_bytes: 10, filename: 'a.pdf', visibility: 'public' });
      expect(pub.status).toBe(422);
    });

    it('rejects the multipart upload for document kinds', async () => {
      const a = await register();
      const res = await request(server()).post(media(a)).set('Cookie', a.cookie).field('kind', 'report').attach('file', pdf(), { filename: 'a.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(422);
    });

    it('dedupes by sha256 within the organization (409 with the existing id) but not across organizations', async () => {
      const a = await register();
      const b = await register();
      const bytes = pdf();
      const first = await uploadDoc(a, bytes, 'application/pdf');
      expect(first.status).toBe(200);
      const dup = await uploadDoc(a, bytes, 'application/pdf', 'report');
      expect(dup.status).toBe(409);
      expect(dup.body.detail).toContain(`id: ${first.body.id}`);
      expect((await uploadDoc(b, bytes, 'application/pdf')).status).toBe(200);
    });
  });

  describe('media isolation', () => {
    it('hides document kinds from listMedia, getMedia, getMediaUrl and deleteMedia', async () => {
      const a = await register();
      const id = await newDoc(a, 'report');
      const list = await request(server()).get(`${media(a)}?kind=report`).set('Cookie', a.cookie);
      expect(list.body).toEqual({ items: [], total: 0 });
      expect((await request(server()).get(media(a)).set('Cookie', a.cookie)).body.items).toEqual([]);
      for (const r of [request(server()).get(`${media(a)}/${id}`), request(server()).get(`${media(a)}/${id}/url`), request(server()).delete(`${media(a)}/${id}`)]) {
        expect((await r.set('Cookie', a.cookie)).status).toBe(404);
      }
    });
  });

  describe('public API', () => {
    it('lists with filters, search and period overlap', async () => {
      const a = await register();
      const id1 = await newDoc(a);
      const id2 = await newDoc(a, 'report');
      await ds.getRepository(Document).update({ mediaAssetId: id1 }, { category: 'supplier_invoice', title: 'Factura Su Karne', vendor: 'Su Karne', periodFrom: '2026-12-01', periodTo: '2026-12-31', classificationStatus: 'classified' });
      await ds.getRepository(Document).update({ mediaAssetId: id2 }, { category: 'sales_report', title: '100% ventas_nov', periodFrom: '2026-11-01', periodTo: '2026-11-30' });
      const get = (qs: string) => request(server()).get(`${docs(a)}?${qs}`).set('Cookie', a.cookie).then((r) => r.body);
      expect((await get('')).total).toBe(2);
      expect((await get('category=supplier_invoice')).items.map((i: { media_asset_id: string }) => i.media_asset_id)).toEqual([id1]);
      expect((await get('classification_status=classified')).total).toBe(1);
      expect((await get('kind=report')).items[0].media_asset_id).toBe(id2);
      expect((await get('period_from=2026-12-15&period_to=2027-01-15')).items.map((i: { media_asset_id: string }) => i.media_asset_id)).toEqual([id1]);
      expect((await get('period_from=2026-10-01&period_to=2026-12-31')).total).toBe(2);
      expect((await get('q=karne')).total).toBe(1);
      expect((await get('q=100%25')).total).toBe(1);
      expect((await get('q=%25')).total).toBe(1); // el % se trata literal
      expect((await get('limit=1')).items).toHaveLength(1);
      const bad = await request(server()).get(`${docs(a)}?category=nope`).set('Cookie', a.cookie);
      expect(bad.status).toBe(422);
    });

    it('applies roles: sensitive categories and uncategorized ownership, viewer forbidden, 404 for outsiders', async () => {
      const owner = await register();
      const proposer = await member(owner, Role.proposer);
      const other = await member(owner, Role.approver);
      const viewer = await member(owner, Role.viewer);
      const outsider = await register();
      const own = await newDoc(proposer);
      const ownerDoc = await newDoc(owner);
      const sensitive = await newDoc(owner);
      const visible = await newDoc(owner);
      await ds.getRepository(Document).update({ mediaAssetId: sensitive }, { category: 'payroll' });
      await ds.getRepository(Document).update({ mediaAssetId: visible }, { category: 'contract' });
      const ids = async (a: Acc) => (await request(server()).get(docs(a)).set('Cookie', a.cookie)).body.items.map((i: { media_asset_id: string }) => i.media_asset_id).sort();
      expect(await ids(owner)).toEqual([own, ownerDoc, sensitive, visible].sort());
      expect(await ids(proposer)).toEqual([own, visible].sort());
      expect(await ids(other)).toEqual([visible]);
      expect((await request(server()).get(docs(viewer)).set('Cookie', viewer.cookie)).status).toBe(403);
      expect((await request(server()).get(docs(owner)).set('Cookie', outsider.cookie)).status).toBe(404);
      expect((await request(server()).get(`${docs(proposer)}/${sensitive}`).set('Cookie', proposer.cookie)).status).toBe(404);
      expect((await request(server()).get(`${docs(other)}/${own}`).set('Cookie', other.cookie)).status).toBe(404);
      // captura puede subir
      expect((await uploadDoc(proposer, pdf(), 'application/pdf')).status).toBe(200);
      expect((await uploadDoc(viewer, pdf(), 'application/pdf', 'report')).status).toBe(403);
      // no puede asignar categoria sensible
      const assign = await request(server()).patch(`${docs(proposer)}/${own}`).set('Cookie', proposer.cookie).send({ category: 'payroll' });
      expect(assign.status).toBe(403);
      expect((await request(server()).patch(`${docs(owner)}/${own}`).set('Cookie', owner.cookie).send({ category: 'payroll' })).status).toBe(200);
      // ahora el proposer ya no lo ve (D5)
      expect((await request(server()).get(`${docs(proposer)}/${own}`).set('Cookie', proposer.cookie)).status).toBe(404);
      // borrar: approver no puede borrar el de otro
      expect((await request(server()).delete(`${docs(other)}/${visible}`).set('Cookie', other.cookie)).status).toBe(403);
    });

    it('updates metadata as a user edit, marks indexed documents sync_pending, validates fields', async () => {
      const a = await register();
      const id = await newDoc(a);
      await ds.getRepository(Document).update({ mediaAssetId: id }, { classificationStatus: 'classified', indexStatus: 'indexed', chunkCount: 3, classifiedBy: 'ai' });
      const res = await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send({ vendor: 'Su Karne', amount: '1884.00', currency: 'MXN', period_from: '2026-12-01', period_to: '2026-12-31', category: 'supplier_invoice' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ vendor: 'Su Karne', amount: '1884.00', currency: 'MXN', classified_by: 'user', index_status: 'sync_pending', classification_status: 'classified' });
      const clear = await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send({ vendor: null });
      expect(clear.body.vendor).toBeNull();
      for (const body of [{ amount: '12.345' }, { currency: 'mxn' }, { period_from: '2026-12-31', period_to: '2026-12-01' }, { period_from: '2026-13-45' }, { category: 'x' }, { restaurant_id: randomUUID() }]) {
        expect((await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send(body)).status).toBe(422);
      }
    });

    it('failed + category goes to needs_review; confirm follows the state rules and is idempotent', async () => {
      const a = await register();
      const id = await newDoc(a);
      const url = (p: string) => `${docs(a)}/${id}${p}`;
      expect((await request(server()).post(url('/confirm')).set('Cookie', a.cookie).send({})).status).toBe(409); // pending
      await ds.getRepository(Document).update({ mediaAssetId: id }, { classificationStatus: 'failed', errorCode: 'extraction_failed' });
      expect((await request(server()).post(url('/confirm')).set('Cookie', a.cookie).send({})).status).toBe(422); // failed sin category
      const edited = await request(server()).patch(url('')).set('Cookie', a.cookie).send({ category: 'expense_receipt' });
      expect(edited.body).toMatchObject({ classification_status: 'needs_review', error_code: null });
      const ok = await request(server()).post(url('/confirm')).set('Cookie', a.cookie).send({ vendor: 'OXXO' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ classification_status: 'confirmed', confirmed_by: a.userId, vendor: 'OXXO' });
      const again = await request(server()).post(url('/confirm')).set('Cookie', a.cookie).send({});
      expect(again.status).toBe(200);
      expect(again.body.confirmed_at).toBe(ok.body.confirmed_at);
    });

    it('reclassify re-queues (409 when already pending), keeps metadata as hints', async () => {
      const a = await register();
      const id = await newDoc(a);
      const url = `${docs(a)}/${id}/reclassify`;
      expect((await request(server()).post(url).set('Cookie', a.cookie)).status).toBe(409);
      await ds.getRepository(Document).update({ mediaAssetId: id }, { classificationStatus: 'confirmed', category: 'contract', confirmedBy: a.userId, confirmedAt: new Date(), jobAttempts: 4, errorCode: 'timeout' });
      const res = await request(server()).post(url).set('Cookie', a.cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ classification_status: 'pending', category: 'contract', confirmed_by: null, error_code: null, classified_by: null });
      expect((await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).jobAttempts).toBe(0);
    });

    it('serves a download url with attachment name; deletes softly, blocks when in use and then 404/409', async () => {
      const a = await register();
      const id = await newDoc(a);
      const u = await request(server()).get(`${docs(a)}/${id}/url`).set('Cookie', a.cookie);
      expect(u.status).toBe(200);
      expect(u.body.url).toContain('download=');
      await ds.getRepository(MediaUsage).save({ mediaAssetId: id, ownerType: 'finance_entry', ownerId: randomUUID() });
      const blocked = await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      expect(blocked.status).toBe(409);
      await ds.getRepository(MediaUsage).delete({ mediaAssetId: id });
      expect((await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(204);
      expect((await request(server()).get(`${docs(a)}/${id}`).set('Cookie', a.cookie)).status).toBe(404);
      expect((await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send({ title: 'x' })).status).toBe(409);
      expect((await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).indexStatus).toBe('purge_pending');
    });

    it('purgeDeleted skips documents awaiting chunk deletion and uses the documents retention', async () => {
      const a = await register();
      const id = await newDoc(a);
      await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      const svc = app.get(MediaService);
      const long = new Date(Date.now() + 60 * 86_400_000);
      await ds.getRepository(MediaAsset).update({ id }, { deletedAt: new Date(Date.now() - 8 * 86_400_000) });
      expect(await svc.purgeDeleted()).toBe(0); // 8 dias < 30 de retencion
      expect(await svc.purgeDeleted(long)).toBe(0); // purge_pending: el agente aun no confirmo
      await ds.getRepository(Document).update({ mediaAssetId: id }, { indexStatus: 'purged' });
      expect(await svc.purgeDeleted(long)).toBe(1);
      expect(await ds.getRepository(Document).countBy({ mediaAssetId: id })).toBe(0); // cascade
    });
  });

  describe('/internal job queue', () => {
    const claim = (body: object = {}) => internal(request(server()).post('/internal/documents/jobs/claim')).send(body);
    const tenantUrl = (a: Acc, id: string, p: string) => `/internal/tenants/${a.orgId}/documents/${id}/${p}`;

    async function claimOne(id: string, types = ['classify']) {
      // la cola es global (cross-tenant): pagina hasta ver el documento o vaciar la cola
      for (let i = 0; i < 20; i++) {
        const res = await claim({ limit: 10, job_types: types });
        expect(res.status).toBe(200);
        const found = res.body.items.find((j: { document_id: string }) => j.document_id === id);
        if (found) return found;
        if (!res.body.items.length) return undefined;
      }
      return undefined;
    }

    it('requires the service token', async () => {
      expect((await request(server()).post('/internal/documents/jobs/claim').send({})).status).toBe(401);
      expect((await request(server()).post('/internal/documents/jobs/claim').set('X-Service-Token', 'bad').send({})).status).toBe(403);
      expect((await claim({ limit: 11 })).status).toBe(422);
    });

    it('claims a classify job once (lease), returns job data and download url', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      expect(job).toMatchObject({ job_type: 'classify', tenant_id: a.orgId, document_id: id, kind: 'finance_document', content_type: 'application/pdf', attempt: 1, classification_status: 'pending' });
      expect(job.claim_id).toBeTruthy();
      expect(await claimOne(id)).toBeUndefined(); // leased
      const dl = await internal(request(server()).get(tenantUrl(a, id, 'download-url')));
      expect(dl.status).toBe(200);
      expect(dl.body).toMatchObject({ content_type: 'application/pdf', expires_in: 900 });
      const other = await register();
      expect((await internal(request(server()).get(tenantUrl(other, id, 'download-url')))).status).toBe(404);
    });

    it('SKIP LOCKED: concurrent claims never deliver the same document twice', async () => {
      const a = await register();
      const ids = await Promise.all([newDoc(a), newDoc(a), newDoc(a), newDoc(a)]);
      const results = await Promise.all([claim({ limit: 10 }), claim({ limit: 10 }), claim({ limit: 10 })]);
      const delivered = results.flatMap((r) => r.body.items.map((j: { document_id: string }) => j.document_id)).filter((d: string) => ids.includes(d));
      expect(delivered.sort()).toEqual([...ids].sort());
    });

    it('stores a classification, keeps the claim and 409s with code claim_mismatch on a wrong claim', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      const wrong = await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: randomUUID(), classification_status: 'classified', category: 'other' });
      expect(wrong.status).toBe(409);
      expect(wrong.body.code).toBe('claim_mismatch');
      const ok = await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({
        claim_id: job.claim_id, classification_status: 'classified', category: 'supplier_invoice', title: 'Factura', vendor: 'Su Karne', amount: '1884.00', currency: 'MXN',
        classification_confidence: 0.93, period_from: '2026-12-01', period_to: '2026-12-31', extracted_meta: { language: 'es', suggested_action: 'propose_finance_entry' },
      });
      expect(ok.status).toBe(204);
      const pub = await request(server()).get(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      expect(pub.body).toMatchObject({ classification_status: 'classified', classified_by: 'ai', category: 'supplier_invoice', classification_confidence: 0.93, amount: '1884.00', extracted_meta: { language: 'es' } });
      // el claim sigue vigente hasta el ack de /index
      const idx = await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: job.claim_id, index_status: 'indexed' });
      expect(idx.status).toBe(422); // chunk_count requerido
      expect((await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: job.claim_id, index_status: 'indexed', chunk_count: 5 })).status).toBe(204);
      const after = await request(server()).get(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      expect(after.body.index_status).toBe('indexed');
      expect((await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).chunkCount).toBe(5);
      // claim liberado: otro PATCH con el mismo claim falla
      const late = await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: job.claim_id, index_status: 'indexed', chunk_count: 5 });
      expect(late.body.code).toBe('claim_mismatch');
    });

    it('document_edited: the user wins, the claim is released and nothing is overwritten', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send({ category: 'contract' });
      const res = await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: job.claim_id, classification_status: 'classified', category: 'other' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('document_edited');
      expect((await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).category).toBe('contract');
    });

    it('document_deleted: a deleted document cannot be classified nor marked indexed', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      const res = await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: job.claim_id, classification_status: 'classified', category: 'other' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('document_deleted');
      expect((await internal(request(server()).get(tenantUrl(a, id, 'download-url')))).status).toBe(404);
    });

    it('failed classification: retryable keeps it pending with backoff, non retryable is final, error_code is required', async () => {
      const a = await register();
      const id = await newDoc(a);
      let job = await claimOne(id);
      const patch = (claim: string, body: object) => internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: claim, classification_status: 'failed', ...body });
      expect((await patch(job.claim_id, {})).status).toBe(422);
      expect((await patch(job.claim_id, { error_code: 'llm_unavailable', retryable: true })).status).toBe(204);
      let row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row).toMatchObject({ classificationStatus: 'pending', errorCode: 'llm_unavailable', jobClaimId: null });
      expect(row.jobNextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 20_000);
      expect(await claimOne(id)).toBeUndefined(); // en backoff
      await ds.getRepository(Document).update({ mediaAssetId: id }, { jobNextAttemptAt: null });
      job = await claimOne(id);
      expect(job.attempt).toBe(2);
      expect((await patch(job.claim_id, { error_code: 'corrupt_file', error_detail: 'PDF cifrado' })).status).toBe(204);
      row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row).toMatchObject({ classificationStatus: 'failed', errorCode: 'corrupt_file' });
    });

    it('marks failed/max_attempts instead of delivering after too many attempts', async () => {
      const a = await register();
      const id = await newDoc(a);
      await ds.getRepository(Document).update({ mediaAssetId: id }, { jobAttempts: 5 });
      expect(await claimOne(id)).toBeUndefined();
      expect(await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).toMatchObject({ classificationStatus: 'failed', errorCode: 'max_attempts', jobClaimId: null });
    });

    it('quota_exceeded deferral (retry_after_seconds) does not consume attempts, so it never reaches max_attempts', async () => {
      const a = await register();
      const id = await newDoc(a);
      const patch = (claim: string, body: object) => internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: claim, classification_status: 'failed', ...body });
      for (let i = 0; i < 8; i++) { // mas que jobMaxAttempts
        const job = await claimOne(id);
        expect(job.attempt).toBe(1); // cada claim vuelve a ser el primer intento
        expect((await patch(job.claim_id, { error_code: 'quota_exceeded', retryable: true, retry_after_seconds: 3600 })).status).toBe(204);
        const row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
        expect(row).toMatchObject({ classificationStatus: 'pending', errorCode: 'quota_exceeded', jobClaimId: null, jobAttempts: 0 });
        expect(row.jobNextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 3_500_000);
        expect(await claimOne(id)).toBeUndefined(); // aplazado hasta manana
        await ds.getRepository(Document).update({ mediaAssetId: id }, { jobNextAttemptAt: null });
      }
      expect((await patch((await claimOne(id)).claim_id, { error_code: 'quota_exceeded', retryable: true, retry_after_seconds: 0 })).status).toBe(422);
    });

    it('index failure with retry_after_seconds re-delivers the indexing phase without consuming an attempt', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: job.claim_id, classification_status: 'classified', category: 'contract', classification_confidence: 0.9 });
      const fail = await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: job.claim_id, index_status: 'failed', error_code: 'quota_exceeded', retryable: true, retry_after_seconds: 7200 });
      expect(fail.status).toBe(204);
      let row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row).toMatchObject({ classificationStatus: 'classified', errorCode: 'quota_exceeded', jobAttempts: 0 });
      expect(row.jobLockedUntil!.getTime()).toBeGreaterThan(Date.now() + 7_000_000);
      expect(await claimOne(id)).toBeUndefined(); // lease vigente
      await ds.getRepository(Document).update({ mediaAssetId: id }, { jobLockedUntil: new Date(Date.now() - 1000) });
      const again = await claimOne(id);
      expect(again).toMatchObject({ job_type: 'classify', classification_status: 'classified', attempt: 1 });
      row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row.jobAttempts).toBe(1);
    });

    it('index failure does not touch the classification and re-delivers only the indexing phase', async () => {
      const a = await register();
      const id = await newDoc(a);
      const job = await claimOne(id);
      await internal(request(server()).patch(tenantUrl(a, id, 'classification'))).send({ claim_id: job.claim_id, classification_status: 'classified', category: 'contract', classification_confidence: 0.9 });
      const fail = await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: job.claim_id, index_status: 'failed', error_code: 'indexing_failed', retryable: true });
      expect(fail.status).toBe(204);
      let row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row).toMatchObject({ classificationStatus: 'classified', category: 'contract', classifiedBy: 'ai', errorCode: 'indexing_failed', indexStatus: 'none' });
      expect(row.jobLockedUntil!.getTime()).toBeGreaterThan(Date.now());
      await ds.getRepository(Document).update({ mediaAssetId: id }, { jobLockedUntil: new Date(Date.now() - 1000) }); // vence el backoff
      const again = await claimOne(id);
      expect(again).toMatchObject({ job_type: 'classify', classification_status: 'classified' });
      expect(again.claim_id).not.toBe(job.claim_id);
      // no retryable: libera el claim y queda el error
      const final = await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: again.claim_id, index_status: 'failed' });
      expect(final.status).toBe(204);
      row = await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id });
      expect(row).toMatchObject({ classificationStatus: 'classified', errorCode: 'indexing_failed', jobClaimId: null });
    });

    it('sync_metadata and delete_index jobs: edit of an indexed document, then delete and purge ack', async () => {
      const a = await register();
      const id = await newDoc(a);
      await ds.getRepository(Document).update({ mediaAssetId: id }, { classificationStatus: 'classified', indexStatus: 'indexed', chunkCount: 2, category: 'contract' });
      await request(server()).patch(`${docs(a)}/${id}`).set('Cookie', a.cookie).send({ title: 'Nuevo' });
      const sync = await claimOne(id, ['sync_metadata']);
      expect(sync).toMatchObject({ job_type: 'sync_metadata', title: 'Nuevo', attempt: 1 });
      expect((await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: sync.claim_id, index_status: 'indexed', chunk_count: 2 })).status).toBe(204);
      expect((await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).indexStatus).toBe('indexed');
      await request(server()).delete(`${docs(a)}/${id}`).set('Cookie', a.cookie);
      const del = await claimOne(id, ['delete_index']);
      expect(del.job_type).toBe('delete_index');
      expect((await internal(request(server()).patch(tenantUrl(a, id, 'index'))).send({ claim_id: del.claim_id, index_status: 'purged' })).status).toBe(204);
      expect(await ds.getRepository(Document).findOneByOrFail({ mediaAssetId: id })).toMatchObject({ indexStatus: 'purged', chunkCount: 0 });
    });
  });
});
