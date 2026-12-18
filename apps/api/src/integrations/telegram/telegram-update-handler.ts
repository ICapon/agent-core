import { Inject, Injectable, Logger } from '@nestjs/common';
import { TELEGRAM_CHAT_BRIDGE, type TelegramChatBridge } from './telegram-chat-bridge';
import { TELEGRAM_CLIENT, type TelegramClient } from './telegram-client';
import { TelegramLinkService, type ConsumeLinkResult } from './link/telegram-link.service';
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from './telegram.types';

const UNLINKED =
  'Hola. Para usar el asistente por Telegram primero vincula tu cuenta: en la web abre Ajustes > Conectar Telegram y sigue el enlace que se genera.';

const LINK_FAILURES: Record<Exclude<ConsumeLinkResult['status'], 'linked'>, string> = {
  invalid: 'El enlace de vinculacion no es valido. Genera uno nuevo en la web (Ajustes > Conectar Telegram).',
  expired: 'El enlace de vinculacion expiro. Genera uno nuevo en la web (Ajustes > Conectar Telegram).',
  used: 'Este enlace de vinculacion ya se uso. Genera uno nuevo en la web (Ajustes > Conectar Telegram).',
  telegram_already_linked: 'Esta cuenta de Telegram ya esta vinculada a otro usuario. Envia /stop para desvincularla y vuelve a intentarlo.',
};

/** Parses `/cmd@bot args`. Returns null if the text is not a command. */
export function parseCommand(text: string): { command: string; args: string } | null {
  const m = /^\/([A-Za-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { command: m[1].toLowerCase(), args: (m[2] ?? '').trim() } : null;
}

/**
 * Dispatches a Telegram update (already deduplicated and authenticated by the webhook). Only private chats are handled.
 * Linking (`/start <token>`) and `/stop` live here; everything else for linked users goes to the `TelegramChatBridge`.
 */
@Injectable()
export class TelegramUpdateHandler {
  private readonly log = new Logger(TelegramUpdateHandler.name);

  constructor(
    @Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient,
    @Inject(TELEGRAM_CHAT_BRIDGE) private readonly bridge: TelegramChatBridge,
    private readonly links: TelegramLinkService,
  ) {}

  async handle(update: TelegramUpdate): Promise<void> {
    try {
      if (update.message) await this.onMessage(update.update_id, update.message);
      else if (update.callback_query) await this.onCallback(update.update_id, update.callback_query);
    } catch (err) {
      this.log.error(`Error handling Telegram update ${update.update_id}: ${err instanceof Error ? err.message : 'unknown'}`);
    }
  }

  private async onMessage(updateId: number, msg: TelegramMessage): Promise<void> {
    if (msg.chat.type !== 'private' || !msg.from || msg.from.is_bot || typeof msg.text !== 'string') return;
    const chatId = msg.chat.id;
    const tgUserId = msg.from.id;
    const cmd = parseCommand(msg.text);

    if (cmd?.command === 'start' && cmd.args) {
      const result = await this.links.consume({ token: cmd.args, telegramUserId: tgUserId, telegramChatId: chatId, telegramUsername: msg.from.username });
      await this.telegram.sendMessage({
        chatId,
        text: result.status === 'linked'
          ? 'Cuenta vinculada. Ya puedes escribirme tus preguntas. Envia /stop para desvincular. Nota: Telegram no cifra de extremo a extremo los chats con bots; evita enviar credenciales o documentos fiscales completos.'
          : LINK_FAILURES[result.status],
      });
      return;
    }

    const link = await this.links.findActiveByTelegramUser(tgUserId);
    if (!link) {
      await this.telegram.sendMessage({ chatId, text: UNLINKED });
      return;
    }
    if (cmd?.command === 'stop') {
      await this.links.revokeByTelegramUser(tgUserId);
      await this.telegram.sendMessage({ chatId, text: 'Cuenta desvinculada. Para volver a usar el asistente genera un nuevo enlace en la web.' });
      return;
    }
    if (cmd?.command === 'start') {
      await this.telegram.sendMessage({ chatId, text: 'Tu cuenta ya esta vinculada. Escribe tu pregunta o envia /stop para desvincular.' });
      return;
    }
    await this.bridge.handleMessage({ link, updateId, chatId, messageId: msg.message_id, text: msg.text });
  }

  private async onCallback(updateId: number, cq: TelegramCallbackQuery): Promise<void> {
    const chat = cq.message?.chat;
    if (chat && chat.type !== 'private') {
      await this.telegram.answerCallbackQuery(cq.id);
      return;
    }
    // The pressing user must be the linked one: look the link up by the presser's id, never by message content.
    const link = await this.links.findActiveByTelegramUser(cq.from.id);
    if (!link || !chat) {
      await this.telegram.answerCallbackQuery(cq.id, { text: 'Vincula tu cuenta primero.', showAlert: true });
      return;
    }
    if (!this.bridge.handleCallbackQuery || typeof cq.data !== 'string') {
      await this.telegram.answerCallbackQuery(cq.id);
      return;
    }
    await this.bridge.handleCallbackQuery({ link, updateId, chatId: chat.id, messageId: cq.message?.message_id ?? null, callbackQueryId: cq.id, data: cq.data });
  }
}
