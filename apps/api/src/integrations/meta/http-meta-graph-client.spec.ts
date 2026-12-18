import type { AppConfig } from '../../config/configuration';
import { HttpMetaGraphClient } from './http-meta-graph-client';
import { MetaApiError, MetaNotConfiguredError } from './meta-graph-client';

const cfg: AppConfig['meta'] = {
  appId: 'app-1', appSecret: 'sec-1', configId: 'cfg-1', redirectUri: 'https://x.test/api/v1/integrations/meta/callback',
  verifyToken: '', graphVersion: 'v27.0', publicBaseUrl: '', enabled: true,
};
const BASES = { dialog: 'https://fb.test', graph: 'https://graph.test' };

type Reply = { status?: number; body: unknown };
function client(replies: Reply[], over: Partial<AppConfig['meta']> = {}) {
  const urls: string[] = [];
  const fetchFn = ((url: string) => {
    urls.push(url);
    const r = replies.shift() ?? { body: {} };
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
  }) as unknown as typeof fetch;
  return { c: new HttpMetaGraphClient({ ...cfg, ...over }, fetchFn, BASES), urls };
}
const q = (u: string) => new URL(u).searchParams;

describe('HttpMetaGraphClient', () => {
  it('buildAuthorizeUrl: FLfB dialog with config_id, redirect uri and state, on the pinned version', () => {
    const { c } = client([]);
    const u = new URL(c.buildAuthorizeUrl('st-1'));
    expect(`${u.origin}${u.pathname}`).toBe('https://fb.test/v27.0/dialog/oauth');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: 'app-1', config_id: 'cfg-1', state: 'st-1', response_type: 'code', redirect_uri: cfg.redirectUri });
  });

  it.each(['appId', 'appSecret', 'configId', 'redirectUri'] as const)('is not configured without %s', (k) => {
    const { c } = client([], { [k]: '' });
    expect(() => c.buildAuthorizeUrl('s')).toThrow(MetaNotConfiguredError);
  });

  it('exchangeCode: sends app credentials and the code; a missing expires_in means a non-expiring token', async () => {
    const { c, urls } = client([{ body: { access_token: 'tok' } }, { body: { access_token: 'tok2', expires_in: 5184000 } }]);
    expect(await c.exchangeCode('abc')).toEqual({ accessToken: 'tok', expiresInSeconds: null });
    expect(await c.exchangeCode('abc')).toEqual({ accessToken: 'tok2', expiresInSeconds: 5184000 });
    expect(urls[0]).toContain('https://graph.test/v27.0/oauth/access_token?');
    expect(Object.fromEntries(q(urls[0]))).toMatchObject({ client_id: 'app-1', client_secret: 'sec-1', code: 'abc', redirect_uri: cfg.redirectUri });
  });

  it('inspectToken: reads scopes and validity with the app token; expires_at 0 = never', async () => {
    const { c, urls } = client([{ body: { data: { is_valid: true, scopes: ['pages_show_list', 7], expires_at: 0, user_id: '99' } } }]);
    expect(await c.inspectToken('tok')).toEqual({ isValid: true, scopes: ['pages_show_list'], expiresAt: null, userId: '99', targets: {} });
    expect(q(urls[0]).get('input_token')).toBe('tok');
    expect(q(urls[0]).get('access_token')).toBe('app-1|sec-1');
  });

  it('inspectToken: a dated expiry is converted and an invalid token is reported', async () => {
    const { c } = client([{ body: { data: { is_valid: false, expires_at: 1798000000 } } }]);
    const info = await c.inspectToken('tok');
    expect(info.isValid).toBe(false);
    expect(info.expiresAt?.toISOString()).toBe(new Date(1798000000 * 1000).toISOString());
  });

  it('getMe', async () => {
    const { c } = client([{ body: { id: '12', name: 'Ana' } }]);
    expect(await c.getMe('tok')).toEqual({ id: '12', name: 'Ana' });
  });

  it('listPages: maps the Instagram account and drops rows without id or token; follows paging.next', async () => {
    const { c, urls } = client([
      { body: { data: [{ id: 'p1', name: 'A', access_token: 't1', instagram_business_account: { id: 'ig1', username: 'a' } }, { id: 'p2', name: 'no token' }], paging: { next: 'https://graph.test/next?after=1' } } },
      { body: { data: [{ id: 'p3', access_token: 't3' }] } },
    ]);
    expect(await c.listPages('tok')).toEqual([
      { id: 'p1', name: 'A', accessToken: 't1', instagram: { id: 'ig1', username: 'a' } },
      { id: 'p3', name: 'p3', accessToken: 't3', instagram: null },
    ]);
    expect(urls[1]).toBe('https://graph.test/next?after=1');
  });

  it('inspectToken: reads the granted asset ids per permission', async () => {
    const { c } = client([{ body: { data: { is_valid: true, granular_scopes: [{ scope: 'pages_show_list', target_ids: ['p1', 'p2'] }, { scope: 'ads_read', target_ids: ['555'] }] } } }]);
    expect((await c.inspectToken('tok')).targets).toEqual({ pages_show_list: ['p1', 'p2'], ads_read: ['555'] });
  });

  const unsupported = { status: 400, body: { error: { message: '(#100) Unsupported get request.', code: 100 } } };

  it('listPages: with a system-user token (#100 on /me/accounts) reads each granted Page by id', async () => {
    const { c, urls } = client([
      unsupported,
      { body: { id: 'p1', name: 'A', access_token: 't1', instagram_business_account: { id: 'ig1', username: 'a' } } },
      { body: { id: 'p2', name: 'B', access_token: 't2' } },
    ]);
    const pages = await c.listPages('tok', { pages_show_list: ['p1', 'p2'], pages_read_engagement: ['p1'] });
    expect(pages.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(urls[1]).toContain('/v27.0/p1?');
    expect(urls).toHaveLength(3);
  });

  it('listAdAccounts: fallback reads act_<id> from the granted ids', async () => {
    const { c, urls } = client([unsupported, { body: { id: 'act_555', name: 'Ads', currency: 'MXN', account_status: 1 } }]);
    expect(await c.listAdAccounts('tok', { ads_read: ['555'] })).toEqual([{ id: 'act_555', name: 'Ads', currency: 'MXN', status: 1 }]);
    expect(urls[1]).toContain('/v27.0/act_555?');
  });

  it('the fallback only applies to #100: any other failure still fails', async () => {
    const { c } = client([{ status: 500, body: {} }]);
    await expect(c.listPages('tok', { pages_show_list: ['p1'] })).rejects.toMatchObject({ status: 500 });
  });

  it('with no granted ids the fallback returns an empty list', async () => {
    const { c } = client([unsupported, unsupported]);
    expect(await c.listPages('tok', {})).toEqual([]);
    expect(await c.listAdAccounts('tok', undefined)).toEqual([]);
  });

  it('listAdAccounts', async () => {
    const { c } = client([{ body: { data: [{ id: 'act_1', name: 'X', currency: 'MXN', account_status: 1 }, { name: 'sin id' }] } }]);
    expect(await c.listAdAccounts('tok')).toEqual([{ id: 'act_1', name: 'X', currency: 'MXN', status: 1 }]);
  });

  it('errors are sanitized: no URL, token or Meta body in the message; code 190 is an auth error', async () => {
    const { c } = client([{ status: 400, body: { error: { message: 'Invalid OAuth access token SECRET-TOKEN-0123456789ABCDEF', code: 190 } } }]);
    const err = await c.getMe('SECRET-TOKEN').catch((e: unknown) => e as MetaApiError);
    expect(err).toBeInstanceOf(MetaApiError);
    expect(err.message).toBe('Meta respondio 400');
    expect(JSON.stringify(err)).not.toContain('SECRET-TOKEN');
    expect(err.detail).toBe('Invalid OAuth access token [redacted]');
    expect(err.status).toBe(400);
    expect(err.code).toBe(190);
    expect(err.isAuthError).toBe(true);
  });

  it('a network failure becomes MetaApiError status 0; a malformed 200 is a 502', async () => {
    const down = new HttpMetaGraphClient(cfg, () => Promise.reject(new Error('ECONNRESET https://graph.test/?access_token=SECRET')), BASES);
    const err = await down.getMe('tok').catch((e: unknown) => e as MetaApiError);
    expect(err).toMatchObject({ status: 0, message: 'Meta no respondio' });
    expect(err.message).not.toContain('SECRET');
    await expect(client([{ body: { nope: true } }]).c.exchangeCode('x')).rejects.toMatchObject({ status: 502 });
  });
});

describe('HttpMetaGraphClient.publishPagePhoto', () => {
  const photo = { bytes: Buffer.from([1, 2, 3]), contentType: 'image/png', filename: 'a.png' };

  function capture(replyBody: unknown, status = 200) {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchFn = ((url: string, init: RequestInit) => {
      seen.push({ url, init });
      return Promise.resolve(new Response(JSON.stringify(replyBody), { status }));
    }) as unknown as typeof fetch;
    return { c: new HttpMetaGraphClient(cfg, fetchFn, BASES), seen };
  }

  it('uploads the bytes as multipart to /{page}/photos with caption and the token in the body, and returns the feed post id', async () => {
    const { c, seen } = capture({ id: 'photo-1', post_id: 'p1_999' });
    expect(await c.publishPagePhoto('p1', 'page-token', photo, 'Hola')).toEqual({ id: 'p1_999' });
    expect(seen[0].url).toBe('https://graph.test/v27.0/p1/photos'); // no token in the URL
    const form = seen[0].init.body as FormData;
    expect(form.get('caption')).toBe('Hola');
    expect(form.get('access_token')).toBe('page-token');
    expect(form.get('published')).toBe('true');
    const file = form.get('source') as File;
    expect(file.name).toBe('a.png');
    expect(file.type).toBe('image/png');
    expect(file.size).toBe(3);
  });

  it('falls back to the photo id when Meta sends no post_id, and rejects a reply without any id', async () => {
    expect(await capture({ id: 'photo-1' }).c.publishPagePhoto('p1', 't', photo, 'x')).toEqual({ id: 'photo-1' });
    await expect(capture({}).c.publishPagePhoto('p1', 't', photo, 'x')).rejects.toMatchObject({ status: 502 });
  });

  it('errors are sanitized like every other call', async () => {
    const { c } = capture({ error: { message: 'Permissions error', code: 200 } }, 403);
    const err = await c.publishPagePhoto('p1', 'page-token', photo, 'x').catch((e: unknown) => e as MetaApiError);
    expect(err).toMatchObject({ status: 403, code: 200, message: 'Meta respondio 403' });
    expect(JSON.stringify(err)).not.toContain('page-token');
  });
});

describe('HttpMetaGraphClient.listPostComments', () => {
  it('reads top-level comments newest first with the token in the query, and maps them defensively', async () => {
    const { c, urls } = client([{ body: { data: [
      { id: 'c1', message: 'Delicioso', created_time: '2026-12-11T10:00:00+0000', from: { id: 'u1', name: 'Luis' }, like_count: 3, comment_count: 1, permalink_url: 'https://fb.test/c1' },
      { id: 'c2' },
      { message: 'sin id' },
    ] } }]);
    const out = await c.listPostComments('p1_9', 'page-token', 25);
    expect(out).toEqual([
      { id: 'c1', message: 'Delicioso', createdTime: '2026-12-11T10:00:00+0000', author: { id: 'u1', name: 'Luis' }, likeCount: 3, replyCount: 1, permalinkUrl: 'https://fb.test/c1' },
      { id: 'c2', message: '', createdTime: null, author: null, likeCount: 0, replyCount: 0, permalinkUrl: null },
    ]);
    expect(urls[0]).toContain('https://graph.test/v27.0/p1_9/comments?');
    expect(Object.fromEntries(q(urls[0]))).toMatchObject({ filter: 'toplevel', order: 'reverse_chronological', limit: '25', access_token: 'page-token' });
  });

  it('errors are sanitized and an empty reply is an empty list', async () => {
    expect(await client([{ body: {} }]).c.listPostComments('p1_9', 't', 10)).toEqual([]);
    const err = await client([{ status: 403, body: { error: { message: 'Permissions error', code: 200 } } }]).c.listPostComments('p1_9', 'page-token', 10).catch((e: unknown) => e as MetaApiError);
    expect(err).toMatchObject({ status: 403, code: 200, message: 'Meta respondio 403' });
    expect(JSON.stringify(err)).not.toContain('page-token');
  });
});

describe('HttpMetaGraphClient.replyToComment', () => {
  it('posts the message form-encoded to /{comment}/comments with the token in the body, not the URL', async () => {
    const reqs: Array<{ url: string; body: string; method: string }> = [];
    const fetchFn = ((url: string, init: RequestInit) => {
      reqs.push({ url, body: String(init.body), method: String(init.method) });
      return Promise.resolve(new Response(JSON.stringify({ id: 'c1_r9' }), { status: 200 }));
    }) as unknown as typeof fetch;
    const c = new HttpMetaGraphClient(cfg, fetchFn, BASES);
    expect(await c.replyToComment('p1_9_1', 'page-token', 'Gracias!')).toEqual({ id: 'c1_r9' });
    expect(reqs[0].method).toBe('POST');
    expect(reqs[0].url).toBe('https://graph.test/v27.0/p1_9_1/comments');
    expect(Object.fromEntries(new URLSearchParams(reqs[0].body))).toEqual({ message: 'Gracias!', access_token: 'page-token' });
  });

  it('rejects an invalid reply and sanitizes Meta errors', async () => {
    await expect(client([{ body: {} }]).c.replyToComment('p1_9_1', 't', 'hi')).rejects.toMatchObject({ status: 502 });
    const err = await client([{ status: 403, body: { error: { message: 'Permissions error', code: 200 } } }]).c.replyToComment('p1_9_1', 'page-token', 'hi').catch((e: unknown) => e as MetaApiError);
    expect(err).toMatchObject({ status: 403, code: 200, message: 'Meta respondio 403' });
    expect(JSON.stringify(err)).not.toContain('page-token');
  });
});
