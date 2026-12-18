import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Membership, Restaurant, Role, TelegramLink } from '../../database/entities';
import {
  AgentChatBridge,
  AgentChatError,
  AgentConversationBusyError,
  AgentProposalNotFoundError,
  AgentProposalNotPendingError,
  AgentProposalsClient,
  AgentRateLimitedError,
  ConversationLock,
  type AgentChatResult,
  type AgentProposal,
} from './bridge';
import {
  buildProposalKeyboard,
  escapeHtml,
  expandProposalId,
  parseProposalCallback,
  renderProposalCard,
  type InlineKeyboardMarkup,
} from './format';
import type { TelegramBridgeCallbackContext, TelegramBridgeMessageContext, TelegramChatBridge } from './telegram-chat-bridge';
import { TELEGRAM_CLIENT, type TelegramClient, type TelegramInlineKeyboard } from './telegram-client';
import { TelegramSender } from './telegram-sender';
import { parseCommand } from './telegram-update-handler';

const TYPING_INTERVAL_MS = 4000;
const RESTAURANT_CALLBACK_PREFIX = 'rs';
const MAX_RESTAURANT_BUTTONS = 20;
/** Same rule as the web: only members who can publish changes decide proposals. */
const APPROVER_ROLES: readonly Role[] = [Role.owner, Role.admin, Role.approver];
const SHORT_ID_RE = /^[0-9a-f]{32}$/;

const HELP = [
  'Soy tu asistente de restaurantes. Escribeme tus preguntas o peticiones en lenguaje natural.',
  '',
  '/nuevo - empezar una conversacion nueva',
  '/restaurante - elegir el restaurante activo',
  '/ayuda - ver este mensaje',
  '/stop - desvincular tu cuenta',
].join('\n');

const KIND_TITLES: Record<string, string> = {
  holiday_hours: 'Horario especial',
  closure: 'Cierre',
  price_change: 'Cambio de precios',
  pause: 'Pausa de productos',
};

const toKeyboard = (m: InlineKeyboardMarkup): TelegramInlineKeyboard => ({
  inlineKeyboard: m.inline_keyboard.map((row) => row.map((b) => ({ text: b.text, callbackData: b.callback_data }))),
});

/** Real F3/F4 bridge: relays Telegram messages to the agent and proposal decisions to the agent's proposals API. */
@Injectable()
export class AgentTelegramChatBridge implements TelegramChatBridge {
  private readonly log = new Logger(AgentTelegramChatBridge.name);
  private readonly lock = new ConversationLock();

  constructor(
    @Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient,
    private readonly sender: TelegramSender,
    private readonly agent: AgentChatBridge,
    private readonly proposals: AgentProposalsClient,
    @InjectRepository(TelegramLink) private readonly links: Repository<TelegramLink>,
    @InjectRepository(Membership) private readonly memberships: Repository<Membership>,
    @InjectRepository(Restaurant) private readonly restaurants: Repository<Restaurant>,
  ) {}

  // ---- messages -----------------------------------------------------------------------------------------------

  async handleMessage(ctx: TelegramBridgeMessageContext): Promise<void> {
    const cmd = parseCommand(ctx.text);
    if (cmd) {
      switch (cmd.command) {
        case 'nuevo':
          return this.newConversation(ctx);
        case 'restaurante':
          return this.pickRestaurant(ctx);
        case 'ayuda':
        case 'help':
          return void (await this.sender.sendPlain(ctx.chatId, HELP));
        default:
          return void (await this.sender.sendPlain(ctx.chatId, 'No conozco ese comando. Envia /ayuda para ver los disponibles.'));
      }
    }
    await this.chatTurn(ctx);
  }

  private async newConversation(ctx: TelegramBridgeMessageContext): Promise<void> {
    if (this.lock.isHeld(ctx.link.id)) {
      await this.sender.sendPlain(ctx.chatId, 'Sigo procesando tu mensaje anterior. Espera a que termine para empezar una conversacion nueva.');
      return;
    }
    await this.setConversation(ctx.link, null);
    await this.sender.sendPlain(ctx.chatId, 'Listo, empezamos una conversacion nueva.');
  }

  private async pickRestaurant(ctx: TelegramBridgeMessageContext): Promise<void> {
    const { link } = ctx;
    if (!(await this.memberships.exist({ where: { userId: link.userId, organizationId: link.organizationId } }))) {
      await this.sender.sendPlain(ctx.chatId, 'Ya no eres miembro de esa organizacion. Vuelve a vincular tu cuenta desde la web.');
      return;
    }
    const list = await this.restaurants.find({ where: { organizationId: link.organizationId, archivedAt: IsNull() }, order: { createdAt: 'ASC' }, take: MAX_RESTAURANT_BUTTONS });
    if (list.length === 0) {
      await this.sender.sendPlain(ctx.chatId, 'Todavia no tienes restaurantes. Crea uno desde la web.');
      return;
    }
    await this.sender.sendPlain(ctx.chatId, 'Elige el restaurante con el que quieres trabajar:', {
      inlineKeyboard: list.map((r) => [{ text: `${r.id === link.restaurantId ? '✓ ' : ''}${r.name}`.slice(0, 60), callbackData: `${RESTAURANT_CALLBACK_PREFIX}:${r.id.replace(/-/g, '')}` }]),
    });
  }

  private async chatTurn(ctx: TelegramBridgeMessageContext): Promise<void> {
    const { link, chatId } = ctx;
    let out: Awaited<ReturnType<ConversationLock['runExclusive']>> & { value?: AgentChatResult };
    try {
      out = await this.lock.runExclusive(link.id, async () => {
        const typing = this.startTyping(chatId);
        try {
          const result = await this.agent.chat({
            userId: link.userId,
            tenantId: link.organizationId,
            message: ctx.text,
            conversationId: link.conversationId,
            restaurantId: link.restaurantId,
            branchId: link.branchId,
          });
          if (result.conversationId && result.conversationId !== link.conversationId) await this.setConversation(link, result.conversationId);
          return result;
        } finally {
          clearInterval(typing);
        }
      });
    } catch (err) {
      return this.replyError(chatId, err);
    }
    if (!out.ran) return void (await this.sender.sendPlain(chatId, 'Sigo procesando tu mensaje anterior. Te respondo en cuanto termine.'));

    const { text, proposals } = out.value as AgentChatResult;
    if (text.trim()) await this.sender.sendMarkdown(chatId, text);
    else if (proposals.length === 0) await this.sender.sendPlain(chatId, 'No tengo una respuesta para eso. Intenta reformular tu mensaje.');
    for (const p of proposals) await this.sendProposalCard(link, chatId, p.proposalId, p.kind);
  }

  private startTyping(chatId: number): NodeJS.Timeout {
    const tick = () => void this.telegram.sendChatAction(chatId, 'typing').catch(() => undefined);
    tick();
    const t = setInterval(tick, TYPING_INTERVAL_MS);
    t.unref?.();
    return t;
  }

  private async replyError(chatId: number, err: unknown): Promise<void> {
    let msg = 'Algo salio mal al procesar tu mensaje. Intenta de nuevo en un momento.';
    if (err instanceof AgentConversationBusyError) msg = 'Sigo procesando tu mensaje anterior. Te respondo en cuanto termine.';
    else if (err instanceof AgentRateLimitedError) {
      const wait = err.retryAfterSeconds ? ` Intenta de nuevo en ${Math.max(1, Math.ceil(err.retryAfterSeconds / 60))} min.` : ' Intenta de nuevo mas tarde.';
      msg = `Alcanzaste el limite de uso del asistente.${wait}`;
    } else if (err instanceof AgentChatError) {
      msg = 'El asistente no esta disponible en este momento. Intenta de nuevo en unos minutos.';
      this.log.warn(`Agent chat failed (${err.code})`);
    } else this.log.error(`Telegram chat turn failed: ${err instanceof Error ? err.message : 'unknown'}`);
    await this.sender.sendPlain(chatId, msg).catch(() => undefined);
  }

  private async setConversation(link: TelegramLink, conversationId: string | null, restaurantId?: string): Promise<void> {
    const patch: { conversationId: string | null; restaurantId?: string } = { conversationId };
    if (restaurantId !== undefined) patch.restaurantId = restaurantId;
    await this.links.update({ id: link.id, revokedAt: IsNull() }, patch);
    Object.assign(link, patch);
  }

  // ---- proposals (F4) -----------------------------------------------------------------------------------------

  private async canDecide(link: TelegramLink): Promise<boolean> {
    const m = await this.memberships.findOne({ where: { userId: link.userId, organizationId: link.organizationId } });
    return !!m && APPROVER_ROLES.includes(m.role);
  }

  private async sendProposalCard(link: TelegramLink, chatId: number, proposalId: string, kind: string | null): Promise<void> {
    let proposal: AgentProposal | null = null;
    try {
      proposal = await this.proposals.get(link.userId, link.organizationId, proposalId);
    } catch (err) {
      this.log.warn(`Could not load proposal ${proposalId}: ${err instanceof Error ? err.message : 'unknown'}`);
    }
    const k = proposal?.kind ?? kind;
    const card = renderProposalCard({ proposalId, kind: k, title: k ? KIND_TITLES[k] : undefined, summary: proposal?.summary });
    if (!(await this.canDecide(link))) {
      await this.sender.sendHtml(chatId, `${card}\n\n<i>Tu rol no permite aprobar cambios; pide a un aprobador que la revise en la plataforma.</i>`);
      return;
    }
    await this.sender.sendHtml(chatId, card, toKeyboard(buildProposalKeyboard(proposalId)));
  }

  // ---- callbacks ----------------------------------------------------------------------------------------------

  async handleCallbackQuery(ctx: TelegramBridgeCallbackContext): Promise<void> {
    // Defense in depth: the keyboard must be pressed in the linked private chat by the linked user (handler looked the link up by presser).
    if (ctx.chatId !== ctx.link.telegramChatId) {
      await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Accion no permitida.', showAlert: true });
      return;
    }
    const proposal = parseProposalCallback(ctx.data);
    if (proposal) return this.onProposalCallback(ctx, proposal.action, expandProposalId(proposal.shortId));
    const rs = /^rs:([0-9a-f]{32})$/.exec(ctx.data);
    if (rs && SHORT_ID_RE.test(rs[1])) return this.onRestaurantCallback(ctx, expandProposalId(rs[1]));
    await this.telegram.answerCallbackQuery(ctx.callbackQueryId);
  }

  private async clearKeyboard(ctx: TelegramBridgeCallbackContext): Promise<void> {
    if (ctx.messageId !== null) await this.telegram.editMessageReplyMarkup(ctx.chatId, ctx.messageId).catch(() => undefined);
  }

  private async onRestaurantCallback(ctx: TelegramBridgeCallbackContext, restaurantId: string): Promise<void> {
    const { link } = ctx;
    const r = await this.restaurants.findOne({ where: { id: restaurantId, organizationId: link.organizationId, archivedAt: IsNull() } });
    const member = r && (await this.memberships.exist({ where: { userId: link.userId, organizationId: link.organizationId } }));
    if (!r || !member) {
      await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Ese restaurante ya no esta disponible.', showAlert: true });
      return;
    }
    if (this.lock.isHeld(link.id)) {
      await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Sigo procesando tu mensaje anterior.', showAlert: true });
      return;
    }
    await this.setConversation(link, null, r.id);
    await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Restaurante seleccionado' });
    await this.clearKeyboard(ctx);
    await this.sender.sendHtml(ctx.chatId, `Restaurante activo: <b>${escapeHtml(r.name)}</b>. Empezamos una conversacion nueva.`);
  }

  private async onProposalCallback(ctx: TelegramBridgeCallbackContext, action: 'approve' | 'reject', proposalId: string): Promise<void> {
    const { link, chatId } = ctx;
    if (!(await this.canDecide(link))) {
      await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Tu rol no permite aprobar o rechazar cambios.', showAlert: true });
      return;
    }
    // Answer right away (the agent resumes the conversation, which can take a while) and confirm in a message after.
    await this.telegram.answerCallbackQuery(ctx.callbackQueryId, { text: 'Procesando...' });
    try {
      const decided = await this.proposals.decide(link.userId, link.organizationId, proposalId, action);
      await this.clearKeyboard(ctx);
      await this.sender.sendPlain(chatId, this.decisionMessage(action, decided));
    } catch (err) {
      if (err instanceof AgentProposalNotPendingError) {
        await this.clearKeyboard(ctx);
        await this.sender.sendPlain(chatId, 'Esta propuesta ya no esta pendiente (ya se decidio o expiro).');
      } else if (err instanceof AgentProposalNotFoundError) {
        await this.clearKeyboard(ctx);
        await this.sender.sendPlain(chatId, 'No encontre esa propuesta. Puede que ya no exista.');
      } else {
        this.log.warn(`Proposal ${action} failed: ${err instanceof Error ? err.message : 'unknown'}`);
        // Keyboard stays so the user can retry.
        await this.sender.sendPlain(chatId, 'No pude registrar tu decision en este momento. Intenta de nuevo con los botones.').catch(() => undefined);
      }
    }
  }

  private decisionMessage(action: 'approve' | 'reject', p: AgentProposal): string {
    if (action === 'reject') return '❌ Propuesta rechazada. No se hizo ningun cambio.';
    if (p.status === 'applied') return '✅ Propuesta aprobada y aplicada en la plataforma.';
    if (p.status === 'error') return '⚠️ Propuesta aprobada, pero la plataforma no confirmo el cambio. Revisa el detalle en la web.';
    return '✅ Propuesta aprobada.';
  }
}
