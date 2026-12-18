import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AGENT_CHAT_BRIDGE_OPTIONS,
  AGENT_CHAT_FETCH,
  SHORT_LIVED_TOKEN_ISSUER,
  type AgentChatBridgeOptions,
  type FetchLike,
  type ShortLivedTokenIssuer,
} from './agent-chat-bridge';
import { AgentHttpError, AgentUnavailableError } from './errors';

/** Subset of the agent's `ProposalOut` that the Telegram channel needs. */
export interface AgentProposal {
  id: string;
  kind: string;
  status: string;
  restaurant_id: string;
  summary: string;
  after?: Record<string, unknown>;
  apply_result?: Record<string, unknown> | null;
}

export type ProposalDecision = 'approve' | 'reject';

/** Thrown for 404 (unknown / other tenant) and 409 (no longer pending) so callers can answer gracefully. */
export class AgentProposalNotFoundError extends Error {}
export class AgentProposalNotPendingError extends Error {}

/**
 * HTTP client for the agent's proposals API (`/api/agent/v1/proposals`). Proposals are owned by the agent, so the
 * Telegram channel decides them exactly like the web does: with a short-lived JWT of the linked user + tenant.
 */
@Injectable()
export class AgentProposalsClient {
  private readonly fetchImpl: FetchLike;

  constructor(
    @Inject(AGENT_CHAT_BRIDGE_OPTIONS) private readonly options: AgentChatBridgeOptions,
    @Inject(SHORT_LIVED_TOKEN_ISSUER) private readonly tokens: ShortLivedTokenIssuer,
    @Optional() @Inject(AGENT_CHAT_FETCH) fetchImpl?: FetchLike,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  get(userId: string, tenantId: string, proposalId: string): Promise<AgentProposal> {
    return this.call('GET', userId, tenantId, `/proposals/${encodeURIComponent(proposalId)}`);
  }

  decide(userId: string, tenantId: string, proposalId: string, decision: ProposalDecision): Promise<AgentProposal> {
    return this.call('POST', userId, tenantId, `/proposals/${encodeURIComponent(proposalId)}/${decision}`, { note: 'Via Telegram' });
  }

  private async call(method: 'GET' | 'POST', userId: string, tenantId: string, path: string, body?: object): Promise<AgentProposal> {
    const base = (this.options.baseUrl ?? '').replace(/\/+$/, '');
    if (!base) throw new AgentUnavailableError('AGENT_URL is not configured');
    const token = await this.tokens.issue(userId, tenantId);
    let res: Response;
    try {
      res = await this.fetchImpl(`${base}/api/agent/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 30_000),
      });
    } catch (err) {
      throw new AgentUnavailableError(err instanceof Error ? err.message : 'agent request failed');
    }
    if (res.status === 404) throw new AgentProposalNotFoundError('proposal not found');
    if (res.status === 409) throw new AgentProposalNotPendingError('proposal is no longer pending');
    if (!res.ok) throw new AgentHttpError(res.status, (await res.text().catch(() => '')).slice(0, 500));
    return (await res.json()) as AgentProposal;
  }
}
