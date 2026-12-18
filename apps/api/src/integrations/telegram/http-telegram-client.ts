import {
  TelegramApiError,
  TelegramNotConfiguredError,
  type TelegramBotInfo,
  type TelegramChatAction,
  type TelegramClient,
  type TelegramInlineKeyboard,
  type TelegramSendMessageParams,
  type TelegramSetWebhookParams,
} from './telegram-client';

export interface HttpTelegramClientOptions {
  botToken: string;
  /** Overridable in tests. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

const keyboard = (k: TelegramInlineKeyboard) => ({
  inline_keyboard: k.inlineKeyboard.map((row) =>
    row.map((b) => ({ text: b.text, ...(b.callbackData !== undefined && { callback_data: b.callbackData }), ...(b.url !== undefined && { url: b.url }) })),
  ),
});

/** Telegram Bot API over HTTPS (`https://api.telegram.org/bot<token>/<method>`). The token is never logged or put in errors. */
export class HttpTelegramClient implements TelegramClient {
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly opts: HttpTelegramClientOptions) {
    this.fetchFn = opts.fetchFn ?? fetch;
    this.baseUrl = (opts.baseUrl ?? 'https://api.telegram.org').replace(/\/+$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  private async call<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!this.opts.botToken) throw new TelegramNotConfiguredError();
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/bot${this.opts.botToken}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // The underlying error can embed the URL (and therefore the token): do not propagate it.
      throw new TelegramApiError(0, `Telegram ${method}: network error`);
    }
    type Envelope = { ok?: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };
    let body: Envelope | null = null;
    try {
      body = (await res.json()) as Envelope;
    } catch {
      body = null;
    }
    if (!res.ok || !body?.ok) {
      const status = body?.error_code ?? res.status;
      throw new TelegramApiError(status, `Telegram ${method} failed (${status}): ${body?.description ?? 'no description'}`, body?.parameters?.retry_after);
    }
    return body.result as T;
  }

  async sendMessage(p: TelegramSendMessageParams): Promise<{ messageId: number }> {
    const r = await this.call<{ message_id: number }>('sendMessage', {
      chat_id: p.chatId,
      text: p.text,
      ...(p.parseMode && { parse_mode: p.parseMode }),
      ...(p.replyMarkup && { reply_markup: keyboard(p.replyMarkup) }),
      ...(p.replyToMessageId !== undefined && { reply_parameters: { message_id: p.replyToMessageId, allow_sending_without_reply: true } }),
      ...(p.disableWebPagePreview && { link_preview_options: { is_disabled: true } }),
    });
    return { messageId: r.message_id };
  }

  async sendChatAction(chatId: number | string, action: TelegramChatAction = 'typing'): Promise<void> {
    await this.call('sendChatAction', { chat_id: chatId, action });
  }

  async answerCallbackQuery(id: string, o?: { text?: string; showAlert?: boolean }): Promise<void> {
    await this.call('answerCallbackQuery', { callback_query_id: id, ...(o?.text && { text: o.text }), ...(o?.showAlert && { show_alert: true }) });
  }

  async editMessageReplyMarkup(chatId: number | string, messageId: number, replyMarkup?: TelegramInlineKeyboard): Promise<void> {
    await this.call('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: replyMarkup ? keyboard(replyMarkup) : { inline_keyboard: [] },
    });
  }

  async setWebhook(p: TelegramSetWebhookParams): Promise<void> {
    await this.call('setWebhook', {
      url: p.url,
      ...(p.secretToken && { secret_token: p.secretToken }),
      ...(p.allowedUpdates && { allowed_updates: p.allowedUpdates }),
      ...(p.maxConnections !== undefined && { max_connections: p.maxConnections }),
      ...(p.dropPendingUpdates && { drop_pending_updates: true }),
    });
  }

  async deleteWebhook(o?: { dropPendingUpdates?: boolean }): Promise<void> {
    await this.call('deleteWebhook', o?.dropPendingUpdates ? { drop_pending_updates: true } : {});
  }

  async getMe(): Promise<TelegramBotInfo> {
    const r = await this.call<{ id: number; username?: string; first_name: string }>('getMe');
    return { id: r.id, username: r.username ?? '', firstName: r.first_name };
  }
}
