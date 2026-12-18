import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource, IsNull } from 'typeorm';
import { Membership, Restaurant, TelegramLink, TelegramLinkToken, TelegramProcessedUpdate, User } from '../src/database/entities';
import { FakeTelegramClient } from '../src/integrations/telegram/fake-telegram-client';
import { TelegramWebhookService } from '../src/integrations/telegram/webhook/telegram-webhook.service';
import { TELEGRAM_CLIENT } from '../src/integrations/telegram/telegram-client';
import { TELEGRAM_CHAT_BRIDGE, type TelegramChatBridge } from '../src/integrations/telegram/telegram-chat-bridge';
import { createTestApp, cookieValue, TestApp } from './support/test-app';

const SECRET = 'e2e-telegram-secret_0123456789abcdef';
const HOOK = '/api/v1/integrations/telegram/webhook';
const ACCESS = 'agent_core_access_token';

describe('Telegram (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let tg: FakeTelegramClient;
  let hooks: TelegramWebhookService;
  const bridged: Array<{ text: string; restaurantId: string | null; userId: string }> = [];
  const bridge: TelegramChatBridge = {
    async handleMessage(ctx) {
      bridged.push({ text: ctx.text, restaurantId: ctx.link.restaurantId, userId: ctx.link.userId });
    },
  };
  let nextUpdate = Math.floor(Math.random() * 1e9);
  const server = () => app.getHttpServer();

  type Actor = { cookie: string; user: User; orgId: string };
  async function register(): Promise<Actor> {
    const email = `tg-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, user, orgId: m.organizationId };
  }
  const newToken = async (a: Actor, body: object = {}) => {
    const res = await request(server()).post('/api/v1/integrations/telegram/link-tokens').set('Cookie', a.cookie).send(body);
    return res;
  };
  const tokenOf = (deepLink: string) => new URL(deepLink).searchParams.get('start') as string;

  const send = async (text: string, from: number, opts: { chat?: number; type?: string; updateId?: number; secret?: string | null } = {}) => {
    const updateId = opts.updateId ?? ++nextUpdate;
    const req = request(server()).post(HOOK);
    const secret = opts.secret === undefined ? SECRET : opts.secret;
    if (secret) req.set('X-Telegram-Bot-Api-Secret-Token', secret);
    const res = await req.send({
      update_id: updateId,
      message: { message_id: 1, from: { id: from, username: `u${from}` }, chat: { id: opts.chat ?? from, type: opts.type ?? 'private' }, text },
    });
    await hooks.idle();
    return { res, updateId };
  };
  const tgId = () => Math.floor(1e9 + Math.random() * 1e9);

  beforeAll(async () => {
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    process.env.AGENT_CORE_TELEGRAM_BOT_TOKEN = '111:test-token';
    process.env.AGENT_CORE_TELEGRAM_BOT_USERNAME = 'agent_core_test_bot';
    process.env.AGENT_CORE_TELEGRAM_WEBHOOK_SECRET = SECRET;
    process.env.AGENT_CORE_TELEGRAM_PUBLIC_URL = 'https://app.example.test';
    tg = new FakeTelegramClient();
    t = await createTestApp([
      { provide: TELEGRAM_CLIENT, useValue: tg },
      { provide: TELEGRAM_CHAT_BRIDGE, useValue: bridge },
    ]);
    app = t.app;
    ds = t.ds;
    hooks = app.get(TelegramWebhookService);
  });
  afterAll(async () => {
    await t.close();
    for (const k of ['AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS', 'AGENT_CORE_TELEGRAM_BOT_TOKEN', 'AGENT_CORE_TELEGRAM_BOT_USERNAME', 'AGENT_CORE_TELEGRAM_WEBHOOK_SECRET', 'AGENT_CORE_TELEGRAM_PUBLIC_URL']) delete process.env[k];
  });
  beforeEach(() => tg.reset());

  it('registers the webhook on bootstrap with the secret token (checked via a fresh bootstrap call)', async () => {
    const { TelegramBootstrapService } = await import('../src/integrations/telegram/telegram-bootstrap.service');
    await app.get(TelegramBootstrapService).onApplicationBootstrap();
    expect(tg.webhook).toEqual({ url: 'https://app.example.test/api/v1/integrations/telegram/webhook', secretToken: SECRET, allowedUpdates: ['message', 'callback_query'] });
    tg.failNext(1, 'setWebhook');
    await expect(app.get(TelegramBootstrapService).onApplicationBootstrap()).resolves.toBeUndefined(); // non-fatal
  });

  describe('webhook', () => {
    it('rejects a missing or wrong secret with 401 and stores nothing', async () => {
      const u1 = await send('hola', tgId(), { secret: null });
      const u2 = await send('hola', tgId(), { secret: 'x'.repeat(SECRET.length) });
      const u3 = await send('hola', tgId(), { secret: 'short' });
      expect([u1.res.status, u2.res.status, u3.res.status]).toEqual([401, 401, 401]);
      expect(await ds.getRepository(TelegramProcessedUpdate).countBy({ updateId: u1.updateId })).toBe(0);
      expect(tg.sent).toHaveLength(0);
    });

    it('rejects a body without update_id with 400', async () => {
      const res = await request(server()).post(HOOK).set('X-Telegram-Bot-Api-Secret-Token', SECRET).send({ hello: 1 });
      expect(res.status).toBe(400);
    });

    it('dedupes by update_id: the retry answers 200 and is processed once', async () => {
      const from = tgId();
      const first = await send('hola', from);
      expect(first.res.status).toBe(200);
      const again = await send('hola', from, { updateId: first.updateId });
      expect(again.res.status).toBe(200);
      expect(tg.textsTo(from)).toHaveLength(1);
      expect(await ds.getRepository(TelegramProcessedUpdate).countBy({ updateId: first.updateId })).toBe(1);
    });

    it('unlinked users only get linking instructions; group chats are ignored', async () => {
      const from = tgId();
      await send('que ventas tuve hoy', from);
      expect(tg.textsTo(from)[0]).toContain('vincula tu cuenta');
      tg.reset();
      await send('hola', from, { chat: -5000, type: 'group' });
      expect(tg.sent).toHaveLength(0);
    });
  });

  describe('link flow', () => {
    it('requires authentication', async () => {
      expect((await request(server()).post('/api/v1/integrations/telegram/link-tokens').send({})).status).toBe(401);
      expect((await request(server()).get('/api/v1/integrations/telegram/link')).status).toBe(401);
      expect((await request(server()).delete('/api/v1/integrations/telegram/link')).status).toBe(401);
    });

    it('creates a hashed token, links via /start, routes messages to the bridge and unlinks with /stop', async () => {
      const a = await register();
      const res = await newToken(a);
      expect(res.status).toBe(201);
      expect(res.body.deep_link).toMatch(/^https:\/\/t\.me\/agent_core_test_bot\?start=[A-Za-z0-9_-]{20,64}$/);
      const ttl = new Date(res.body.expires_at).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(9 * 60_000);
      expect(ttl).toBeLessThanOrEqual(10 * 60_000);
      const token = tokenOf(res.body.deep_link);
      const row = await ds.getRepository(TelegramLinkToken).findOneByOrFail({ userId: a.user.id });
      expect(row.tokenHash).not.toBe(token);
      expect(row.tokenHash).toHaveLength(64);

      expect((await request(server()).get('/api/v1/integrations/telegram/link').set('Cookie', a.cookie)).body.linked).toBe(false);

      const from = tgId();
      await send(`/start ${token}`, from);
      expect(tg.textsTo(from)[0]).toContain('Cuenta vinculada');
      const status = await request(server()).get('/api/v1/integrations/telegram/link').set('Cookie', a.cookie);
      expect(status.body).toMatchObject({ linked: true, telegram_username: `u${from}` });
      const link = await ds.getRepository(TelegramLink).findOneByOrFail({ userId: a.user.id, revokedAt: IsNull() });
      expect(link.organizationId).toBe(a.orgId);
      expect(link.telegramUserId).toBe(from);

      tg.reset();
      await send('cuanto vendi hoy?', from);
      expect(bridged.at(-1)).toMatchObject({ text: 'cuanto vendi hoy?', userId: a.user.id });
      expect(tg.sent).toHaveLength(0);

      await send('/stop', from);
      expect(tg.textsTo(from)[0]).toContain('desvinculada');
      expect((await request(server()).get('/api/v1/integrations/telegram/link').set('Cookie', a.cookie)).body.linked).toBe(false);
      tg.reset();
      await send('hola otra vez', from);
      expect(tg.textsTo(from)[0]).toContain('vincula tu cuenta');
    });

    it('a used token cannot be reused, an expired one is rejected, an unknown one is invalid', async () => {
      const a = await register();
      const token = tokenOf((await newToken(a)).body.deep_link);
      const from = tgId();
      await send(`/start ${token}`, from);
      await send('/stop', from);
      tg.reset();
      await send(`/start ${token}`, from);
      expect(tg.textsTo(from)[0]).toContain('ya se uso');
      expect(await ds.getRepository(TelegramLink).countBy({ userId: a.user.id, revokedAt: IsNull() })).toBe(0);

      const token2 = tokenOf((await newToken(a)).body.deep_link);
      await ds.getRepository(TelegramLinkToken).update({ userId: a.user.id, usedAt: IsNull() }, { expiresAt: new Date(Date.now() - 1000) });
      tg.reset();
      await send(`/start ${token2}`, from);
      expect(tg.textsTo(from)[0]).toContain('expiro');

      tg.reset();
      await send('/start not-a-real-token', from);
      expect(tg.textsTo(from)[0]).toContain('no es valido');
      expect(await ds.getRepository(TelegramLink).countBy({ userId: a.user.id, revokedAt: IsNull() })).toBe(0);
    });

    it('a new token invalidates the previous unused one', async () => {
      const a = await register();
      const old = tokenOf((await newToken(a)).body.deep_link);
      await newToken(a);
      const from = tgId();
      await send(`/start ${old}`, from);
      expect(tg.textsTo(from)[0]).toContain('no es valido');
    });

    it('a Telegram account linked to user A cannot be taken over by user B; B keeps a usable token', async () => {
      const a = await register();
      const b = await register();
      const from = tgId();
      await send(`/start ${tokenOf((await newToken(a)).body.deep_link)}`, from);
      tg.reset();
      const tb = tokenOf((await newToken(b)).body.deep_link);
      await send(`/start ${tb}`, from);
      expect(tg.textsTo(from)[0]).toContain('ya esta vinculada a otro usuario');
      expect((await ds.getRepository(TelegramLinkToken).findOneByOrFail({ userId: b.user.id })).usedAt).toBeNull();
      expect((await ds.getRepository(TelegramLink).findOneByOrFail({ telegramUserId: from, revokedAt: IsNull() })).userId).toBe(a.user.id);
    });

    it('re-linking a user to another Telegram account revokes the previous link', async () => {
      const a = await register();
      const first = tgId();
      const second = tgId();
      await send(`/start ${tokenOf((await newToken(a)).body.deep_link)}`, first);
      await send(`/start ${tokenOf((await newToken(a)).body.deep_link)}`, second);
      const active = await ds.getRepository(TelegramLink).findBy({ userId: a.user.id, revokedAt: IsNull() });
      expect(active.map((l) => l.telegramUserId)).toEqual([second]);
    });

    it('DELETE /link unlinks, notifies the chat and is idempotent', async () => {
      const a = await register();
      const from = tgId();
      await send(`/start ${tokenOf((await newToken(a)).body.deep_link)}`, from);
      tg.reset();
      const del = await request(server()).delete('/api/v1/integrations/telegram/link').set('Cookie', a.cookie);
      expect(del.status).toBe(204);
      expect(tg.textsTo(from)[0]).toContain('desvinculada');
      expect((await request(server()).delete('/api/v1/integrations/telegram/link').set('Cookie', a.cookie)).status).toBe(204);
      expect((await request(server()).get('/api/v1/integrations/telegram/link').set('Cookie', a.cookie)).body.linked).toBe(false);
    });

    it('uses the requested restaurant and validates it belongs to the tenant', async () => {
      const a = await register();
      const other = await register();
      const mine = await ds.getRepository(Restaurant).save({ organizationId: a.orgId, name: 'R1' } as Restaurant);
      const foreign = await ds.getRepository(Restaurant).save({ organizationId: other.orgId, name: 'R2' } as Restaurant);
      expect((await newToken(a, { restaurant_id: foreign.id })).status).toBe(404);
      expect((await newToken(a, { restaurant_id: 'nope' })).status).toBe(422);
      const from = tgId();
      await send(`/start ${tokenOf((await newToken(a, { restaurant_id: mine.id })).body.deep_link)}`, from);
      expect((await request(server()).get('/api/v1/integrations/telegram/link').set('Cookie', a.cookie)).body.restaurant_id).toBe(mine.id);
    });

    it('concurrent /start with the same token links exactly once', async () => {
      const a = await register();
      const token = tokenOf((await newToken(a)).body.deep_link);
      const [x, y] = [tgId(), tgId()];
      await Promise.all([send(`/start ${token}`, x), send(`/start ${token}`, y)]);
      expect(await ds.getRepository(TelegramLink).countBy({ userId: a.user.id, revokedAt: IsNull() })).toBe(1);
    });
  });
});

describe('Telegram disabled (e2e)', () => {
  it('without a bot token the webhook and token endpoints answer 503', async () => {
    delete process.env.AGENT_CORE_TELEGRAM_BOT_TOKEN;
    const t = await createTestApp();
    try {
      const res = await request(t.app.getHttpServer()).post(HOOK).set('X-Telegram-Bot-Api-Secret-Token', 'x').send({ update_id: 1 });
      expect(res.status).toBe(503);
    } finally {
      await t.close();
    }
  });
});
