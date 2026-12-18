import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource, IsNull } from 'typeorm';
import { Membership, Restaurant, Role, TelegramLink, User } from '../src/database/entities';
import {
  AgentChatBridge,
  AgentConversationBusyError,
  AgentProposalNotPendingError,
  AgentProposalsClient,
  AgentUnavailableError,
  type AgentChatRequest,
  type AgentChatResult,
} from '../src/integrations/telegram/bridge';
import { FakeTelegramClient } from '../src/integrations/telegram/fake-telegram-client';
import { TelegramSender } from '../src/integrations/telegram/telegram-sender';
import { TELEGRAM_CLIENT } from '../src/integrations/telegram/telegram-client';
import { TelegramWebhookService } from '../src/integrations/telegram/webhook/telegram-webhook.service';
import { createTestApp, cookieValue, TestApp } from './support/test-app';

const SECRET = 'e2e-telegram-chat-secret_0123456789abcdef';
const HOOK = '/api/v1/integrations/telegram/webhook';
const ACCESS = 'agent_core_access_token';

describe('Telegram chat + proposals (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let tg: FakeTelegramClient;
  let hooks: TelegramWebhookService;
  const chatCalls: AgentChatRequest[] = [];
  let chatImpl: (req: AgentChatRequest) => Promise<AgentChatResult> = async () => ({ text: 'ok', proposals: [], conversationId: null });
  const decisions: Array<{ userId: string; tenantId: string; proposalId: string; decision: string }> = [];
  let decideImpl: () => Promise<{ status: string }> = async () => ({ status: 'approved' });
  const fakeAgent = {
    chat: async (req: AgentChatRequest) => {
      chatCalls.push(req);
      return chatImpl(req);
    },
  };
  const fakeProposals = {
    get: async (_u: string, _t: string, id: string) => ({ id, kind: 'holiday_hours', status: 'pending', restaurant_id: randomUUID(), summary: 'Horario especial 24-dic: 10:00-15:00' }),
    decide: async (userId: string, tenantId: string, proposalId: string, decision: string) => {
      decisions.push({ userId, tenantId, proposalId, decision });
      return { id: proposalId, kind: 'holiday_hours', restaurant_id: '', summary: '', ...(await decideImpl()) };
    },
  };
  let nextUpdate = Math.floor(Math.random() * 1e9);
  const server = () => app.getHttpServer();
  const tgId = () => Math.floor(1e9 + Math.random() * 1e9);

  type Actor = { user: User; orgId: string; tgUser: number };
  async function linked(role?: Role): Promise<Actor> {
    const email = `tgc-${randomUUID()}@example.com`;
    const reg = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(reg.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    if (role) await ds.getRepository(Membership).update({ id: m.id }, { role });
    const cookie = `${ACCESS}=${cookieValue(reg, ACCESS)}`;
    const res = await request(server()).post('/api/v1/integrations/telegram/link-tokens').set('Cookie', cookie).send({});
    const token = new URL(res.body.deep_link).searchParams.get('start') as string;
    const tgUser = tgId();
    await post({ message: { message_id: 1, from: { id: tgUser }, chat: { id: tgUser, type: 'private' }, text: `/start ${token}` } });
    await hooks.idle();
    tg.reset();
    return { user, orgId: m.organizationId, tgUser };
  }
  const post = async (body: object) => request(server()).post(HOOK).set('X-Telegram-Bot-Api-Secret-Token', SECRET).send({ update_id: ++nextUpdate, ...body });
  const say = async (a: Actor, text: string) => {
    await post({ message: { message_id: 2, from: { id: a.tgUser }, chat: { id: a.tgUser, type: 'private' }, text } });
    await hooks.idle();
  };
  const press = async (presser: number, chat: number, data: string, messageId = 500) => {
    await post({ callback_query: { id: `cb-${nextUpdate}`, from: { id: presser }, message: { message_id: messageId, chat: { id: chat, type: 'private' } }, data } });
    await hooks.idle();
  };
  const linkOf = (a: Actor) => ds.getRepository(TelegramLink).findOneByOrFail({ userId: a.user.id, revokedAt: IsNull() });
  const PID = '5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f';
  const cbData = (action: 'a' | 'r') => `p:${action}:${PID.replace(/-/g, '')}`;

  beforeAll(async () => {
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    process.env.AGENT_CORE_TELEGRAM_BOT_TOKEN = '111:test-token';
    process.env.AGENT_CORE_TELEGRAM_BOT_USERNAME = 'agent_core_test_bot';
    process.env.AGENT_CORE_TELEGRAM_WEBHOOK_SECRET = SECRET;
    tg = new FakeTelegramClient();
    t = await createTestApp([
      { provide: TELEGRAM_CLIENT, useValue: tg },
      { provide: AgentChatBridge, useValue: fakeAgent },
      { provide: AgentProposalsClient, useValue: fakeProposals },
    ]);
    app = t.app;
    ds = t.ds;
    hooks = app.get(TelegramWebhookService);
    app.get(TelegramSender).minIntervalMs = 0;
  });
  afterAll(async () => {
    await t.close();
    for (const k of ['AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS', 'AGENT_CORE_TELEGRAM_BOT_TOKEN', 'AGENT_CORE_TELEGRAM_BOT_USERNAME', 'AGENT_CORE_TELEGRAM_WEBHOOK_SECRET']) delete process.env[k];
  });
  beforeEach(() => {
    tg.reset();
    chatCalls.length = 0;
    decisions.length = 0;
    chatImpl = async () => ({ text: 'ok', proposals: [], conversationId: null });
    decideImpl = async () => ({ status: 'approved' });
  });

  it('relays a chat turn: identity from the link, HTML reply, conversation persisted and reused', async () => {
    const a = await linked();
    chatImpl = async () => ({ text: 'Vendiste **$1,200** hoy <hoy>', proposals: [], conversationId: 'conv-1' });
    await say(a, 'cuanto vendi hoy?');
    expect(chatCalls[0]).toMatchObject({ userId: a.user.id, tenantId: a.orgId, message: 'cuanto vendi hoy?', conversationId: null });
    expect(tg.actions[0]).toMatchObject({ chatId: a.tgUser, action: 'typing' });
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0].parseMode).toBe('HTML');
    expect(tg.sent[0].text).toContain('<b>$1,200</b>');
    expect(tg.sent[0].text).toContain('&lt;hoy&gt;');
    expect((await linkOf(a)).conversationId).toBe('conv-1');
    await say(a, 'y ayer?');
    expect(chatCalls[1].conversationId).toBe('conv-1');
  });

  it('falls back to plain text when Telegram rejects the HTML', async () => {
    const a = await linked();
    chatImpl = async () => ({ text: 'hola **mundo**', proposals: [], conversationId: null });
    tg.failNext(1, 'sendMessage', 400);
    await say(a, 'hola');
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0].parseMode).toBeUndefined();
    expect(tg.sent[0].text).toBe('hola mundo');
  });

  it('retries after a 429 from Telegram', async () => {
    const a = await linked();
    tg.failNext(1, 'sendMessage', 429);
    await say(a, 'hola');
    expect(tg.sent).toHaveLength(1);
    expect(tg.calls.filter((c) => c === 'sendMessage')).toHaveLength(2);
  });

  it('answers "still processing" to a second message while a turn is running', async () => {
    const a = await linked();
    let release!: (r: AgentChatResult) => void;
    chatImpl = () => new Promise((res) => (release = res));
    await post({ message: { message_id: 2, from: { id: a.tgUser }, chat: { id: a.tgUser, type: 'private' }, text: 'primero' } });
    for (let i = 0; i < 50 && chatCalls.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(chatCalls).toHaveLength(1);
    await post({ message: { message_id: 3, from: { id: a.tgUser }, chat: { id: a.tgUser, type: 'private' }, text: 'segundo' } });
    for (let i = 0; i < 50 && tg.sent.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(tg.textsTo(a.tgUser)[0]).toContain('Sigo procesando tu mensaje anterior');
    expect(chatCalls).toHaveLength(1);
    release({ text: 'listo', proposals: [], conversationId: null });
    await hooks.idle();
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('listo');
  });

  it('maps agent errors to friendly Spanish messages (busy, unavailable)', async () => {
    const a = await linked();
    chatImpl = async () => {
      throw new AgentConversationBusyError();
    };
    await say(a, 'hola');
    expect(tg.textsTo(a.tgUser)[0]).toContain('Sigo procesando tu mensaje anterior');
    tg.reset();
    chatImpl = async () => {
      throw new AgentUnavailableError('down');
    };
    await say(a, 'hola');
    expect(tg.textsTo(a.tgUser)[0]).toContain('no esta disponible');
    expect(tg.textsTo(a.tgUser)[0]).not.toContain('down');
  });

  it('/nuevo clears the conversation; /ayuda lists commands', async () => {
    const a = await linked();
    chatImpl = async () => ({ text: 'ok', proposals: [], conversationId: 'conv-x' });
    await say(a, 'hola');
    expect((await linkOf(a)).conversationId).toBe('conv-x');
    await say(a, '/nuevo');
    expect((await linkOf(a)).conversationId).toBeNull();
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('conversacion nueva');
    await say(a, '/ayuda');
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('/restaurante');
  });

  it('/restaurante lists tenant restaurants; selecting one sets it and clears the conversation; foreign restaurants are refused', async () => {
    const a = await linked();
    const other = await linked();
    const mine = await ds.getRepository(Restaurant).save({ organizationId: a.orgId, name: 'Tacos Centro' } as Restaurant);
    const foreign = await ds.getRepository(Restaurant).save({ organizationId: other.orgId, name: 'Ajeno' } as Restaurant);
    chatImpl = async () => ({ text: 'ok', proposals: [], conversationId: 'conv-r' });
    await say(a, 'hola');
    tg.reset();
    await say(a, '/restaurante');
    const kb = tg.sent[0].replyMarkup?.inlineKeyboard.flat() ?? [];
    expect(kb.map((b) => b.text)).toEqual(['Tacos Centro']);
    await press(a.tgUser, a.tgUser, kb[0].callbackData as string);
    const link = await linkOf(a);
    expect(link.restaurantId).toBe(mine.id);
    expect(link.conversationId).toBeNull();
    expect(tg.keyboardEdits).toHaveLength(1);
    await say(a, 'ventas');
    expect(chatCalls.at(-1)?.restaurantId).toBe(mine.id);

    tg.reset();
    await press(a.tgUser, a.tgUser, `rs:${foreign.id.replace(/-/g, '')}`);
    expect(tg.callbackAnswers[0].showAlert).toBe(true);
    expect((await linkOf(a)).restaurantId).toBe(mine.id);
  });

  it('sends a proposal card with approve/reject buttons for an approver, and approves it as the linked user', async () => {
    const a = await linked();
    chatImpl = async () => ({ text: 'Te propongo un horario especial.', proposals: [{ proposalId: PID, kind: 'holiday_hours' }], conversationId: 'c' });
    await say(a, 'cierra el 24');
    const card = tg.sent.find((m) => m.replyMarkup);
    expect(card?.text).toContain('Horario especial');
    expect(card?.text).toContain('10:00-15:00');
    expect(card?.replyMarkup?.inlineKeyboard[0].map((b) => b.callbackData)).toEqual([cbData('a'), cbData('r')]);

    tg.reset();
    await press(a.tgUser, a.tgUser, cbData('a'), 777);
    expect(decisions).toEqual([{ userId: a.user.id, tenantId: a.orgId, proposalId: PID, decision: 'approve' }]);
    expect(tg.callbackAnswers).toHaveLength(1);
    expect(tg.keyboardEdits).toEqual([{ chatId: a.tgUser, messageId: 777, replyMarkup: undefined }]);
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('aprobada');
  });

  it('rejects a proposal', async () => {
    const a = await linked();
    decideImpl = async () => ({ status: 'rejected' });
    await press(a.tgUser, a.tgUser, cbData('r'));
    expect(decisions[0]).toMatchObject({ decision: 'reject', userId: a.user.id });
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('rechazada');
  });

  it('already decided proposals are reported gracefully and the keyboard is removed', async () => {
    const a = await linked();
    decideImpl = async () => {
      throw new AgentProposalNotPendingError('x');
    };
    await press(a.tgUser, a.tgUser, cbData('a'));
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('ya no esta pendiente');
    expect(tg.keyboardEdits).toHaveLength(1);
  });

  it('a transient failure keeps the keyboard so the user can retry', async () => {
    const a = await linked();
    decideImpl = async () => {
      throw new AgentUnavailableError('down');
    };
    await press(a.tgUser, a.tgUser, cbData('a'));
    expect(tg.keyboardEdits).toHaveLength(0);
    expect(tg.textsTo(a.tgUser).at(-1)).toContain('Intenta de nuevo');
  });

  it('a callback from a user other than the linked one (or from another chat) never decides', async () => {
    const a = await linked();
    const stranger = tgId();
    await press(stranger, a.tgUser, cbData('a')); // unlinked stranger pressing in A's chat
    expect(decisions).toHaveLength(0);
    expect(tg.callbackAnswers[0].showAlert).toBe(true);
    const b = await linked();
    tg.reset();
    await press(b.tgUser, a.tgUser, cbData('a')); // linked user B, but the button is in A's chat
    expect(decisions).toHaveLength(0);
    expect(tg.callbackAnswers[0].text).toContain('no permitida');
  });

  it('members without approval rights get the card without buttons and cannot decide by callback', async () => {
    const a = await linked(Role.proposer);
    chatImpl = async () => ({ text: 'Propuesta lista', proposals: [{ proposalId: PID, kind: 'holiday_hours' }], conversationId: null });
    await say(a, 'cierra el 24');
    const card = tg.sent.find((m) => m.text.includes('Horario especial'));
    expect(card?.replyMarkup).toBeUndefined();
    expect(card?.text).toContain('Tu rol no permite aprobar');
    tg.reset();
    await press(a.tgUser, a.tgUser, cbData('a'));
    expect(decisions).toHaveLength(0);
    expect(tg.callbackAnswers[0]).toMatchObject({ showAlert: true });
  });
});
