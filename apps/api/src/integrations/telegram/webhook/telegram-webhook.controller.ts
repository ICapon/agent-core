import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TelegramWebhookService } from './telegram-webhook.service';

/**
 * PUBLIC route called by Telegram: it does not use AccessTokenGuard; authenticity is given by the
 * `X-Telegram-Bot-Api-Secret-Token` header. Excluded from the public OpenAPI spec (not a client-facing endpoint).
 * Responds 200 immediately; processing is asynchronous.
 */
@ApiTags('integrations')
@Controller('integrations/telegram')
export class TelegramWebhookController {
  constructor(private readonly svc: TelegramWebhookService) {}

  @Post('webhook')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  @ApiOperation({ operationId: 'receiveTelegramWebhook', summary: 'Telegram webhook (internal)' })
  async receive(@Body() body: unknown, @Headers('x-telegram-bot-api-secret-token') secret?: string): Promise<void> {
    await this.svc.receive(body, secret);
  }
}
