import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/auth.module';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { Membership, Restaurant, TelegramLink, TelegramLinkToken, TelegramProcessedUpdate } from '../../database/entities';
import { HttpTelegramClient } from './http-telegram-client';
import { TelegramLinkController } from './link/telegram-link.controller';
import { TelegramLinkService } from './link/telegram-link.service';
import { TokenService } from '../../auth/token.service';
import { AGENT_CHAT_BRIDGE_OPTIONS, AgentChatBridge, AgentProposalsClient, SHORT_LIVED_TOKEN_ISSUER } from './bridge';
import { AgentTelegramChatBridge } from './telegram-agent-chat-bridge';
import { TELEGRAM_CHAT_BRIDGE } from './telegram-chat-bridge';
import { TelegramSender } from './telegram-sender';
import { TELEGRAM_CLIENT } from './telegram-client';
import { TelegramBootstrapService } from './telegram-bootstrap.service';
import { TelegramUpdateHandler } from './telegram-update-handler';
import { TelegramWebhookController } from './webhook/telegram-webhook.controller';
import { TelegramWebhookService } from './webhook/telegram-webhook.service';

/**
 * Telegram channel (KAN-357, F1-F4): webhook, account linking, update dispatch, chat with the agent and proposal approvals.
 * `TELEGRAM_CLIENT` is HTTP in production (tests override it with `FakeTelegramClient`).
 * `TELEGRAM_CHAT_BRIDGE` is `AgentTelegramChatBridge` (agent chat over SSE + proposals API, short-lived JWT per call).
 */
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([TelegramLinkToken, TelegramLink, TelegramProcessedUpdate, Membership, Restaurant])],
  controllers: [TelegramWebhookController, TelegramLinkController],
  providers: [
    { provide: TELEGRAM_CLIENT, inject: [APP_CONFIG], useFactory: (c: AppConfig) => new HttpTelegramClient({ botToken: c.telegram.botToken }) },
    {
      provide: AGENT_CHAT_BRIDGE_OPTIONS,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => ({ baseUrl: c.agent.url, timeoutMs: c.telegram.agentTimeoutMs }),
    },
    {
      provide: SHORT_LIVED_TOKEN_ISSUER,
      inject: [TokenService, APP_CONFIG],
      useFactory: (tokens: TokenService, c: AppConfig) => ({
        issue: async (userId: string, tenantId: string) => (await tokens.issueShortLivedAccess(userId, tenantId, c.telegram.agentTokenTtlSeconds)).token,
      }),
    },
    AgentChatBridge,
    AgentProposalsClient,
    TelegramSender,
    { provide: TELEGRAM_CHAT_BRIDGE, useClass: AgentTelegramChatBridge },
    TelegramLinkService,
    TelegramUpdateHandler,
    TelegramWebhookService,
    TelegramBootstrapService,
  ],
  exports: [TELEGRAM_CLIENT, TELEGRAM_CHAT_BRIDGE, TelegramLinkService, TelegramUpdateHandler],
})
export class TelegramModule {}
