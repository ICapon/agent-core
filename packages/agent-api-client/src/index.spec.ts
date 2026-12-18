import { describe, expect, it } from 'vitest';
import { ChatApi, Configuration, ConversationsApi, HealthApi } from './index.js';

describe('agent-api-client (typescript-axios)', () => {
  it('exports typed *Api classes configured with basePath and withCredentials', () => {
    const config = new Configuration({ basePath: 'http://gateway.test', baseOptions: { withCredentials: true } });
    const conversations = new ConversationsApi(config);
    expect(conversations).toBeInstanceOf(ConversationsApi);
    expect(typeof conversations.listConversations).toBe('function');
    expect(config.baseOptions?.withCredentials).toBe(true);
  });

  it('uses the renamed operationIds', () => {
    expect(typeof HealthApi.prototype.getAgentHealth).toBe('function');
    expect(typeof ChatApi.prototype.sendChatMessage).toBe('function');
  });
});
