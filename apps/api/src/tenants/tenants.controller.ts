import {
  Controller,
  Delete,
  ForbiddenException,
  HttpCode,
  Param,
  ParseUUIDPipe,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { ApiError } from '../common/swagger';
import { TenantsService } from './tenants.service';

const INVALID_UUID = 'El identificador debe ser un UUID valido';

@ApiTags('tenants')
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Delete(':tenant_id')
  @HttpCode(204)
  @UseGuards(AccessTokenGuard)
  @ApiOperation({
    summary: 'Borrar un tenant',
    description:
      'Borra la organizacion (tenant) y todos sus datos de negocio en la App API (membresias, restaurantes, sucursales, ' +
      'catalogo, propuestas, pedidos, etc.) y despues pide al agente borrar sus conversaciones y mensajes ' +
      '(`DELETE /internal/tenants/{tenant_id}/data`). Solo el `owner` de la organizacion puede hacerlo y `tenant_id` ' +
      'debe ser el de su sesion (claim `tenant_id` del JWT). El borrado en la App API no falla si el agente esta caido: ' +
      'la limpieza queda registrada y se reintenta en segundo plano hasta que el agente la confirme (idempotente). ' +
      'Los usuarios no se borran. La accion es irreversible.',
  })
  @ApiParam({
    name: 'tenant_id',
    format: 'uuid',
    description: 'Id de la organizacion a borrar (debe coincidir con el tenant de la sesion).',
    example: '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60',
  })
  @ApiResponse({ status: 204, description: 'Tenant borrado (sin cuerpo). La limpieza del agente puede quedar pendiente.' })
  @ApiError(401, 'No autenticado: cookie ausente, invalida o expirada.', 'No autenticado')
  @ApiError(
    403,
    'El tenant no es el de la sesion o el usuario no es owner de la organizacion.',
    'Solo el owner de la organizacion puede borrarla',
  )
  @ApiError(404, 'La organizacion no existe.', 'Tenant no encontrado')
  @ApiError(422, 'El identificador no es un UUID valido.', INVALID_UUID)
  async deleteTenant(
    @Param(
      'tenant_id',
      new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException(INVALID_UUID) }),
    )
    tenantId: string,
    @Auth() ctx: AuthContext,
  ): Promise<void> {
    if (tenantId !== ctx.tenantId) {
      throw new ForbiddenException('Solo el owner de la organizacion puede borrarla');
    }
    await this.tenants.deleteTenant(tenantId, ctx.user.id);
  }
}
