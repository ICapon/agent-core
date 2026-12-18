import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { TELEGRAM_CLIENT, type TelegramClient } from './telegram-client';

export const TELEGRAM_WEBHOOK_PATH = '/api/v1/integrations/telegram/webhook';

/** Registers the webhook with Telegram on startup when the feature is enabled and a public URL is set. Never fatal. */
@Injectable()
export class TelegramBootstrapService implements OnApplicationBootstrap {
  private readonly log = new Logger(TelegramBootstrapService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const tg = this.config.telegram;
    if (!tg.enabled) return;
    if (!tg.publicUrl || !tg.webhookSecret) {
      this.log.warn('Telegram enabled but AGENT_CORE_TELEGRAM_PUBLIC_URL or AGENT_CORE_TELEGRAM_WEBHOOK_SECRET is missing: webhook not registered');
      return;
    }
    try {
      await this.telegram.setWebhook({
        url: `${tg.publicUrl}${TELEGRAM_WEBHOOK_PATH}`,
        secretToken: tg.webhookSecret,
        allowedUpdates: ['message', 'callback_query'],
      });
      this.log.log(`Telegram webhook registered at ${tg.publicUrl}${TELEGRAM_WEBHOOK_PATH}`);
    } catch (err) {
      this.log.error(`Could not register the Telegram webhook (non-fatal): ${err instanceof Error ? err.message : 'error'}`);
    }
  }
}
