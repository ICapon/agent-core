import { AgentChatBridge, type FetchLike } from './agent-chat-bridge';
import {
  AgentConversationBusyError,
  AgentHttpError,
  AgentRateLimitedError,
  AgentStreamError,
  AgentUnavailableError,
} from './errors';

const enc = new TextEncoder();
const P1 = '5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f';
const CONV = '3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10';

function sse(event: string, data: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function streamOf(chunks: string[]): Response {
  const bytes = chunks.map((c) => enc.encode(c));
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      bytes.forEach((b) => ctrl.enqueue(b));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function make(fetchImpl: FetchLike, baseUrl = 'http://agent:8200/') {
  const issue = jest.fn().mockResolvedValue('jwt-123');
  const bridge = new AgentChatBridge({ baseUrl }, { issue }, fetchImpl);
  return { bridge, issue };
}

const req = { userId: 'u1', tenantId: 't1', message: 'hola' };

describe('AgentChatBridge', () => {
  it('posts with a short-lived bearer token and returns text, proposals and conversation id', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      streamOf([
        sse('meta', { conversation_id: CONV, user_message_id: 'm', user_seq: 1 }),
        sse('delta', { text: 'Hola ' }),
        sse('tool_call', { type: 'tool_call', id: 'x' }),
        sse('delta', { text: 'mundo' }),
        sse('interrupt', { proposal_id: P1, kind: 'price_change' }),
        sse('usage', { model: 'm' }),
        sse('done', { message_id: 'a', seq: 2, conversation_id: CONV }),
      ]),
    );
    const { bridge, issue } = make(fetchMock);
    const deltas: string[] = [];
    const out = await bridge.chat({
      ...req,
      conversationId: CONV,
      restaurantId: 'r1',
      branchId: 'b1',
      onDelta: (t) => deltas.push(t),
    });

    expect(out).toEqual({
      text: 'Hola mundo',
      proposals: [{ proposalId: P1, kind: 'price_change' }],
      conversationId: CONV,
    });
    expect(deltas).toEqual(['Hola ', 'mundo']);
    expect(issue).toHaveBeenCalledWith('u1', 't1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://agent:8200/api/agent/v1/chat');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer jwt-123');
    expect(JSON.parse(init.body)).toEqual({
      message: 'hola',
      conversation_id: CONV,
      restaurant_id: 'r1',
      branch_id: 'b1',
    });
  });

  it('omits optional body fields', async () => {
    const fetchMock = jest.fn().mockResolvedValue(streamOf([sse('done', { conversation_id: CONV })]));
    await make(fetchMock).bridge.chat(req);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ message: 'hola' });
  });

  it('survives frames split across arbitrary chunk boundaries (incl. multibyte)', async () => {
    const full = sse('delta', { text: 'ñandú 😀' }) + sse('done', { conversation_id: CONV });
    const bytes = enc.encode(full);
    const body = new ReadableStream<Uint8Array>({
      start(ctrl) {
        for (let i = 0; i < bytes.length; i += 3) ctrl.enqueue(bytes.slice(i, i + 3));
        ctrl.close();
      },
    });
    const { bridge } = make(jest.fn().mockResolvedValue(new Response(body, { status: 200 })));
    expect((await bridge.chat(req)).text).toBe('ñandú 😀');
  });

  it('dedupes repeated proposals and tolerates a stream that ends after interrupt without done', async () => {
    const f = jest.fn().mockResolvedValue(
      streamOf([sse('interrupt', { proposal_id: P1, kind: null }), sse('interrupt', { proposal_id: P1, kind: null })]),
    );
    const out = await make(f).bridge.chat(req);
    expect(out.proposals).toEqual([{ proposalId: P1, kind: null }]);
  });

  it('ignores unknown and malformed events', async () => {
    const f = jest
      .fn()
      .mockResolvedValue(streamOf(['event: weird\ndata: not json\n\n', sse('future', { a: 1 }), sse('done', {})]));
    expect(await make(f).bridge.chat(req)).toEqual({ text: '', proposals: [], conversationId: null });
  });

  it('maps 409 conversation_busy', async () => {
    const f = jest
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ code: 'conversation_busy', detail: 'x' }), { status: 409 }));
    await expect(make(f).bridge.chat(req)).rejects.toBeInstanceOf(AgentConversationBusyError);
  });

  it('maps other 409 to AgentHttpError', async () => {
    const f = jest.fn().mockResolvedValue(new Response('{"code":"restaurant_mismatch"}', { status: 409 }));
    await expect(make(f).bridge.chat(req)).rejects.toMatchObject({ status: 409 });
  });

  it('maps 429 with Retry-After', async () => {
    const f = jest.fn().mockResolvedValue(new Response('{}', { status: 429, headers: { 'Retry-After': '42' } }));
    await expect(make(f).bridge.chat(req)).rejects.toMatchObject({ retryAfterSeconds: 42 });
    const g = jest.fn().mockResolvedValue(new Response('{}', { status: 429 }));
    const err = await make(g).bridge.chat(req).catch((e) => e);
    expect(err).toBeInstanceOf(AgentRateLimitedError);
    expect(err.retryAfterSeconds).toBeNull();
  });

  it('maps 401/5xx to AgentHttpError', async () => {
    const f = jest.fn().mockResolvedValue(new Response('boom', { status: 500 }));
    const err = await make(f).bridge.chat(req).catch((e) => e);
    expect(err).toBeInstanceOf(AgentHttpError);
    expect(err.status).toBe(500);
    expect(err.body).toBe('boom');
  });

  it('maps stream error events, keeping partial text', async () => {
    const f = jest
      .fn()
      .mockResolvedValue(streamOf([sse('delta', { text: 'par' }), sse('error', { detail: 'fallo', message_id: 'm' })]));
    const err = await make(f).bridge.chat(req).catch((e) => e);
    expect(err).toBeInstanceOf(AgentStreamError);
    expect(err.message).toBe('fallo');
    expect(err.partialText).toBe('par');
  });

  it('errors when the stream ends without done or interrupt', async () => {
    const f = jest.fn().mockResolvedValue(streamOf([sse('delta', { text: 'x' })]));
    await expect(make(f).bridge.chat(req)).rejects.toBeInstanceOf(AgentStreamError);
  });

  it('maps network failures and missing config to AgentUnavailableError', async () => {
    await expect(make(jest.fn().mockRejectedValue(new Error('ECONNREFUSED'))).bridge.chat(req)).rejects.toBeInstanceOf(
      AgentUnavailableError,
    );
    const f = jest.fn();
    await expect(make(f, '').bridge.chat(req)).rejects.toBeInstanceOf(AgentUnavailableError);
    expect(f).not.toHaveBeenCalled();
  });

  it('does not call the agent if token issuing fails', async () => {
    const f = jest.fn();
    const bridge = new AgentChatBridge({ baseUrl: 'http://a' }, { issue: jest.fn().mockRejectedValue(new Error('no')) }, f);
    await expect(bridge.chat(req)).rejects.toThrow('no');
    expect(f).not.toHaveBeenCalled();
  });
});
