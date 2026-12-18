import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query, Res, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccessTokenGuard, type AuthContext } from '../../auth/access-token.guard';
import { Auth } from '../../auth/current-user.decorator';
import { ApiError, ApiValidationError } from '../../common/swagger';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { MetaConnectionDto, SelectMetaAssetsDto, StartMetaConnectionResponseDto } from './meta-connection.dto';
import { MetaConnectionService } from './meta-connection.service';

const uuid = () => new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException('El identificador debe ser un UUID valido') });
const OID = { name: 'organization_id', format: 'uuid', example: 'f0bcc817-0105-4896-8993-59e22dcf8c92', description: 'Id del cliente (organizacion).' } as const;
const WRITE_FORBIDDEN = 'Solo owner o admin pueden modificar este cliente';
const NOT_FOUND = 'Cliente no encontrado';
const CONNECTION_EXAMPLE = {
  status: 'connected', configured: true, connected_at: '2026-12-11T18:30:00.000Z',
  granted_scopes: ['pages_show_list', 'pages_read_engagement', 'instagram_basic'], last_error: null,
  assets: [
    { id: '5f1c0d6e-9a7b-4c2e-8d3a-5b6c7d8e9f01', kind: 'page', external_id: '1029384756', name: 'Acme Corp', selected: true, metadata: {} },
    { id: '8a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', kind: 'instagram_account', external_id: '17841400000000000', name: 'acme_corp', selected: true, metadata: { username: 'acme_corp', page_id: '1029384756' } },
    { id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', kind: 'ad_account', external_id: 'act_1001', name: 'Acme Ads', selected: false, metadata: { currency: 'MXN', account_status: 1 } },
  ],
};

/** Organization-level Meta connection: status, login, asset selection and disconnect. */
@ApiTags('meta')
@UseGuards(AccessTokenGuard)
@Controller()
export class MetaConnectionController {
  constructor(
    private readonly svc: MetaConnectionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('organizations/:organization_id/integrations/meta')
  @ApiOperation({
    operationId: 'getMetaConnection',
    summary: 'Estado de la conexion con Meta de un cliente',
    description:
      'Estado (`disconnected`, `pending`, `connected` o `error`), permisos concedidos y los activos (Paginas, cuentas de Instagram, cuentas publicitarias) ' +
      'a los que el usuario dio acceso, con cuales usa Agent Core (`selected`). Cualquier miembro del cliente puede consultarlo. Nunca expone tokens. ' +
      '`configured=false` indica que la integracion no esta configurada en este entorno.',
  })
  @ApiParam(OID)
  @ApiResponse({ status: 200, type: MetaConnectionDto, description: 'Estado de la conexion.', content: { 'application/json': { example: CONNECTION_EXAMPLE } } })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(404, 'La organizacion no existe o el usuario no es miembro de su cliente.', NOT_FOUND)
  getMetaConnection(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) id: string) {
    return this.svc.get(ctx.user.id, id);
  }

  @Post('organizations/:organization_id/integrations/meta/connect')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'startMetaConnection',
    summary: 'Iniciar la conexion con Meta',
    description:
      'Devuelve `authorize_url`: la web debe llevar al usuario a esa URL (Facebook Login for Business). Meta redirige a `GET /integrations/meta/callback`. ' +
      'El `state` es de un solo uso, ligado al usuario y a la organizacion, y vence en 10 minutos. Requiere `owner`/`admin`. ' +
      'Si ya esta conectado responde 409: hay que desconectar antes.',
  })
  @ApiParam(OID)
  @ApiResponse({
    status: 200, type: StartMetaConnectionResponseDto, description: 'URL de autorizacion.',
    content: { 'application/json': { example: { authorize_url: 'https://www.facebook.com/v27.0/dialog/oauth?client_id=123&redirect_uri=https%3A%2F%2Fapp.example.com%2Fapi%2Fv1%2Fintegrations%2Fmeta%2Fcallback&state=Zx3&config_id=456&response_type=code' } } },
  })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', WRITE_FORBIDDEN)
  @ApiError(404, 'La organizacion no existe o sin acceso.', NOT_FOUND)
  @ApiError(409, 'El cliente ya esta conectado.', 'El cliente ya esta conectado a Meta. Desconectalo para volver a conectar.')
  @ApiError(503, 'La integracion con Meta no esta configurada en este entorno.', 'La integracion con Meta no esta disponible')
  startMetaConnection(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) id: string) {
    return this.svc.start(ctx.user.id, id, ctx.sessionId);
  }

  @Get('integrations/meta/callback')
  @ApiOperation({
    operationId: 'handleMetaCallback',
    summary: 'Callback de autorizacion de Meta',
    description:
      'Destino al que Meta redirige tras la autorizacion. Requiere la sesion del mismo usuario que inicio la conexion. Valida y consume el `state` (un solo uso), ' +
      'intercambia el `code`, lee los activos y guarda los tokens cifrados. Responde 302 a la web: `…/app/integrations?integration=meta&result=ok|error`. ' +
      'Nunca devuelve detalles del error en la URL ni en el cuerpo. Esta es la URL a registrar como Valid OAuth Redirect URI.',
  })
  @ApiQuery({ name: 'code', required: false, example: 'AQD…', description: 'Codigo de autorizacion de Meta.' })
  @ApiQuery({ name: 'state', required: false, example: 'Zx3…', description: 'State emitido por `startMetaConnection`.' })
  @ApiQuery({ name: 'error', required: false, example: 'access_denied', description: 'Error reportado por Meta (el usuario rechazo).' })
  @ApiResponse({ status: 302, description: 'Redireccion a la web con `result=ok` o `result=error`.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  async handleMetaCallback(
    @Auth() ctx: AuthContext,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const r = await this.svc.callback(ctx.user.id, { code, state, error });
    const oid = r.organizationId ? `&organization_id=${r.organizationId}` : '';
    res.redirect(302, `${this.config.webBaseUrl}/app/integrations?integration=meta&result=${r.ok ? 'ok' : 'error'}${oid}`);
  }

  @Put('organizations/:organization_id/integrations/meta/assets')
  @ApiOperation({
    operationId: 'selectMetaAssets',
    summary: 'Elegir los activos de Meta que usa Agent Core',
    description:
      'Reemplaza la seleccion: solo los `asset_ids` enviados quedan en uso (maximo uno por tipo: Pagina, cuenta de Instagram, cuenta publicitaria). ' +
      'Una lista vacia deselecciona todo. Todos deben ser de la conexion de este cliente. Requiere `owner`/`admin` y una conexion `connected`.',
  })
  @ApiParam(OID)
  @ApiBody({ type: SelectMetaAssetsDto })
  @ApiResponse({ status: 200, type: MetaConnectionDto, description: 'Conexion con la seleccion actualizada.', content: { 'application/json': { example: CONNECTION_EXAMPLE } } })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', WRITE_FORBIDDEN)
  @ApiError(404, 'La organizacion no existe o sin acceso.', NOT_FOUND)
  @ApiError(409, 'El cliente no esta conectado a Meta.', 'El cliente no esta conectado a Meta')
  @ApiValidationError('Activo ajeno a la conexion, mas de uno por tipo o ids que no son UUID.')
  selectMetaAssets(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) id: string, @Body() body: SelectMetaAssetsDto) {
    return this.svc.selectAssets(ctx.user.id, id, body.asset_ids);
  }

  @Delete('organizations/:organization_id/integrations/meta')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'disconnectMeta',
    summary: 'Desconectar Meta de un cliente',
    description:
      'Borra los tokens y los activos guardados y deja la conexion en `disconnected`. No revoca los permisos en Meta (eso afectaria a las demas organizaciones del mismo usuario de Meta): ' +
      'para eso el usuario quita la app desde su cuenta de Facebook. Idempotente. Requiere `owner`/`admin`.',
  })
  @ApiParam(OID)
  @ApiResponse({ status: 204, description: 'Desconectado (o ya lo estaba).' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', WRITE_FORBIDDEN)
  @ApiError(404, 'La organizacion no existe o sin acceso.', NOT_FOUND)
  async disconnectMeta(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) id: string): Promise<void> {
    await this.svc.disconnect(ctx.user.id, id);
  }
}
