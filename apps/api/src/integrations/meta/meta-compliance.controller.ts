import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiError, ApiValidationError } from '../../common/swagger';
import { MetaDataDeletionResponseDto, MetaDataDeletionStatusDto, MetaSignedRequestDto } from './meta-compliance.dto';
import { MetaComplianceService } from './meta-compliance.service';

const CONFIG_503 = 'Meta no esta configurado (falta AGENT_CORE_META_APP_SECRET)';

/**
 * PUBLIC routes called by Meta (and the status page a person opens): they do not use AccessTokenGuard or cookies. The
 * callbacks authenticate by verifying the HMAC of `signed_request` with the app secret.
 */
@ApiTags('integrations')
@Controller('integrations/meta')
export class MetaComplianceController {
  constructor(private readonly svc: MetaComplianceService) {}

  @Post('deauthorize')
  @HttpCode(200)
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiOperation({
    operationId: 'deauthorizeMetaApp',
    summary: 'Callback de Deauthorize de Meta',
    description:
      'Meta lo llama cuando una persona quita la app desde su cuenta de Facebook/Instagram. Recibe `signed_request` ' +
      '(`application/x-www-form-urlencoded`), verifica la firma HMAC-SHA256 con el app secret y revoca las conexiones de ese usuario de Meta. ' +
      'Idempotente. Endpoint publico: se autentica solo con la firma. URL a registrar en el App Dashboard: `https://<dominio>/api/v1/integrations/meta/deauthorize`.',
  })
  @ApiResponse({ status: 200, description: 'Callback aceptado (cuerpo vacio).' })
  @ApiError(400, '`signed_request` con firma invalida, mal formado o de otro algoritmo.', 'signed_request invalido')
  @ApiValidationError('Falta `signed_request` en el cuerpo.')
  @ApiError(503, 'Integracion de Meta sin configurar.', CONFIG_503)
  async deauthorizeMetaApp(@Body() body: MetaSignedRequestDto): Promise<void> {
    await this.svc.deauthorize(body.signed_request);
  }

  @Post('data-deletion')
  @HttpCode(200)
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiOperation({
    operationId: 'requestMetaDataDeletion',
    summary: 'Callback de Data Deletion Request de Meta',
    description:
      'Meta lo llama cuando una persona pide borrar sus datos. Verifica `signed_request`, registra la solicitud, encola el borrado y responde ' +
      '`{url, confirmation_code}`: `url` es la pagina de estado y `confirmation_code` lo muestra Meta a la persona. Si Meta reintenta mientras ' +
      'la solicitud sigue pendiente, devuelve el mismo codigo. Endpoint publico: se autentica solo con la firma. URL a registrar: ' +
      '`https://<dominio>/api/v1/integrations/meta/data-deletion`.',
  })
  @ApiResponse({
    status: 200, description: 'Solicitud registrada.', type: MetaDataDeletionResponseDto,
    content: { 'application/json': { example: {
      url: 'https://app.example.com/api/v1/integrations/meta/data-deletion/status?code=4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01',
      confirmation_code: '4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01',
    } } },
  })
  @ApiError(400, '`signed_request` con firma invalida, mal formado o de otro algoritmo.', 'signed_request invalido')
  @ApiValidationError('Falta `signed_request` en el cuerpo.')
  @ApiError(503, 'Integracion de Meta sin configurar (app secret o URL publica).', CONFIG_503)
  requestMetaDataDeletion(@Body() body: MetaSignedRequestDto): Promise<MetaDataDeletionResponseDto> {
    return this.svc.requestDataDeletion(body.signed_request);
  }

  @Get('data-deletion/status')
  @ApiOperation({
    operationId: 'getMetaDataDeletionStatus',
    summary: 'Estado de una solicitud de borrado de datos de Meta',
    description:
      'Pagina publica a la que Meta lleva a la persona tras pedir el borrado. Devuelve solo el estado (`pending`, `completed` o `failed`) y las fechas; ' +
      'no expone datos personales. El codigo es un valor aleatorio de 128 bits.',
  })
  @ApiQuery({ name: 'code', required: true, type: String, description: 'Codigo de confirmacion devuelto al registrar la solicitud.', example: '4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01' })
  @ApiResponse({
    status: 200, description: 'Estado de la solicitud.', type: MetaDataDeletionStatusDto,
    content: { 'application/json': { example: { confirmation_code: '4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01', status: 'completed', requested_at: '2026-12-11T18:30:00.000Z', completed_at: '2026-12-11T18:30:05.000Z' } } },
  })
  @ApiError(404, 'No existe una solicitud con ese codigo.', 'Solicitud no encontrada')
  getMetaDataDeletionStatus(@Query('code') code = ''): Promise<MetaDataDeletionStatusDto> {
    return this.svc.status(code);
  }
}
