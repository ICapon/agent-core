import { AgentProposalNotFoundError, AgentProposalNotPendingError, AgentProposalsClient } from './agent-proposals-client';
import { AgentHttpError, AgentUnavailableError } from './errors';

const tokens = { issue: async () => 'jwt' };
const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('AgentProposalsClient', () => {
  it('GETs and POSTs with the short-lived bearer token against /api/agent/v1/proposals', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const c = new AgentProposalsClient({ baseUrl: 'http://agent:8200/' }, tokens, async (url, init) => {
      calls.push({ url, init: init as RequestInit });
      return json(200, { id: 'p', status: 'approved' });
    });
    await c.get('u', 't', 'p');
    await c.decide('u', 't', 'p', 'approve');
    expect(calls[0].url).toBe('http://agent:8200/api/agent/v1/proposals/p');
    expect(calls[1].url).toBe('http://agent:8200/api/agent/v1/proposals/p/approve');
    expect(calls[1].init.method).toBe('POST');
    expect((calls[1].init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
  });

  it('maps 404, 409, other statuses and network errors to typed errors', async () => {
    const make = (f: () => Promise<Response>) => new AgentProposalsClient({ baseUrl: 'http://a' }, tokens, f);
    await expect(make(async () => json(404)).get('u', 't', 'p')).rejects.toBeInstanceOf(AgentProposalNotFoundError);
    await expect(make(async () => json(409)).decide('u', 't', 'p', 'reject')).rejects.toBeInstanceOf(AgentProposalNotPendingError);
    await expect(make(async () => json(500)).get('u', 't', 'p')).rejects.toBeInstanceOf(AgentHttpError);
    await expect(make(async () => { throw new Error('boom'); }).get('u', 't', 'p')).rejects.toBeInstanceOf(AgentUnavailableError);
    await expect(new AgentProposalsClient({ baseUrl: '' }, tokens).get('u', 't', 'p')).rejects.toBeInstanceOf(AgentUnavailableError);
  });
});
