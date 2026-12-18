import { TELEGRAM_MAX_CALLBACK_DATA_BYTES } from './constants';
import { escapeHtml } from './markdown-to-telegram-html';

export const PROPOSAL_CALLBACK_PREFIX = 'p';

export type ProposalCallbackAction = 'approve' | 'reject';

export interface ProposalCardInput {
  proposalId: string;
  /** e.g. holiday_hours, price_change, close, pause */
  kind?: string | null;
  title?: string | null;
  summary?: string | null;
  /** Human readable key/value lines (restaurant, branch, new hours, ...). */
  details?: Array<{ label: string; value: string }>;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}
export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface ProposalCallback {
  action: ProposalCallbackAction;
  /** 32 hex chars: the proposal UUID without dashes. Use {@link expandProposalId} to restore it. */
  shortId: string;
}

const ACTION_CODE: Record<ProposalCallbackAction, string> = { approve: 'a', reject: 'r' };
const SHORT_ID_RE = /^[0-9a-f]{32}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function shortenProposalId(proposalId: string): string {
  if (!UUID_RE.test(proposalId)) throw new Error(`invalid proposal id: ${proposalId}`);
  return proposalId.replace(/-/g, '').toLowerCase();
}

export function expandProposalId(shortId: string): string {
  if (!SHORT_ID_RE.test(shortId)) throw new Error(`invalid short proposal id: ${shortId}`);
  return `${shortId.slice(0, 8)}-${shortId.slice(8, 12)}-${shortId.slice(12, 16)}-${shortId.slice(16, 20)}-${shortId.slice(20)}`;
}

export function buildProposalCallbackData(action: ProposalCallbackAction, proposalId: string): string {
  const data = `${PROPOSAL_CALLBACK_PREFIX}:${ACTION_CODE[action]}:${shortenProposalId(proposalId)}`;
  if (Buffer.byteLength(data, 'utf8') > TELEGRAM_MAX_CALLBACK_DATA_BYTES) throw new Error('callback_data too long');
  return data;
}

export function buildProposalKeyboard(
  proposalId: string,
  labels: { approve?: string; reject?: string } = {},
): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: labels.approve ?? '✅ Aprobar', callback_data: buildProposalCallbackData('approve', proposalId) },
        { text: labels.reject ?? '❌ Rechazar', callback_data: buildProposalCallbackData('reject', proposalId) },
      ],
    ],
  };
}

/** Returns null for anything that is not a well-formed proposal callback (never throws on user-controlled data). */
export function parseProposalCallback(data: string | undefined | null): ProposalCallback | null {
  if (!data || Buffer.byteLength(data, 'utf8') > TELEGRAM_MAX_CALLBACK_DATA_BYTES) return null;
  const parts = data.split(':');
  if (parts.length !== 3 || parts[0] !== PROPOSAL_CALLBACK_PREFIX) return null;
  const action = parts[1] === 'a' ? 'approve' : parts[1] === 'r' ? 'reject' : null;
  if (!action || !SHORT_ID_RE.test(parts[2])) return null;
  return { action, shortId: parts[2] };
}

/** Telegram-HTML card for a pending proposal. All dynamic text is escaped. */
export function renderProposalCard(p: ProposalCardInput): string {
  const lines: string[] = [`<b>${escapeHtml(p.title?.trim() || 'Propuesta pendiente')}</b>`];
  if (p.kind) lines.push(`<i>${escapeHtml(p.kind)}</i>`);
  if (p.summary?.trim()) lines.push('', escapeHtml(p.summary.trim()));
  if (p.details?.length) {
    lines.push('');
    for (const d of p.details) lines.push(`• <b>${escapeHtml(d.label)}:</b> ${escapeHtml(d.value)}`);
  }
  lines.push('', 'Nada se publica hasta que la apruebes.');
  return lines.join('\n');
}
