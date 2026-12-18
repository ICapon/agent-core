import type { TelegramLink } from '../../database/entities';

/**
 * Extension point for F3 (chat with the agent). `TelegramUpdateHandler` calls the bridge only for LINKED users
 * in private chats, for every message that is not `/start`/`/stop` (including other slash commands such as `/nuevo`)
 * and for every callback query. The bridge is responsible for replying to the chat through `TelegramClient`.
 * The real implementation is `AgentTelegramChatBridge` (telegram-agent-chat-bridge.ts); tests may override the token.
 */
export const TELEGRAM_CHAT_BRIDGE = Symbol('TELEGRAM_CHAT_BRIDGE');

export interface TelegramBridgeMessageContext {
  /** Active link (already loaded; never trust chat text for tenant/permissions, use these ids). */
  link: TelegramLink;
  updateId: number;
  chatId: number;
  messageId: number;
  /** Raw message text (may start with `/`). */
  text: string;
}

export interface TelegramBridgeCallbackContext {
  link: TelegramLink;
  updateId: number;
  chatId: number;
  /** Message the inline keyboard is attached to. */
  messageId: number | null;
  callbackQueryId: string;
  data: string;
}

export interface TelegramChatBridge {
  handleMessage(ctx: TelegramBridgeMessageContext): Promise<void>;
  /** Optional; when absent the handler just answers the callback query. */
  handleCallbackQuery?(ctx: TelegramBridgeCallbackContext): Promise<void>;
}
