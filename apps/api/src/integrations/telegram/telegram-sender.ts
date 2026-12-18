import { Inject, Injectable } from '@nestjs/common';
import { splitMessage } from './format';
import { markdownToTelegramHtml } from './format';
import { TELEGRAM_CLIENT, TelegramApiError, type TelegramClient, type TelegramInlineKeyboard } from './telegram-client';

const MAX_RETRIES = 3;
const MAX_RETRY_AFTER_MS = 30_000;

/** Telegram-HTML -> plain text (used when Telegram rejects the markup). */
export function htmlToPlain(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/**
 * Outbound helper for chat replies: respects ~1 message/second per chat, retries on 429 honouring `retry_after`
 * and falls back to plain text when Telegram rejects the HTML (400 "can't parse entities").
 */
@Injectable()
export class TelegramSender {
  /** Minimum gap between messages to the same chat. Tests set it to 0. */
  minIntervalMs = 1000;
  private readonly lastSent = new Map<string, number>();

  constructor(@Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient) {}

  /** Converts Markdown (agent output) to Telegram HTML, splits it and sends every chunk. Keyboard goes on the last chunk. */
  async sendMarkdown(chatId: number, markdown: string, replyMarkup?: TelegramInlineKeyboard): Promise<void> {
    await this.sendHtml(chatId, markdownToTelegramHtml(markdown), replyMarkup);
  }

  async sendHtml(chatId: number, html: string, replyMarkup?: TelegramInlineKeyboard): Promise<number[]> {
    const chunks = splitMessage(html);
    const ids: number[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const markup = i === chunks.length - 1 ? replyMarkup : undefined;
      ids.push(await this.sendChunk(chatId, chunks[i], markup));
    }
    return ids;
  }

  sendPlain(chatId: number, text: string, replyMarkup?: TelegramInlineKeyboard): Promise<number> {
    return this.paced(chatId, async () => (await this.telegram.sendMessage({ chatId, text, replyMarkup })).messageId);
  }

  private async sendChunk(chatId: number, html: string, replyMarkup?: TelegramInlineKeyboard): Promise<number> {
    try {
      return await this.paced(chatId, async () => (await this.telegram.sendMessage({ chatId, text: html, parseMode: 'HTML', replyMarkup })).messageId);
    } catch (err) {
      if (err instanceof TelegramApiError && err.status === 400) return this.sendPlain(chatId, htmlToPlain(html), replyMarkup);
      throw err;
    }
  }

  private async paced<T>(chatId: number, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const key = String(chatId);
      const wait = (this.lastSent.get(key) ?? 0) + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        const out = await fn();
        this.mark(key);
        return out;
      } catch (err) {
        this.mark(key);
        if (err instanceof TelegramApiError && err.isRateLimited && attempt < MAX_RETRIES) {
          await sleep(Math.min(Math.max(err.retryAfterSeconds ?? 1, 0) * 1000, MAX_RETRY_AFTER_MS));
          continue;
        }
        throw err;
      }
    }
  }

  private mark(key: string): void {
    this.lastSent.set(key, Date.now());
    if (this.lastSent.size > 2000) {
      const cutoff = Date.now() - 60_000;
      for (const [k, v] of this.lastSent) if (v < cutoff) this.lastSent.delete(k);
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
