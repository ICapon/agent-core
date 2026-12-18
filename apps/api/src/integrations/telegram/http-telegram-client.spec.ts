import { HttpTelegramClient } from './http-telegram-client';
import { TelegramApiError, TelegramNotConfiguredError } from './telegram-client';

const TOKEN = '123456:SECRET-token';

function mockFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fn = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe('HttpTelegramClient', () => {
  it('sendMessage maps params to the Bot API and returns the message id', async () => {
    const { fn, calls } = mockFetch(200, { ok: true, result: { message_id: 42 } });
    const c = new HttpTelegramClient({ botToken: TOKEN, fetchFn: fn });
    const r = await c.sendMessage({
      chatId: 7, text: 'hola', parseMode: 'HTML', replyToMessageId: 3,
      replyMarkup: { inlineKeyboard: [[{ text: 'Si', callbackData: 'a:1' }]] },
    });
    expect(r).toEqual({ messageId: 42 });
    expect(calls[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(calls[0].body).toEqual({
      chat_id: 7, text: 'hola', parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: 'Si', callback_data: 'a:1' }]] },
      reply_parameters: { message_id: 3, allow_sending_without_reply: true },
    });
  });

  it('setWebhook sends secret_token and allowed_updates', async () => {
    const { fn, calls } = mockFetch(200, { ok: true, result: true });
    await new HttpTelegramClient({ botToken: TOKEN, fetchFn: fn }).setWebhook({ url: 'https://x/hook', secretToken: 's3', allowedUpdates: ['message'] });
    expect(calls[0].body).toEqual({ url: 'https://x/hook', secret_token: 's3', allowed_updates: ['message'] });
  });

  it('getMe, sendChatAction, answerCallbackQuery, editMessageReplyMarkup and deleteWebhook hit the right methods', async () => {
    const { fn, calls } = mockFetch(200, { ok: true, result: { id: 9, username: 'bot', first_name: 'B' } });
    const c = new HttpTelegramClient({ botToken: TOKEN, fetchFn: fn });
    expect(await c.getMe()).toEqual({ id: 9, username: 'bot', firstName: 'B' });
    await c.sendChatAction(1);
    await c.answerCallbackQuery('cb', { text: 'ok' });
    await c.editMessageReplyMarkup(1, 5);
    await c.deleteWebhook({ dropPendingUpdates: true });
    expect(calls.map((x) => x.url.split('/').pop())).toEqual(['getMe', 'sendChatAction', 'answerCallbackQuery', 'editMessageReplyMarkup', 'deleteWebhook']);
    expect(calls[1].body).toEqual({ chat_id: 1, action: 'typing' });
    expect(calls[3].body).toEqual({ chat_id: 1, message_id: 5, reply_markup: { inline_keyboard: [] } });
    expect(calls[4].body).toEqual({ drop_pending_updates: true });
  });

  it('429 exposes retry_after as a typed error', async () => {
    const { fn } = mockFetch(429, { ok: false, error_code: 429, description: 'Too Many Requests: retry after 5', parameters: { retry_after: 5 } });
    const err = await new HttpTelegramClient({ botToken: TOKEN, fetchFn: fn }).sendMessage({ chatId: 1, text: 'x' }).catch((e) => e as TelegramApiError);
    expect(err).toBeInstanceOf(TelegramApiError);
    expect(err.status).toBe(429);
    expect(err.isRateLimited).toBe(true);
    expect(err.retryAfterSeconds).toBe(5);
  });

  it('API errors keep the description but never the token; network errors are typed with status 0', async () => {
    const { fn } = mockFetch(403, { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' });
    const e1 = await new HttpTelegramClient({ botToken: TOKEN, fetchFn: fn }).sendMessage({ chatId: 1, text: 'x' }).catch((e) => e as TelegramApiError);
    expect(e1.status).toBe(403);
    expect(e1.message).toContain('blocked by the user');
    expect(e1.message).not.toContain('SECRET');
    const boom = (async () => { throw new Error(`connect ECONNREFUSED https://api.telegram.org/bot${TOKEN}/x`); }) as unknown as typeof fetch;
    const e2 = await new HttpTelegramClient({ botToken: TOKEN, fetchFn: boom }).getMe().catch((e) => e as TelegramApiError);
    expect(e2.status).toBe(0);
    expect(e2.message).not.toContain('SECRET');
  });

  it('without a token it fails with TelegramNotConfiguredError and does not call the network', async () => {
    const { fn } = mockFetch(200, { ok: true, result: true });
    await expect(new HttpTelegramClient({ botToken: '', fetchFn: fn }).getMe()).rejects.toBeInstanceOf(TelegramNotConfiguredError);
    expect(fn).not.toHaveBeenCalled();
  });
});
