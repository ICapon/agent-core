export type AgentChatErrorCode = 'conversation_busy' | 'rate_limited' | 'stream_error' | 'http_error' | 'unavailable';

export class AgentChatError extends Error {
  constructor(
    readonly code: AgentChatErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** 409 conversation_busy: a turn is already running in that conversation. Retry when it finishes. */
export class AgentConversationBusyError extends AgentChatError {
  constructor(message = 'conversation busy') {
    super('conversation_busy', message);
  }
}

/** 429: per-user/per-tenant usage limit. */
export class AgentRateLimitedError extends AgentChatError {
  constructor(
    readonly retryAfterSeconds: number | null,
    message = 'rate limited',
  ) {
    super('rate_limited', message);
  }
}

/** SSE `error` event, or the stream ended without `done`. `partialText` holds what was received so far. */
export class AgentStreamError extends AgentChatError {
  constructor(
    message: string,
    readonly partialText = '',
  ) {
    super('stream_error', message);
  }
}

/** Any other non-2xx response (401/403/404/422/5xx...). */
export class AgentHttpError extends AgentChatError {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super('http_error', `agent responded ${status}`);
  }
}

/** Network failure / timeout / agent not configured. */
export class AgentUnavailableError extends AgentChatError {
  constructor(message: string) {
    super('unavailable', message);
  }
}
