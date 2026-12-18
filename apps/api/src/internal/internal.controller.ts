import { Controller, Get, Param, ParseUUIDPipe, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { INTERNAL_PREFIX } from '../app.setup';
import { ApiError } from '../common/swagger';
import { MembershipDto, TenantDto, UserOrganizationListDto } from './dto/internal.dto';
import { InternalService } from './internal.service';
import { ServiceTokenGuard } from './service-token.guard';

const INVALID_UUID = 'El identificador debe ser un UUID valido';
const uuidPipe = (optional = false) =>
  new ParseUUIDPipe({ optional, exceptionFactory: () => new UnprocessableEntityException(INVALID_UUID) });

const AUTH_NOTE = ' Requiere el header `X-Service-Token`.';
const Unauthorized = () => ApiError(401, 'Falta el header `X-Service-Token`.', 'Falta el token de servicio');
const Forbidden = () =>
  ApiError(
    403,
    'Token de servicio incorrecto, o el servicio no tiene AGENT_CORE_SERVICE_TOKEN configurado.',
    'Token de servicio invalido',
  );
const InvalidId = () => ApiError(422, 'El identificador no es un UUID valido.', INVALID_UUID);

/**
 * Endpoints servicio a servicio (agente -> App API). Sin prefijo /api/v1; nginx los bloquea hacia fuera.
 * Spec propio: packages/app-api-client-py/openapi/app-internal.json (no aparece en el spec publico).
 */
@ApiTags('internal')
@ApiSecurity('ServiceToken')
@UseGuards(ServiceTokenGuard)
@Controller(INTERNAL_PREFIX)
export class InternalController {
  constructor(private readonly internal: InternalService) {}

  @Get('tenants/:tenant_id')
  @ApiOperation({
    summary: 'Obtener un tenant',
    description: `Devuelve los datos basicos de un tenant (organizacion). Uso interno (agente -> App API).${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiResponse({ status: 200, description: 'Tenant encontrado.', type: TenantDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El tenant no existe.', 'Tenant no encontrado')
  @InvalidId()
  getTenant(@Param('tenant_id', uuidPipe()) tenantId: string): Promise<TenantDto> {
    return this.internal.getTenant(tenantId);
  }

  @Get('users/:user_id/organizations')
  @ApiOperation({
    summary: 'Listar los clientes de un usuario',
    description:
      'Organizaciones (clientes) a las que pertenece el usuario, con su rol. ' +
      `Excluye archivadas salvo \`include_archived=true\`. Lista vacia si no tiene membresias; 404 si el usuario no existe. Uso interno.${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'user_id', format: 'uuid', description: 'Id del usuario.' })
  @ApiQuery({ name: 'include_archived', required: false, type: Boolean, example: false, description: 'Incluye clientes archivados.' })
  @ApiResponse({ status: 200, description: 'Clientes del usuario (puede ser una lista vacia).', type: UserOrganizationListDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El usuario no existe.', 'Usuario no encontrado')
  @InvalidId()
  async listUserOrganizations(
    @Param('user_id', uuidPipe()) userId: string,
    @Query('include_archived') includeArchived?: string,
  ): Promise<UserOrganizationListDto> {
    return { items: await this.internal.listUserOrganizations(userId, includeArchived === 'true') };
  }

  @Get('users/:user_id/membership')
  @ApiOperation({
    summary: 'Obtener la membresia de un usuario',
    description:
      'Devuelve el tenant y el rol del usuario. Sin `tenant_id` devuelve su membresia mas antigua; con `tenant_id`, ' +
      `la de ese tenant. Uso interno.${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'user_id', format: 'uuid', description: 'Id del usuario.' })
  @ApiQuery({ name: 'tenant_id', required: false, type: String, format: 'uuid', description: 'Limita la busqueda a un tenant.' })
  @ApiResponse({ status: 200, description: 'Membresia encontrada.', type: MembershipDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El usuario no tiene membresia (en el tenant indicado).', 'El usuario no tiene membresia')
  @InvalidId()
  getMembership(
    @Param('user_id', uuidPipe()) userId: string,
    @Query('tenant_id', uuidPipe(true)) tenantId?: string,
  ): Promise<MembershipDto> {
    return this.internal.getMembership(userId, tenantId);
  }
}
