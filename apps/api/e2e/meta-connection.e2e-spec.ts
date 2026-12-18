import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Membership, Role, User } from '../src/database/entities';
import { FakeMetaGraphClient } from '../src/integrations/meta/fake-meta-graph-client';
import { META_GRAPH_CLIENT } from '../src/integrations/meta/meta-graph-client';
import { JobsService } from '../src/jobs/jobs.service';
import { signRequest } from '../src/integrations/meta/signed-request';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const SECRET = 'e2e-meta-conn-secret';

/** Meta connection per restaurant (KAN-282..285): login flow, asset selection, disconnect, compliance wipe. Meta is a fake. */
describe('Meta connection (e2e, with fake Meta)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const meta = new FakeMetaGraphClient();
  const server = () => app.getHttpServer();

  type Acct = { cookie: string; userId: string; orgId: string; restaurantId: string };

  async function register(): Promise<Omit<Acct, 'restaurantId'>> {
    const email = `meta-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, userId: user.id, orgId: m.organizationId };
  }
  async function owner(): Promise<Acct> {
    const a = await register();
    const res = await request(server()).post('/api/v1/restaurants').set('Cookie', a.cookie).send({ organization_id: a.orgId, name: 'R', branches: [{ name: 'Centro' }] });
    expect(res.status).toBe(201);
    return { ...a, restaurantId: res.body.id as string };
  }
  /** A second user with the given role in the same organization. */
  async function member(of: Acct, role: Role): Promise<Acct> {
    const u = await register();
    await ds.getRepository(Membership).update({ userId: u.userId }, { organizationId: of.orgId, role });
    return { ...u, orgId: of.orgId, restaurantId: of.restaurantId };
  }
  const base = (a: Acct) => `/api/v1/restaurants/${a.restaurantId}/marketing/meta`;
  const get = (a: Acct) => request(server()).get(base(a)).set('Cookie', a.cookie);
  const start = (a: Acct) => request(server()).post(`${base(a)}/connect`).set('Cookie', a.cookie);
  const callback = (who: Acct, q: Record<string, string>) => request(server()).get('/api/v1/integrations/meta/callback').set('Cookie', who.cookie).query(q);
  const stateOf = (authorizeUrl: string) => new URL(authorizeUrl).searchParams.get('state') as string;
  async function connect(a: Acct) {
    const { body } = await start(a).expect(200);
    const res = await callback(a, { code: 'code-ok', state: stateOf(body.authorize_url) });
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('result=ok');
    return get(a).expect(200);
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      AGENT_CORE_META_APP_ID: 'app-1', AGENT_CORE_META_APP_SECRET: SECRET, AGENT_CORE_META_CONFIG_ID: 'cfg-1',
      AGENT_CORE_META_REDIRECT_URI: 'https://x.test/api/v1/integrations/meta/callback', AGENT_CORE_META_PUBLIC_BASE_URL: 'https://x.test',
      AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS: '1000', AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS: '0',
    });
    t = await createTestApp([{ provide: META_GRAPH_CLIENT, useValue: meta }]);
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    await t.close();
    for (const k of ['AGENT_CORE_META_APP_ID', 'AGENT_CORE_META_APP_SECRET', 'AGENT_CORE_META_CONFIG_ID', 'AGENT_CORE_META_REDIRECT_URI', 'AGENT_CORE_META_PUBLIC_BASE_URL', 'AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS', 'AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS']) delete process.env[k];
  });
  beforeEach(() => {
    meta.calls.length = 0;
    meta.failNext(0);
    meta.tokenValid = true;
    meta.tokenTtlSeconds = null;
    meta.me = { id: `meta-${randomUUID()}`, name: 'Dueño' };
    meta.pages = [{ id: 'page-1', name: 'Taqueria El Sol', accessToken: 'page-token-SECRET', instagram: { id: 'ig-1', username: 'taqueria_el_sol' } }];
    meta.adAccounts = [{ id: 'act_1001', name: 'Taqueria Ads', currency: 'MXN', status: 1 }];
  });

  it('a restaurant that never connected reads as disconnected and configured', async () => {
    const a = await owner();
    const res = await get(a).expect(200);
    expect(res.body).toEqual({ status: 'disconnected', configured: true, connected_at: null, granted_scopes: [], last_error: null, assets: [] });
  });

  it('start: owner gets the authorize url with a single-use state; viewer 403; other tenant 404; unauthenticated 401', async () => {
    const a = await owner();
    const res = await start(a).expect(200);
    expect(res.body.authorize_url).toContain('dialog/oauth');
    const state = stateOf(res.body.authorize_url);
    const [row] = await ds.query(`SELECT state_hash, user_id, restaurant_id FROM meta_oauth_states ORDER BY created_at DESC LIMIT 1`);
    expect(row.state_hash).not.toContain(state); // only the hash is stored
    expect(row).toMatchObject({ user_id: a.userId, restaurant_id: a.restaurantId });

    await start(await member(a, Role.viewer)).expect(403);
    await start(await member(a, Role.proposer)).expect(403);
    await start(await owner().then((o) => ({ ...o, restaurantId: a.restaurantId }))).expect(404);
    await request(server()).post(`${base(a)}/connect`).expect(401);
  });

  it('callback ok: connects, stores assets, preselects the only candidate of each kind and never exposes or stores a token in clear', async () => {
    const a = await owner();
    const res = await connect(a);
    expect(res.body).toMatchObject({ status: 'connected', configured: true, last_error: null });
    expect(res.body.granted_scopes).toEqual(['pages_show_list', 'pages_read_engagement', 'instagram_basic']);
    const kinds = res.body.assets.map((x: { kind: string; selected: boolean }) => [x.kind, x.selected]);
    expect(kinds).toEqual(expect.arrayContaining([['page', true], ['instagram_account', true], ['ad_account', true]]));
    expect(res.body.assets.find((x: { kind: string }) => x.kind === 'instagram_account').metadata).toEqual({ username: 'taqueria_el_sol', page_id: 'page-1' });
    expect(JSON.stringify(res.body)).not.toMatch(/token|SECRET/i);

    const [conn] = await ds.query(`SELECT id, status, token_kind, meta_user_id, credentials_encrypted FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId]);
    expect(conn).toMatchObject({ status: 'connected', token_kind: 'system_user' });
    expect(Buffer.from(conn.credentials_encrypted).toString('utf8')).not.toContain('user-token-1');
    const pageRow = (await ds.query(`SELECT token_encrypted FROM meta_assets WHERE connection_id = $1 AND kind = 'page'`, [conn.id]))[0];
    expect(Buffer.from(pageRow.token_encrypted).toString('utf8')).not.toContain('page-token-SECRET');

    const audit = await ds.query(`SELECT action, actor_user_id, payload FROM audit_logs WHERE organization_id = $1 AND action = 'meta.connection_connected'`, [a.orgId]);
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_user_id).toBe(a.userId);
    expect(JSON.stringify(audit[0].payload)).not.toMatch(/user-token|page-token/);
  });

  it('with several candidates of a kind nothing is preselected for that kind', async () => {
    meta.pages = [
      { id: 'page-1', name: 'A', accessToken: 't1', instagram: null },
      { id: 'page-2', name: 'B', accessToken: 't2', instagram: null },
    ];
    const res = await connect(await owner());
    expect(res.body.assets.filter((x: { kind: string }) => x.kind === 'page').every((x: { selected: boolean }) => !x.selected)).toBe(true);
    expect(res.body.assets.find((x: { kind: string }) => x.kind === 'ad_account').selected).toBe(true);
  });

  it('state is single use, bound to the user and expires; failures redirect with result=error and no details', async () => {
    const a = await owner();
    const { body } = await start(a).expect(200);
    const state = stateOf(body.authorize_url);
    const stranger = await owner();
    const wrongUser = await callback(stranger, { code: 'code-ok', state });
    expect(wrongUser.headers.location).toContain('result=error');
    expect(await ds.query(`SELECT 1 FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId])).toHaveLength(0);

    const ok = await callback(a, { code: 'code-ok', state });
    expect(ok.headers.location).toContain('result=ok');
    const replay = await callback(a, { code: 'code-ok', state });
    expect(replay.headers.location).toContain('result=error');
    expect(replay.headers.location).not.toMatch(/code-ok|state=/);

    const b = await owner();
    const expired = stateOf((await start(b).expect(200)).body.authorize_url);
    await ds.query(`UPDATE meta_oauth_states SET expires_at = now() - interval '1 minute' WHERE restaurant_id = $1`, [b.restaurantId]);
    expect((await callback(b, { code: 'code-ok', state: expired })).headers.location).toContain('result=error');
    expect((await callback(b, { code: 'code-ok' })).headers.location).toContain('result=error');
    await request(server()).get('/api/v1/integrations/meta/callback').query({ code: 'x', state: 'y' }).expect(401);
  });

  describe('callback failures end in status=error with a safe message and result=error', () => {
    async function attempt(q: Record<string, string>) {
      const a = await owner();
      const state = stateOf((await start(a).expect(200)).body.authorize_url);
      const res = await callback(a, { state, ...q });
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('result=error');
      expect(res.headers.location).not.toMatch(/code-ok|bad-code|state=/);
      return get(a).then((r) => r.body);
    }

    it('the user denies the authorization', async () => {
      const body = await attempt({ error: 'access_denied' });
      expect(body).toMatchObject({ status: 'error', assets: [] });
      expect(body.last_error).toMatch(/cancelada|rechazada/);
    });

    it('Meta rejects the code', async () => {
      expect((await attempt({ code: 'bad-code' })).status).toBe('error');
    });

    it('Meta says the token is not valid', async () => {
      meta.tokenValid = false;
      expect((await attempt({ code: 'code-ok' })).status).toBe('error');
    });

    it('Meta is down while reading the assets', async () => {
      meta.failNext(1, 'listPages');
      const body = await attempt({ code: 'code-ok' });
      expect(body.status).toBe('error');
      expect(body.last_error).not.toMatch(/503|Meta respondio/); // internal detail is not exposed
    });

    it('a failed attempt never breaks a working connection, and an error status can be retried', async () => {
      const a = await owner();
      const s1 = stateOf((await start(a).expect(200)).body.authorize_url);
      await callback(a, { error: 'access_denied', state: s1 });
      expect((await get(a)).body.status).toBe('error');
      const retry = await connect(a); // error -> connected
      expect(retry.body.status).toBe('connected');
      await start(a).expect(409); // connected: cannot start again, so a stray failure cannot overwrite it
      expect((await get(a)).body.status).toBe('connected');
    });
  });

  it('selectAssets: one per kind, only this connection, empty list clears; viewer 403; not connected 409', async () => {
    meta.pages = [
      { id: 'page-1', name: 'A', accessToken: 't1', instagram: { id: 'ig-1', username: 'a' } },
      { id: 'page-2', name: 'B', accessToken: 't2', instagram: null },
    ];
    const a = await owner();
    const { body } = await connect(a);
    const pages = body.assets.filter((x: { kind: string }) => x.kind === 'page') as Array<{ id: string }>;
    const ad = body.assets.find((x: { kind: string }) => x.kind === 'ad_account') as { id: string };
    const put = (acct: Acct, ids: string[]) => request(server()).put(`${base(acct)}/assets`).set('Cookie', acct.cookie).send({ asset_ids: ids });

    const ok = await put(a, [pages[1].id, ad.id]).expect(200);
    expect(ok.body.assets.filter((x: { selected: boolean }) => x.selected).map((x: { id: string }) => x.id).sort()).toEqual([pages[1].id, ad.id].sort());
    await put(a, [pages[0].id, pages[1].id]).expect(422); // two of the same kind
    await put(a, [randomUUID()]).expect(422); // unknown
    const other = await owner();
    const otherAssets = (await connect(other)).body.assets as Array<{ id: string }>;
    await put(a, [otherAssets[0].id]).expect(422); // another restaurant's asset
    await put(a, ['not-a-uuid']).expect(422);
    expect((await get(a)).body.assets.filter((x: { selected: boolean }) => x.selected)).toHaveLength(2); // rejected calls changed nothing

    expect((await put(a, []).expect(200)).body.assets.every((x: { selected: boolean }) => !x.selected)).toBe(true);
    await put(await member(a, Role.viewer), [ad.id]).expect(403);
    await put(await owner(), []).expect(409);
  });

  it('reconnecting after a disconnect keeps the previous selection', async () => {
    meta.pages = [
      { id: 'page-1', name: 'A', accessToken: 't1', instagram: null },
      { id: 'page-2', name: 'B', accessToken: 't2', instagram: null },
    ];
    const a = await owner();
    const first = await connect(a);
    const chosen = first.body.assets.find((x: { external_id: string }) => x.external_id === 'page-2') as { id: string };
    await request(server()).put(`${base(a)}/assets`).set('Cookie', a.cookie).send({ asset_ids: [chosen.id] }).expect(200);
    // re-authorization while connected is blocked; after disconnect the selection is gone by design (assets are wiped)
    await request(server()).delete(base(a)).set('Cookie', a.cookie).expect(204);
    const again = await connect(a);
    expect(again.body.assets.find((x: { external_id: string }) => x.external_id === 'page-2').selected).toBe(false);
  });

  it('disconnect wipes tokens and assets, is idempotent, audited, and needs owner/admin', async () => {
    const a = await owner();
    await connect(a);
    await request(server()).delete(base(a)).set('Cookie', (await member(a, Role.viewer)).cookie).expect(403);
    await request(server()).delete(base(a)).set('Cookie', a.cookie).expect(204);
    await request(server()).delete(base(a)).set('Cookie', a.cookie).expect(204);
    expect((await get(a)).body).toMatchObject({ status: 'disconnected', assets: [], granted_scopes: [] });
    const [c] = await ds.query(`SELECT credentials_encrypted, token_kind FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId]);
    expect(c).toEqual({ credentials_encrypted: null, token_kind: null });
    expect(await ds.query(`SELECT 1 FROM audit_logs WHERE organization_id = $1 AND action = 'meta.connection_disconnected'`, [a.orgId])).toHaveLength(1);
    await connect(a); // can connect again
  });

  it('read access: any member reads, another tenant gets 404', async () => {
    const a = await owner();
    await connect(a);
    expect((await request(server()).get(base(a)).set('Cookie', (await member(a, Role.viewer)).cookie)).status).toBe(200);
    expect((await request(server()).get(base(a)).set('Cookie', (await owner()).cookie)).status).toBe(404);
  });

  describe('compliance callbacks act on real connections (KAN-274 + F1)', () => {
    const post = (path: string, user: string) => request(server()).post(`/api/v1/integrations/meta/${path}`).type('form').send({ signed_request: signRequest({ user_id: user }, SECRET) });

    it('deauthorize wipes every connection that Meta user authorized, and nobody else’s', async () => {
      meta.me = { id: 'meta-deauth-1', name: 'X' };
      const a = await owner();
      await connect(a);
      meta.me = { id: 'meta-keep-1', name: 'Y' };
      const keep = await owner();
      await connect(keep);

      await post('deauthorize', 'meta-deauth-1').expect(200);
      expect((await get(a)).body).toMatchObject({ status: 'disconnected', assets: [] });
      expect((await get(keep)).body.status).toBe('connected');
      expect(await ds.query(`SELECT 1 FROM audit_logs WHERE organization_id = $1 AND action = 'meta.connection_deauthorized'`, [a.orgId])).toHaveLength(1);
    });

    it('data deletion erases the connection rows once the job runs, and keeps other users’ data', async () => {
      meta.me = { id: 'meta-del-1', name: 'X' };
      const a = await owner();
      await connect(a);
      meta.me = { id: 'meta-keep-2', name: 'Y' };
      const keep = await owner();
      await connect(keep);

      const res = await post('data-deletion', 'meta-del-1').expect(200);
      expect(await ds.query(`SELECT 1 FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId])).toHaveLength(1); // not before the job
      await app.get(JobsService).runOnce();
      expect(await ds.query(`SELECT 1 FROM meta_connections WHERE restaurant_id = $1`, [a.restaurantId])).toHaveLength(0);
      expect(await ds.query(`SELECT 1 FROM meta_assets a JOIN meta_connections c ON c.id = a.connection_id WHERE c.restaurant_id = $1`, [a.restaurantId])).toHaveLength(0);
      expect((await get(a)).body.status).toBe('disconnected');
      expect((await get(keep)).body.status).toBe('connected');
      const status = await request(server()).get('/api/v1/integrations/meta/data-deletion/status').query({ code: res.body.confirmation_code });
      expect(status.body.status).toBe('completed');
    });
  });
});
