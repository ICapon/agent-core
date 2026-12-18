import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AgentConversationBusyError,
  AgentHttpError,
  AgentRateLimitedError,
  AgentStreamError,
  AgentUnavailableError,
} from './errors';
import { SseParser, type SseEvent } from './sse-parser';

export const SHORT_LIVED_TOKEN_ISSUER = Symbol('SHORT_LIVED_TOKEN_ISSUER');
export const AGENT_CHAT_BRIDGE_OPTIONS = Symbol('AGENT_CHAT_BRIDGE_OPTIONS');
export const AGENT_CHAT_FETCH = Symbol('AGENT_CHAT_FETCH');

/** Issues a short-lived access JWT (claims sub + tenant_id) the agent accepts. Wired to TokenService later. */
export interface ShortLivedTokenIssuer {
  issue(userId: string, tenantId: string): Promise<string>;
}

export interface AgentChatBridgeOptions {
  /** AGENT_URL, e.g. http://agent:8200 */
  baseUrl: string;
  /** Abort the whole turn after this many ms (default 120000). */
  timeoutMs?: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AgentChatRequest {
  userId: string;
  tenantId: string;
  message: string;
  conversationId?: string | null;
  restaurantId?: string | null;
  branchId?: string | null;
  signal?: AbortSignal;
  /** Called for every text delta (e.g. to edit a Telegram message progressively). */
  onDelta?: (text: string) => void;
}

export interface AgentProposalRef {
  proposalId: string;
  kind: string | null;
}

export interface AgentChatResult {
  text: string;
  proposals: AgentProposalRef[];
  conversationId: string | null;
}

export const AGENT_CHAT_PATH = '/api/agent/v1/chat';
const DEFAULT_TIMEOUT_MS = 120_000;

@Injectable()
export class AgentChatBridge {
  private readonly fetchImpl: FetchLike;

  constructor(
    @Inject(AGENT_CHAT_BRIDGE_OPTIONS) private readonly options: AgentChatBridgeOptions,
    @Inject(SHORT_LIVED_TOKEN_ISSUER) private readonly tokens: ShortLivedTokenIssuer,
    @Optional() @Inject(AGENT_CHAT_FETCH) fetchImpl?: FetchLike,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async chat(req: AgentChatRequest): Promise<AgentChatResult> {
    const base = (this.options.baseUrl ?? '').replace(/\/+$/, '');
    if (!base) throw new AgentUnavailableError('AGENT_URL is not configured');

    const token = await this.tokens.issue(req.userId, req.tenantId);
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;

    const body: Record<string, string> = { message: req.message };
    if (req.conversationId) body.conversation_id = req.conversationId;
    if (req.restaurantId) body.restaurant_id = req.restaurantId;
    if (req.branchId) body.branch_id = req.branchId;

    let res: Response;
    try {
      res = await this.fetchImpl(`${base}${AGENT_CHAT_PATH}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      throw new AgentUnavailableError(err instanceof Error ? err.message : 'agent request failed');
    }

    if (!res.ok) await this.throwForStatus(res);
    if (!res.body) throw new AgentStreamError('agent returned an empty body');

    return this.consume(res.body, req.onDelta);
  }

  private async throwForStatus(res: Response): Promise<never> {
    const raw = await res.text().catch(() => '');
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after'));
      throw new AgentRateLimitedError(Number.isFinite(ra) && ra > 0 ? ra : null);
    }
    if (res.status === 409 && /conversation_busy/.test(raw)) throw new AgentConversationBusyError();
    throw new AgentHttpError(res.status, raw.slice(0, 500));
  }

  private async consume(stream: ReadableStream<Uint8Array>, onDelta?: (t: string) => void): Promise<AgentChatResult> {
    const parser = new SseParser();
    const decoder = new TextDecoder('utf-8');
    const state = { text: '', proposals: [] as AgentProposalRef[], conversationId: null as string | null, done: false };
    const handle = (ev: SseEvent) => this.handleEvent(ev, state, onDelta);

    const reader = stream.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const ev of parser.push(decoder.decode(value, { stream: true }))) handle(ev);
      }
      for (const ev of parser.push(decoder.decode())) handle(ev);
      for (const ev of parser.flush()) handle(ev);
    } catch (err) {
      if (err instanceof AgentStreamError) throw err;
      throw new AgentStreamError(err instanceof Error ? err.message : 'stream interrupted', state.text);
    } finally {
      reader.releaseLock();
    }

    if (!state.done && state.proposals.length === 0) {
      throw new AgentStreamError('stream ended before done', state.text);
    }
    return { text: state.text, proposals: state.proposals, conversationId: state.conversationId };
  }

  private handleEvent(
    ev: SseEvent,
    state: { text: string; proposals: AgentProposalRef[]; conversationId: string | null; done: boolean },
    onDelta?: (t: string) => void,
  ): void {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(ev.data) as Record<string, unknown>;
    } catch {
      return; // unknown/malformed frames are ignored, as the contract asks
    }
    switch (ev.event) {
      case 'meta':
        if (typeof data.conversation_id === 'string') state.conversationId = data.conversation_id;
        break;
      case 'delta':
        if (typeof data.text === 'string') {
          state.text += data.text;
          onDelta?.(data.text);
        }
        break;
      case 'interrupt':
        if (typeof data.proposal_id === 'string' && !state.proposals.some((p) => p.proposalId === data.proposal_id)) {
          state.proposals.push({ proposalId: data.proposal_id, kind: typeof data.kind === 'string' ? data.kind : null });
        }
        break;
      case 'done':
        state.done = true;
        if (typeof data.conversation_id === 'string') state.conversationId = data.conversation_id;
        break;
      case 'error':
        throw new AgentStreamError(typeof data.detail === 'string' ? data.detail : 'agent error', state.text);
      default:
        break; // tool_call, tool_result, usage, title, ...
    }
  }
}
