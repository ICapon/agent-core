import { Body, Controller, Logger, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { INTERNAL_PREFIX } from '../app.setup';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/swagger';
import { MembershipDto, PlatformConnectionListDto, RestaurantDetailDto, RestaurantMenuDto, RestaurantListDto, TenantDto, UserOrganizationListDto } from './dto/internal.dto';
import { ApplyHoursChangesDto, ApplyHoursChangesResultDto, ApplyMenuChangesDto, ApplyMenuChangesResultDto } from '../menu/menu.dto';
import { MenuService } from '../menu/menu.service';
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
  private readonly log = new Logger(InternalController.name);

  constructor(
    private readonly internal: InternalService,
    private readonly menu: MenuService,
    private readonly audit: AuditService,
  ) {}

  /** One audit row per change the platform confirmed (KAN-280). The agent applies what a person approved; the row
   * keeps what was applied. Best effort: an audit failure must not turn an applied change into an error. */
  private async auditApplied(tenantId: string, restaurantId: string, action: string, items: Array<{ input: unknown; result: { status: string } }>): Promise<void> {
    for (const { input, result } of items) {
      if (result.status !== 'applied') continue;
      try {
        await this.audit.record({
          organizationId: tenantId, actorKind: 'agent', action, entityType: 'restaurant', entityId: restaurantId,
          payload: { change: input as Record<string, unknown>, result },
        });
      } catch (e) {
        this.log.error(`audit ${action}: ${(e as Error).message}`);
      }
    }
  }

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

  @Get('tenants/:tenant_id/restaurants')
  @ApiOperation({
    summary: 'Listar restaurantes de un tenant',
    description:
      'Lista los restaurantes (marcas) del tenant, del mas antiguo al mas reciente. Oculta los archivados salvo ' +
      `\`include_archived=true\`. Uso interno.${AUTH_NOTE}`,
  })
  @ApiQuery({ name: 'include_archived', required: false, type: Boolean, example: false, description: 'Incluye restaurantes archivados.' })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiResponse({ status: 200, description: 'Restaurantes del tenant (puede ser una lista vacia).', type: RestaurantListDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El tenant no existe.', 'Tenant no encontrado')
  @InvalidId()
  async listRestaurants(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Query('include_archived') includeArchived?: string,
  ): Promise<RestaurantListDto> {
    return { items: await this.internal.listRestaurants(tenantId, includeArchived === 'true') };
  }

  @Get('tenants/:tenant_id/restaurants/:restaurant_id')
  @ApiOperation({
    summary: 'Obtener un restaurante con sus sucursales',
    description:
      'Detalle de un restaurante del tenant, con sus sucursales (ordenadas por alta). Devuelve tambien restaurantes ' +
      `archivados (ver `+"`archived_at`"+`). Si el restaurante pertenece a otro tenant responde 404. Uso interno.${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiParam({ name: 'restaurant_id', format: 'uuid', description: 'Id del restaurante.' })
  @ApiResponse({ status: 200, description: 'Restaurante con sucursales.', type: RestaurantDetailDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El restaurante no existe o no pertenece al tenant.', 'Restaurante no encontrado')
  @InvalidId()
  getRestaurant(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Param('restaurant_id', uuidPipe()) restaurantId: string,
  ): Promise<RestaurantDetailDto> {
    return this.internal.getRestaurant(tenantId, restaurantId);
  }

  @Get('tenants/:tenant_id/restaurants/:restaurant_id/platform-connections')
  @ApiOperation({
    summary: 'Listar conexiones con plataformas de un restaurante',
    description:
      'Estado de conexion (Uber Eats, Rappi, DiDi Food) de cada sucursal del restaurante: plataforma, estado, id de ' +
      'tienda, fechas y ultimo error saneado. Nunca devuelve credenciales ni tokens. Lo que no aparece esta ' +
      `desconectado. Si el restaurante es de otro tenant responde 404. Uso interno.${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiParam({ name: 'restaurant_id', format: 'uuid', description: 'Id del restaurante.' })
  @ApiResponse({ status: 200, description: 'Conexiones (puede ser una lista vacia).', type: PlatformConnectionListDto })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El restaurante no existe o no pertenece al tenant.', 'Restaurante no encontrado')
  @InvalidId()
  async listPlatformConnections(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Param('restaurant_id', uuidPipe()) restaurantId: string,
  ): Promise<PlatformConnectionListDto> {
    return { items: await this.internal.listPlatformConnections(tenantId, restaurantId) };
  }

  @Get('tenants/:tenant_id/restaurants/:restaurant_id/menu')
  @ApiOperation({
    summary: 'Obtener el menu vigente de un restaurante',
    description:
      'Ultimo snapshot de menu por sucursal y plataforma (categorias y productos en el modelo canonico, con `synced_at`). ' +
      'No consulta a la plataforma: es lo ultimo sincronizado. Sin menus sincronizados devuelve lista vacia. ' +
      '`branch_id` limita a una sucursal. Si el restaurante es de otro tenant responde 404. Nunca incluye credenciales ni el payload crudo. ' +
      `Uso interno.${AUTH_NOTE}`,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiParam({ name: 'restaurant_id', format: 'uuid', description: 'Id del restaurante.' })
  @ApiQuery({ name: 'branch_id', required: false, type: String, format: 'uuid', description: 'Limita el menu a una sucursal.' })
  @ApiResponse({
    status: 200, description: 'Menus vigentes (puede ser una lista vacia).', type: RestaurantMenuDto,
    content: { 'application/json': { example: { items: [{
      branch_id: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', platform: 'uber_eats', version: 3, synced_at: '2026-11-27T20:00:00.000Z',
      categories: [{ external_id: 'b9dd3f39-d13f-4215-b828-f45c4b6667a0', name: 'Tacos de birria', position: 0 }],
      items: [{
        external_id: 'ebd0f731-456f-4354-9f2c-65b142003148', name: 'Orden de 3 tacos de birria', description: 'Tres tacos de res',
        category_external_id: 'b9dd3f39-d13f-4215-b828-f45c4b6667a0', category_name: 'Tacos de birria', price: '89.00', currency: 'MXN', available: null,
      }],
    }] } } },
  })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El restaurante no existe o no pertenece al tenant.', 'Restaurante no encontrado')
  @InvalidId()
  async getRestaurantMenu(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Param('restaurant_id', uuidPipe()) restaurantId: string,
    @Query('branch_id', uuidPipe(true)) branchId?: string,
  ): Promise<RestaurantMenuDto> {
    return { items: await this.internal.getRestaurantMenu(tenantId, restaurantId, branchId) };
  }

  @Post('tenants/:tenant_id/restaurants/:restaurant_id/menu/changes')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Aplicar cambios operativos aprobados al menu',
    description:
      'Aplica en la plataforma (hoy Uber Eats) cambios de precio o de disponibilidad (pausa/reanudacion) que una persona YA aprobo. ' +
      'Por sucursal: relee la plataforma, rechaza como `stale` un cambio de precio cuyo `expected_price` ya no coincide (la plataforma gana), ' +
      'aplica, vuelve a leer y verifica. Responde 200 con un resultado por cambio (un fallo no aborta los demas). Es idempotente: repetir un ' +
      'cambio ya aplicado devuelve `applied`. Si el restaurante es de otro tenant responde 404. Maximo 50 cambios. Uso interno.' + AUTH_NOTE,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiParam({ name: 'restaurant_id', format: 'uuid', description: 'Id del restaurante.' })
  @ApiResponse({
    status: 200, description: 'Resultado por cambio.', type: ApplyMenuChangesResultDto,
    content: { 'application/json': { example: { results: [{
      branch_id: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', external_id: 'ebd0f731-456f-4354-9f2c-65b142003148', field: 'price', status: 'applied', detail: null,
    }] } } },
  })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El restaurante no existe o no pertenece al tenant.', 'Restaurante no encontrado')
  @InvalidId()
  async applyMenuChanges(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Param('restaurant_id', uuidPipe()) restaurantId: string,
    @Body() body: ApplyMenuChangesDto,
  ): Promise<ApplyMenuChangesResultDto> {
    await this.internal.assertRestaurant(tenantId, restaurantId);
    const results = await this.menu.applyChanges(tenantId, restaurantId, body.changes);
    await this.auditApplied(tenantId, restaurantId, 'menu.change_applied', results.map((result, i) => ({ input: body.changes[i], result })));
    return { results };
  }

  @Post('tenants/:tenant_id/restaurants/:restaurant_id/hours/changes')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Publicar horarios especiales y cierres aprobados',
    description:
      'Publica en la plataforma (hoy Uber Eats) horarios especiales de un dia o cierres de varios dias que una persona YA aprobo. ' +
      'Por sucursal: lee los horarios vigentes, les suma los nuevos (la plataforma sobreescribe el conjunto completo), publica y vuelve a leer ' +
      'para verificar cada fecha. Responde 200 con un resultado por cambio, en orden (un fallo no aborta los demas). Es idempotente: repetir un ' +
      'cambio ya publicado devuelve `applied`. Una sucursal sin conexion a Uber Eats devuelve `unsupported` sin fallar. ' +
      'Si el restaurante es de otro tenant responde 404. Maximo 20 cambios. Uso interno.' + AUTH_NOTE,
  })
  @ApiParam({ name: 'tenant_id', format: 'uuid', description: 'Id del tenant.' })
  @ApiParam({ name: 'restaurant_id', format: 'uuid', description: 'Id del restaurante.' })
  @ApiResponse({
    status: 200, description: 'Resultado por cambio.', type: ApplyHoursChangesResultDto,
    content: { 'application/json': { example: { results: [{
      branch_id: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', kind: 'holiday_hours', status: 'applied', detail: null,
    }] } } },
  })
  @Unauthorized()
  @Forbidden()
  @ApiError(404, 'El restaurante no existe o no pertenece al tenant.', 'Restaurante no encontrado')
  @InvalidId()
  async applyHoursChanges(
    @Param('tenant_id', uuidPipe()) tenantId: string,
    @Param('restaurant_id', uuidPipe()) restaurantId: string,
    @Body() body: ApplyHoursChangesDto,
  ): Promise<ApplyHoursChangesResultDto> {
    await this.internal.assertRestaurant(tenantId, restaurantId);
    const results = await this.menu.applyHours(tenantId, restaurantId, body.changes);
    await this.auditApplied(tenantId, restaurantId, 'hours.change_applied', results.map((result, i) => ({ input: body.changes[i], result })));
    return { results };
  }

  @Get('users/:user_id/organizations')
  @ApiOperation({
    summary: 'Listar los clientes de un usuario',
    description:
      'Organizaciones (clientes) a las que pertenece el usuario, con su rol y conteos de restaurantes/sucursales ' +
      `activos. Excluye archivadas salvo \`include_archived=true\`. Lista vacia si no tiene membresias; 404 si el usuario no existe. Uso interno.${AUTH_NOTE}`,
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
