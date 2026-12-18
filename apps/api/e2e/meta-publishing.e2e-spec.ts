import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Membership, User } from '../src/database/entities';
import { FakeMetaGraphClient } from '../src/integrations/meta/fake-meta-graph-client';
import { META_GRAPH_CLIENT, MetaApiError } from '../src/integrations/meta/meta-graph-client';
import { STORAGE_PORT } from '../src/media/storage.port';
import { FakeStorage } from '../src/media/testing/fake-storage';
import { pngBytes, realJpeg } from '../src/media/testing/fixtures';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const TOKEN = 'e2e-service-token-meta-publish';

/** Publishing a text post to the Page (KAN-257): internal endpoints used by the agent after a person approves. Meta is a fake. */
describe('Meta publishing (e2e, with fake Meta)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const meta = new FakeMetaGraphClient();
  const storage = new FakeStorage();
  const server = () => app.getHttpServer();
  type Acct = { cookie: string; orgId: string; restaurantId: string };

  async function owner(): Promise<Acct> {
    const email = `metapub-${randomUUID()}@example.com`;
    const reg = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(reg.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    const cookie = `${ACCESS}=${cookieValue(reg, ACCESS)}`;
    const r = await request(server()).post('/api/v1/restaurants').set('Cookie', cookie).send({ organization_id: m.organizationId, name: 'R', branches: [{ name: 'Centro' }] });
    expect(r.status).toBe(201);
    return { cookie, orgId: m.organizationId, restaurantId: r.body.id as string };
  }
  async function connect(a: Acct) {
    const { body } = await request(server()).post(`/api/v1/restaurants/${a.restaurantId}/marketing/meta/connect`).set('Cookie', a.cookie).expect(200);
    const state = new URL(body.authorize_url).searchParams.get('state') as string;
    const res = await request(server()).get('/api/v1/integrations/meta/callback').set('Cookie', a.cookie).query({ code: 'code-ok', state });
    expect(res.headers.location).toContain('result=ok');
  }
  const base = (a: Acct, tenant = a.orgId) => `/internal/tenants/${tenant}/restaurants/${a.restaurantId}/marketing/meta`;
  const post = (a: Acct, body: object, tenant = a.orgId) => request(server()).post(`${base(a, tenant)}/posts`).set('X-Service-Token', TOKEN).send(body);
  const status = (a: Acct, tenant = a.orgId) => request(server()).get(`${base(a, tenant)}/publishing`).set('X-Service-Token', TOKEN);
  async function upload(a: Acct, bytes: Buffer, kind: string, filename: string, type = 'image/png') {
    const res = await request(server()).post(`/api/v1/organizations/${a.orgId}/media`).set('Cookie', a.cookie).field('kind', kind).attach('file', bytes, { filename, contentType: type });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const images = (a: Acct, tenant = a.orgId) => request(server()).get(`${base(a, tenant)}/images`).set('X-Service-Token', TOKEN);
  const body = (message = 'Hoy 2x1 en birria') => ({ proposal_id: randomUUID(), message });

  beforeAll(async () => {
    Object.assign(process.env, {
      AGENT_CORE_SERVICE_TOKEN: TOKEN, AGENT_CORE_META_APP_ID: 'app-1', AGENT_CORE_META_APP_SECRET: 's', AGENT_CORE_META_CONFIG_ID: 'cfg-1',
      AGENT_CORE_META_REDIRECT_URI: 'https://x.test/api/v1/integrations/meta/callback', AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS: '1000',
    });
    t = await createTestApp([{ provide: META_GRAPH_CLIENT, useValue: meta }, { provide: STORAGE_PORT, useValue: storage }]);
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    await t.close();
    for (const k of ['AGENT_CORE_SERVICE_TOKEN', 'AGENT_CORE_META_APP_ID', 'AGENT_CORE_META_APP_SECRET', 'AGENT_CORE_META_CONFIG_ID', 'AGENT_CORE_META_REDIRECT_URI', 'AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS']) delete process.env[k];
  });
  beforeEach(() => {
    meta.calls.length = 0;
    meta.published.length = 0;
    meta.photos.length = 0;
    meta.replies.length = 0;
    meta.failNext(0);
    meta.failWith = null;
    meta.postUnreadable = false;
    meta.tokenValid = true;
    meta.tokenTtlSeconds = null;
    meta.me = { id: `meta-${randomUUID()}`, name: 'Dueño' };
    meta.scopes = ['pages_show_list', 'pages_manage_posts'];
    meta.pages = [{ id: 'page-1', name: 'Taqueria El Sol', accessToken: 'page-token-SECRET', instagram: null }];
  });

  it('is closed without the service token', async () => {
    const a = await owner();
    await request(server()).post(`${base(a)}/posts`).send(body()).expect(401);
    await request(server()).get(`${base(a)}/publishing`).set('X-Service-Token', 'wrong').expect(403);
  });

  it('publishes with the Page token, verifies it, audits it and never leaks a token', async () => {
    const a = await owner();
    await connect(a);
    expect((await status(a)).body).toMatchObject({ can_publish: true, page_name: 'Taqueria El Sol', reason: null, can_reply: false, reply_reason: expect.stringContaining('pages_manage_engagement') });
    const b = body('Hola desde Agent Core');
    const res = await post(a, b).expect(200);
    expect(res.body).toEqual({ status: 'applied', detail: null, external_post_id: 'page-1_1', permalink_url: 'https://www.facebook.com/page-1_1' });
    expect(meta.published).toEqual([{ pageId: 'page-1', token: 'page-token-SECRET', message: 'Hola desde Agent Core', id: 'page-1_1' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/token|SECRET/i);
    const [row] = await ds.query(`SELECT status, external_post_id, page_id FROM meta_posts WHERE proposal_id = $1`, [b.proposal_id]);
    expect(row).toEqual({ status: 'published', external_post_id: 'page-1_1', page_id: 'page-1' });
    const audit = await ds.query(`SELECT actor_kind, payload FROM audit_logs WHERE organization_id = $1 AND action = 'meta.post_published'`, [a.orgId]);
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_kind).toBe('agent');
    expect(JSON.stringify(audit[0].payload)).not.toMatch(/token|Hola desde/);
  });

  it('is idempotent per proposal: a retry never posts twice and re-verifies', async () => {
    const a = await owner();
    await connect(a);
    const b = body();
    await post(a, b).expect(200);
    const again = await post(a, b).expect(200);
    expect(again.body).toMatchObject({ status: 'applied', external_post_id: 'page-1_1' });
    expect(meta.published).toHaveLength(1);
    await post(a, body()).expect(200); // a different proposal is a different post
    expect(meta.published).toHaveLength(2);
  });

  it('unsupported (nothing attempted) without connection, without the permission or without a selected Page', async () => {
    const none = await owner();
    expect((await post(none, body()).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/no esta conectado/) });
    expect((await status(none)).body.can_publish).toBe(false);

    meta.scopes = ['pages_show_list'];
    const noScope = await owner();
    await connect(noScope);
    expect((await post(noScope, body()).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringContaining('pages_manage_posts') });

    meta.scopes = ['pages_show_list', 'pages_manage_posts'];
    meta.pages = [{ id: 'p1', name: 'A', accessToken: 't1', instagram: null }, { id: 'p2', name: 'B', accessToken: 't2', instagram: null }];
    const noPage = await owner();
    await connect(noPage); // two Pages: none preselected
    expect((await post(noPage, body()).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/Pagina de Facebook seleccionada/) });
    expect(meta.published).toHaveLength(0);
  });

  it('a Meta failure is an error and can be retried on the same proposal', async () => {
    const a = await owner();
    await connect(a);
    const b = body();
    meta.failNext(1, 'publishPagePost');
    const failed = await post(a, b).expect(200);
    expect(failed.body).toMatchObject({ status: 'error', detail: 'Meta no acepto la publicacion.', external_post_id: null });
    expect(meta.published).toHaveLength(0);
    expect((await post(a, b).expect(200)).body.status).toBe('applied'); // retry works (row was `failed`)
    expect(meta.published).toHaveLength(1);
    expect(await ds.query(`SELECT 1 FROM meta_posts WHERE proposal_id = $1`, [b.proposal_id])).toHaveLength(1);
  });

  it('a revoked token flags the connection as error and asks to reconnect', async () => {
    const a = await owner();
    await connect(a);
    meta.failWith = new MetaApiError(400, 'Meta respondio 400', 190);
    meta.failNext(1, 'publishPagePost');
    const res = await post(a, body()).expect(200);
    expect(res.body).toMatchObject({ status: 'error', detail: expect.stringContaining('Vuelve a conectar') });
    const conn = await request(server()).get(`/api/v1/restaurants/${a.restaurantId}/marketing/meta`).set('Cookie', a.cookie);
    expect(conn.body.status).toBe('error');
  });

  it('no response from Meta: outcome unknown, so a retry is blocked until a human checks the Page', async () => {
    const a = await owner();
    await connect(a);
    const b = body();
    meta.failWith = new MetaApiError(0, 'Meta no respondio');
    meta.failNext(1, 'publishPagePost');
    expect((await post(a, b).expect(200)).body).toMatchObject({ status: 'error', detail: expect.stringContaining('no se sabe si el post se publico') });
    const retry = await post(a, b).expect(200);
    expect(retry.body).toMatchObject({ status: 'error', detail: expect.stringContaining('sin confirmar') });
    expect(meta.published).toHaveLength(0);
  });

  it('published but unreadable: error asking to check the Page; the retry does not post again', async () => {
    const a = await owner();
    await connect(a);
    const b = body();
    meta.postUnreadable = true;
    const res = await post(a, b).expect(200);
    expect(res.body).toMatchObject({ status: 'error', external_post_id: 'page-1_1', detail: expect.stringContaining('no se pudo verificar') });
    meta.postUnreadable = false;
    expect((await post(a, b).expect(200)).body.status).toBe('applied');
    expect(meta.published).toHaveLength(1);
  });

  it('validates input and isolates tenants', async () => {
    const a = await owner();
    await connect(a);
    await post(a, { proposal_id: 'x', message: 'hola' }).expect(422);
    await post(a, { proposal_id: randomUUID(), message: '' }).expect(422);
    await post(a, { proposal_id: randomUUID(), message: 'x'.repeat(2001) }).expect(422);
    const other = await owner();
    await post(a, body(), other.orgId).expect(404); // restaurant of another tenant
    await status(a, other.orgId).expect(404);
    expect(meta.published).toHaveLength(0);
  });

  describe('photo posts (KAN-291)', () => {
    it('lists only publishable images of this client: kind marketing_post, ready', async () => {
      const a = await owner();
      const ok = await upload(a, pngBytes(8, 6), 'marketing_post', 'birria.png');
      await upload(a, pngBytes(8, 6), 'menu_item', 'menu.png'); // other kind
      const jpg = await upload(a, await realJpeg(), 'marketing_post', 'foto.jpg', 'image/jpeg');
      const other = await owner();
      await upload(other, pngBytes(), 'marketing_post', 'ajena.png'); // another client
      const res = await images(a).expect(200);
      expect(res.body.images.map((i: { id: string }) => i.id).sort()).toEqual([ok, jpg].sort());
      expect(res.body.images.find((i: { id: string }) => i.id === ok)).toEqual({ id: ok, filename: 'birria.png', width: 8, height: 6, content_type: 'image/png', created_at: expect.any(String) });
      expect(JSON.stringify(res.body)).not.toMatch(/url|key|token/i);
      await images(a, other.orgId).expect(404);
      await request(server()).get(`${base(a)}/images`).expect(401);
    });

    it('uploads the original bytes to the Page with the text as caption, audits the image and is idempotent', async () => {
      const a = await owner();
      await connect(a);
      const media = await upload(a, pngBytes(8, 6), 'marketing_post', 'birria.png');
      const b = { ...body('Hoy 2x1'), media_asset_id: media };
      const res = await post(a, b).expect(200);
      expect(res.body).toMatchObject({ status: 'applied', external_post_id: 'page-1_1' });
      expect(meta.photos).toEqual([{ pageId: 'page-1', token: 'page-token-SECRET', caption: 'Hoy 2x1', filename: 'birria.png', contentType: 'image/png', size: expect.any(Number), id: 'page-1_1' }]);
      expect(meta.photos[0].size).toBeGreaterThan(0);
      expect(meta.calls).not.toContain('publishPagePost'); // a photo post is not also a text post
      const [row] = await ds.query(`SELECT media_asset_id, status FROM meta_posts WHERE proposal_id = $1`, [b.proposal_id]);
      expect(row).toEqual({ media_asset_id: media, status: 'published' });
      const audit = await ds.query(`SELECT payload FROM audit_logs WHERE organization_id = $1 AND action = 'meta.post_published'`, [a.orgId]);
      expect(audit[0].payload.media_asset_id).toBe(media);
      expect((await post(a, b).expect(200)).body.status).toBe('applied'); // retry
      expect(meta.photos).toHaveLength(1);
    });

    it.each([
      ['an image that does not exist', async () => randomUUID()],
      ['another client\'s image', async () => upload(await owner(), pngBytes(), 'marketing_post', 'a.png')],
    ])('%s is unsupported and nothing is attempted', async (_n, makeId) => {
      const a = await owner();
      await connect(a);
      const b = { ...body(), media_asset_id: await makeId() };
      const res = await post(a, b).expect(200);
      expect(res.body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/imagen/) });
      expect(meta.photos).toHaveLength(0);
      expect(await ds.query(`SELECT 1 FROM meta_posts WHERE proposal_id = $1`, [b.proposal_id])).toHaveLength(0); // the proposal is not consumed
    });

    it('an image of the wrong kind is unsupported, and the proposal can still be published as text', async () => {
      const a = await owner();
      await connect(a);
      const menu = await upload(a, pngBytes(), 'menu_item', 'm.png');
      expect((await post(a, { ...body(), media_asset_id: menu }).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/imagen/) });
      expect(meta.photos).toHaveLength(0);
      expect((await post(a, body()).expect(200)).body.status).toBe('applied'); // text-only still works
    });

    it('a Meta failure on the upload can be retried on the same proposal', async () => {
      const a = await owner();
      await connect(a);
      const media = await upload(a, pngBytes(), 'marketing_post', 'a.png');
      const b = { ...body(), media_asset_id: media };
      meta.failNext(1, 'publishPagePhoto');
      expect((await post(a, b).expect(200)).body).toMatchObject({ status: 'error', detail: 'Meta no acepto la publicacion.' });
      expect((await post(a, b).expect(200)).body.status).toBe('applied');
      expect(meta.photos).toHaveLength(1);
    });
  });

  describe('reading post comments', () => {
    const comments = (a: Acct, postId = 'page-1_77', q = '', tenant = a.orgId) =>
      request(server()).get(`${base(a, tenant)}/posts/${postId}/comments${q}`).set('X-Service-Token', TOKEN);
    const sample = { id: 'page-1_77_1', message: 'Hasta que hora abren?', createdTime: '2026-12-11T10:00:00+0000', author: { id: 'u1', name: 'Luis' }, likeCount: 2, replyCount: 0, permalinkUrl: null };

    beforeEach(() => {
      meta.commentReads.length = 0;
      for (const k of Object.keys(meta.comments)) delete meta.comments[k];
      meta.scopes = ['pages_show_list', 'pages_read_engagement'];
    });

    it('is closed without the service token', async () => {
      const a = await owner();
      await request(server()).get(`${base(a)}/posts/page-1_77/comments`).expect(401);
    });

    it('reads the comments with the Page token, honours limit and never leaks a token', async () => {
      const a = await owner();
      await connect(a);
      meta.comments['page-1_77'] = [sample, { ...sample, id: 'page-1_77_2', author: null }];
      const res = await comments(a, 'page-1_77', '?limit=1').expect(200);
      expect(res.body).toEqual({
        status: 'ok', detail: null,
        comments: [{ id: 'page-1_77_1', message: 'Hasta que hora abren?', created_time: '2026-12-11T10:00:00.000Z', author_name: 'Luis', like_count: 2, reply_count: 0, permalink_url: null }],
      });
      expect(meta.commentReads).toEqual([{ postId: 'page-1_77', token: 'page-token-SECRET', limit: 1 }]);
      expect(JSON.stringify(res.body)).not.toMatch(/token|SECRET/i);
      expect((await comments(a).expect(200)).body.comments).toHaveLength(2);
      expect(meta.commentReads[1].limit).toBe(25);
    });

    it('unsupported without connection, without pages_read_engagement or without a selected Page', async () => {
      const none = await owner();
      expect((await comments(none).expect(200)).body).toMatchObject({ status: 'unsupported', comments: [], detail: expect.stringMatching(/no esta conectado/) });

      meta.scopes = ['pages_show_list'];
      const noScope = await owner();
      await connect(noScope);
      expect((await comments(noScope).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringContaining('pages_read_engagement') });

      meta.scopes = ['pages_show_list', 'pages_read_engagement'];
      meta.pages = [{ id: 'p1', name: 'A', accessToken: 't1', instagram: null }, { id: 'p2', name: 'B', accessToken: 't2', instagram: null }];
      const noPage = await owner();
      await connect(noPage);
      expect((await comments(noPage, 'p1_5').expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/Pagina de Facebook seleccionada/) });
      expect(meta.commentReads).toHaveLength(0);
    });

    it('404 for a post of another Page or a restaurant of another tenant; 422 for a malformed id or limit', async () => {
      const a = await owner();
      await connect(a);
      await comments(a, '999_1').expect(404);
      await comments(a, 'page-1_77', '', randomUUID()).expect(404);
      await comments(a, 'no-underscore').expect(422);
      await comments(a, 'page-1_77', '?limit=0').expect(422);
      await comments(a, 'page-1_77', '?limit=51').expect(422);
      await comments(a, 'page-1_77', '?limit=abc').expect(422);
      expect(meta.commentReads).toHaveLength(0);
    });

    it('a Meta failure is an error; a revoked token also marks the connection as errored', async () => {
      const a = await owner();
      await connect(a);
      meta.failNext(1, 'listPostComments');
      expect((await comments(a).expect(200)).body).toEqual({ status: 'error', detail: 'Meta no devolvio los comentarios.', comments: [] });
      meta.failWith = new MetaApiError(400, 'Meta respondio 400', 190);
      meta.failNext(1, 'listPostComments');
      expect((await comments(a).expect(200)).body).toMatchObject({ status: 'error', detail: expect.stringContaining('Vuelve a conectar') });
      const [row] = await ds.query(`SELECT status FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId]);
      expect(row.status).toBe('error');
    });
  });

  describe('replying to a comment', () => {
    const reply = (a: Acct, b: object, tenant = a.orgId) => request(server()).post(`${base(a, tenant)}/comments/reply`).set('X-Service-Token', TOKEN).send(b);
    const rbody = (message = 'Abrimos hasta las 11 pm') => ({ proposal_id: randomUUID(), comment_id: 'page-1_77_1', message });

    beforeEach(() => {
      meta.scopes = ['pages_show_list', 'pages_read_engagement', 'pages_manage_engagement'];
    });

    it('is closed without the service token', async () => {
      const a = await owner();
      await request(server()).post(`${base(a)}/comments/reply`).send(rbody()).expect(401);
    });

    it('replies with the Page token, audits it, reports can_reply and never leaks a token', async () => {
      const a = await owner();
      await connect(a);
      expect((await status(a)).body).toMatchObject({ can_reply: true, reply_reason: null });
      const b = rbody();
      const res = await reply(a, b).expect(200);
      expect(res.body).toEqual({ status: 'applied', detail: null, external_comment_id: 'page-1_77_1_r1' });
      expect(meta.replies).toEqual([{ commentId: 'page-1_77_1', token: 'page-token-SECRET', message: 'Abrimos hasta las 11 pm', id: 'page-1_77_1_r1' }]);
      expect(JSON.stringify(res.body)).not.toMatch(/token|SECRET/i);
      const [row] = await ds.query(`SELECT status, external_comment_id, page_id, comment_id FROM meta_comment_replies WHERE proposal_id = $1`, [b.proposal_id]);
      expect(row).toEqual({ status: 'sent', external_comment_id: 'page-1_77_1_r1', page_id: 'page-1', comment_id: 'page-1_77_1' });
      const audit = await ds.query(`SELECT actor_kind, payload FROM audit_logs WHERE organization_id = $1 AND action = 'meta.comment_replied'`, [a.orgId]);
      expect(audit).toHaveLength(1);
      expect(audit[0].actor_kind).toBe('agent');
      expect(JSON.stringify(audit[0].payload)).not.toMatch(/token|Abrimos/);
    });

    it('is idempotent per proposal: a retry never replies twice', async () => {
      const a = await owner();
      await connect(a);
      const b = rbody();
      await reply(a, b).expect(200);
      expect((await reply(a, b).expect(200)).body).toMatchObject({ status: 'applied', external_comment_id: 'page-1_77_1_r1' });
      expect(meta.replies).toHaveLength(1);
      await reply(a, rbody()).expect(200); // another proposal = another reply
      expect(meta.replies).toHaveLength(2);
    });

    it('unsupported (nothing attempted) without connection or without pages_manage_engagement', async () => {
      const none = await owner();
      expect((await reply(none, rbody()).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringMatching(/no esta conectado/) });

      meta.scopes = ['pages_show_list', 'pages_manage_posts'];
      const noScope = await owner();
      await connect(noScope);
      expect((await reply(noScope, rbody()).expect(200)).body).toMatchObject({ status: 'unsupported', detail: expect.stringContaining('pages_manage_engagement') });
      expect(meta.replies).toHaveLength(0);
      expect(await ds.query(`SELECT 1 FROM meta_comment_replies WHERE restaurant_id = $1`, [noScope.restaurantId])).toHaveLength(0); // the proposal is not consumed
    });

    it('404 for another tenant or a proposal of another restaurant; 422 for a bad body', async () => {
      const a = await owner();
      await connect(a);
      const b = rbody();
      await reply(a, b).expect(200);
      await reply(a, rbody(), randomUUID()).expect(404);
      const other = await owner();
      await connect(other);
      await reply(other, b).expect(404);
      await reply(a, { ...rbody(), message: '' }).expect(422);
      await reply(a, { ...rbody(), message: 'x'.repeat(1001) }).expect(422);
      await reply(a, { ...rbody(), comment_id: 'no-underscore' }).expect(422);
      await reply(a, { ...rbody(), comment_id: '../x_1' }).expect(422);
      await reply(a, { message: 'hola' }).expect(422);
      expect(meta.replies).toHaveLength(1);
    });

    it('a Meta failure is an error and can be retried; a revoked token marks the connection as errored; no response stays pending', async () => {
      const a = await owner();
      await connect(a);
      const b = rbody();
      meta.failNext(1, 'replyToComment');
      expect((await reply(a, b).expect(200)).body).toMatchObject({ status: 'error', detail: 'Meta no acepto la respuesta.' });
      expect((await reply(a, b).expect(200)).body.status).toBe('applied');
      expect(meta.replies).toHaveLength(1);

      const c = rbody();
      meta.failWith = new MetaApiError(0, 'Meta no respondio');
      meta.failNext(1, 'replyToComment');
      expect((await reply(a, c).expect(200)).body).toMatchObject({ status: 'error', detail: expect.stringContaining('no se sabe si la respuesta se publico') });
      expect((await reply(a, c).expect(200)).body).toMatchObject({ status: 'error', detail: expect.stringContaining('Un intento anterior quedo sin confirmar') });
      expect(meta.replies).toHaveLength(1); // never blindly retried

      meta.failWith = new MetaApiError(400, 'Meta respondio 400', 190);
      meta.failNext(1, 'replyToComment');
      expect((await reply(a, rbody()).expect(200)).body).toMatchObject({ status: 'error', detail: expect.stringContaining('Vuelve a conectar') });
      const [row] = await ds.query(`SELECT status FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId]);
      expect(row.status).toBe('error');
    });
  });
});
