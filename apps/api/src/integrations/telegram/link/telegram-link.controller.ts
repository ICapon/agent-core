import { Body, Controller, Delete, Get, HttpCode, Inject, Logger, Post, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../../../auth/access-token.guard';
import { Auth } from '../../../auth/current-user.decorator';
import { ApiError, ApiValidationError } from '../../../common/swagger';
import { TELEGRAM_CLIENT, type TelegramClient } from '../telegram-client';
import { CreateTelegramLinkTokenDto, TelegramLinkDto, TelegramLinkTokenDto } from './telegram-link.dto';
import { TelegramLinkService } from './telegram-link.service';

@ApiTags('integrations')
@UseGuards(AccessTokenGuard)
@Controller('integrations/telegram')
export class TelegramLinkController {
  private readonly log = new Logger(TelegramLinkController.name);

  constructor(
    private readonly svc: TelegramLinkService,
    @Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient,
  ) {}

  @Post('link-tokens')
  @ApiOperation({
    operationId: 'createTelegramLinkToken',
    summary: 'Generar enlace para vincular Telegram',
    description:
      'Crea un token aleatorio de un solo uso (se guarda solo su hash) y devuelve el enlace profundo `https://t.me/<bot>?start=<token>`. ' +
      'Expira a los 10 minutos (configurable) y generar uno nuevo invalida los anteriores sin usar del usuario. Al abrir el enlace, ' +
      'Telegram envia `/start <token>` al bot y la cuenta queda vinculada al usuario y a su organizacion actual.',
  })
  @ApiBody({ type: CreateTelegramLinkTokenDto, required: false, examples: { default: { value: {} }, conRestaurante: { value: { restaurant_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' } } } })
  @ApiResponse({
    status: 201,
    type: TelegramLinkTokenDto,
    description: 'Token creado.',
  })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'El usuario no es miembro de la organizacion de la sesion.', 'No eres miembro de esta organizacion')
  @ApiError(404, '`restaurant_id` no existe, esta archivado o no pertenece a la organizacion.', 'Restaurante no encontrado')
  @ApiError(503, 'Telegram no esta configurado (falta AGENT_CORE_TELEGRAM_BOT_TOKEN o AGENT_CORE_TELEGRAM_BOT_USERNAME).', 'La integracion con Telegram no esta configurada')
  @ApiValidationError('`restaurant_id` no es un UUID.')
  async createTelegramLinkToken(@Auth() ctx: AuthContext, @Body() dto: CreateTelegramLinkTokenDto): Promise<TelegramLinkTokenDto> {
    const r = await this.svc.createToken(ctx.user.id, ctx.tenantId, dto?.restaurant_id);
    return { deep_link: r.deepLink, expires_at: r.expiresAt.toISOString() };
  }

  @Get('link')
  @ApiOperation({
    operationId: 'getTelegramLink',
    summary: 'Estado del vinculo con Telegram',
    description: 'Devuelve si el usuario actual tiene una cuenta de Telegram vinculada y, de ser asi, su restaurante activo. Siempre responde 200: sin vinculo `linked` es `false` y el resto `null`.',
  })
  @ApiResponse({ status: 200, type: TelegramLinkDto, description: 'Estado del vinculo.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  async getTelegramLink(@Auth() ctx: AuthContext): Promise<TelegramLinkDto> {
    const l = await this.svc.findActiveByUser(ctx.user.id);
    return {
      linked: !!l,
      telegram_username: l?.telegramUsername ?? null,
      restaurant_id: l?.restaurantId ?? null,
      branch_id: l?.branchId ?? null,
      linked_at: l?.createdAt.toISOString() ?? null,
    };
  }

  @Delete('link')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'deleteTelegramLink',
    summary: 'Desvincular Telegram',
    description: 'Revoca el vinculo activo del usuario (idempotente: sin vinculo tambien responde 204). El bot avisa en el chat y deja de responder consultas hasta una nueva vinculacion.',
  })
  @ApiResponse({ status: 204, description: 'Vinculo revocado (o inexistente).' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  async deleteTelegramLink(@Auth() ctx: AuthContext): Promise<void> {
    const revoked = await this.svc.revokeByUser(ctx.user.id);
    if (revoked) {
      try {
        await this.telegram.sendMessage({ chatId: revoked.telegramChatId, text: 'Tu cuenta fue desvinculada desde la web.' });
      } catch (err) {
        this.log.warn(`No se pudo avisar la desvinculacion por Telegram: ${err instanceof Error ? err.message : 'error'}`);
      }
    }
  }
}
