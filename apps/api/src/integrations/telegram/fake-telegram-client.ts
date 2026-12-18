import {
  TelegramApiError,
  type TelegramBotInfo,
  type TelegramChatAction,
  type TelegramClient,
  type TelegramInlineKeyboard,
  type TelegramSendMessageParams,
  type TelegramSetWebhookParams,
} from './telegram-client';

/** In-memory Telegram for tests (no network). Records every call; `failNext` simulates Bot API failures. */
export class FakeTelegramClient implements TelegramClient {
  readonly sent: Array<TelegramSendMessageParams & { messageId: number }> = [];
  readonly actions: Array<{ chatId: number | string; action: TelegramChatAction }> = [];
  readonly callbackAnswers: Array<{ id: string; text?: string; showAlert?: boolean }> = [];
  readonly keyboardEdits: Array<{ chatId: number | string; messageId: number; replyMarkup?: TelegramInlineKeyboard }> = [];
  webhook: TelegramSetWebhookParams | null = null;
  readonly calls: string[] = [];
  bot: TelegramBotInfo = { id: 1, username: 'agent_core_test_bot', firstName: 'Agent Core' };
  private nextId = 100;
  private failures = 0;
  private failOnly: string | null = null;
  private failStatus = 503;

  failNext(n = 1, only?: string, status = 503): void {
    this.failures = n;
    this.failOnly = only ?? null;
    this.failStatus = status;
  }

  /** Texts sent to a chat, in order. */
  textsTo(chatId: number | string): string[] {
    return this.sent.filter((m) => String(m.chatId) === String(chatId)).map((m) => m.text);
  }

  reset(): void {
    this.sent.length = 0;
    this.actions.length = 0;
    this.callbackAnswers.length = 0;
    this.keyboardEdits.length = 0;
    this.calls.length = 0;
    this.webhook = null;
  }

  private enter(name: string): void {
    this.calls.push(name);
    if (this.failures > 0 && (!this.failOnly || this.failOnly === name)) {
      this.failures -= 1;
      throw new TelegramApiError(this.failStatus, `fake ${name} failure`, this.failStatus === 429 ? 1 : undefined);
    }
  }

  async sendMessage(p: TelegramSendMessageParams): Promise<{ messageId: number }> {
    this.enter('sendMessage');
    const messageId = this.nextId++;
    this.sent.push({ ...p, messageId });
    return { messageId };
  }

  async sendChatAction(chatId: number | string, action: TelegramChatAction = 'typing'): Promise<void> {
    this.enter('sendChatAction');
    this.actions.push({ chatId, action });
  }

  async answerCallbackQuery(id: string, o?: { text?: string; showAlert?: boolean }): Promise<void> {
    this.enter('answerCallbackQuery');
    this.callbackAnswers.push({ id, ...o });
  }

  async editMessageReplyMarkup(chatId: number | string, messageId: number, replyMarkup?: TelegramInlineKeyboard): Promise<void> {
    this.enter('editMessageReplyMarkup');
    this.keyboardEdits.push({ chatId, messageId, replyMarkup });
  }

  async setWebhook(p: TelegramSetWebhookParams): Promise<void> {
    this.enter('setWebhook');
    this.webhook = p;
  }

  async deleteWebhook(): Promise<void> {
    this.enter('deleteWebhook');
    this.webhook = null;
  }

  async getMe(): Promise<TelegramBotInfo> {
    this.enter('getMe');
    return this.bot;
  }
}
