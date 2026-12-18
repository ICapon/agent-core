/** Telegram Bot API contract (KAN-357). The HTTP implementation and the test fake satisfy the same interface. */
export const TELEGRAM_CLIENT = Symbol('TELEGRAM_CLIENT');

export type TelegramParseMode = 'HTML' | 'MarkdownV2';

export interface TelegramInlineButton {
  text: string;
  /** Up to 64 bytes. */
  callbackData?: string;
  url?: string;
}

export interface TelegramInlineKeyboard {
  inlineKeyboard: TelegramInlineButton[][];
}

export interface TelegramSendMessageParams {
  chatId: number | string;
  /** Up to 4096 characters (the caller splits longer texts). */
  text: string;
  parseMode?: TelegramParseMode;
  replyMarkup?: TelegramInlineKeyboard;
  replyToMessageId?: number;
  disableWebPagePreview?: boolean;
}

export type TelegramChatAction = 'typing' | 'upload_photo' | 'upload_document';

export interface TelegramBotInfo {
  id: number;
  username: string;
  firstName: string;
}

export interface TelegramSetWebhookParams {
  url: string;
  secretToken?: string;
  allowedUpdates?: string[];
  maxConnections?: number;
  dropPendingUpdates?: boolean;
}

export interface TelegramClient {
  /** Returns the id of the sent message. */
  sendMessage(params: TelegramSendMessageParams): Promise<{ messageId: number }>;
  sendChatAction(chatId: number | string, action?: TelegramChatAction): Promise<void>;
  answerCallbackQuery(callbackQueryId: string, opts?: { text?: string; showAlert?: boolean }): Promise<void>;
  /** `replyMarkup` omitted/undefined removes the keyboard. */
  editMessageReplyMarkup(chatId: number | string, messageId: number, replyMarkup?: TelegramInlineKeyboard): Promise<void>;
  setWebhook(params: TelegramSetWebhookParams): Promise<void>;
  deleteWebhook(opts?: { dropPendingUpdates?: boolean }): Promise<void>;
  getMe(): Promise<TelegramBotInfo>;
}

/** Error returned by the Bot API (or a network failure, `status` 0). The message never includes the bot token. */
export class TelegramApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Seconds to wait before retrying, present on 429 (`parameters.retry_after`). */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

export class TelegramNotConfiguredError extends Error {
  constructor() {
    super('Telegram integration is not configured');
    this.name = 'TelegramNotConfiguredError';
  }
}
