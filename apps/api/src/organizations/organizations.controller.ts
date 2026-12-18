import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { ApiError, ApiValidationError } from '../common/swagger';
import { CreateOrganizationDto, OrganizationDto, UpdateOrganizationDto } from './organizations.dto';
import { OrganizationsService } from './organizations.service';

const INVALID_UUID = 'El identificador debe ser un UUID valido';
const uuidPipe = new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException(INVALID_UUID) });
const ORG_ID = {
  name: 'organization_id',
  format: 'uuid',
  description: 'Id del cliente (organizacion).',
  example: '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60',
} as const;

@ApiTags('organizations')
@UseGuards(AccessTokenGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar mis clientes',
    description:
      'Organizaciones (clientes) de las que el usuario es miembro, con su rol y conteos de restaurantes y sucursales activos. ' +
      'Por defecto no incluye las archivadas.',
  })
  @ApiQuery({ name: 'include_archived', required: false, type: Boolean, example: false })
  @ApiResponse({ status: 200, type: [OrganizationDto], description: 'Lista ordenada por fecha de alta.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  listOrganizations(@Auth() ctx: AuthContext, @Query('include_archived') includeArchived?: string) {
    return this.orgs.listForUser(ctx.user.id, includeArchived === 'true');
  }

  @Post()
  @ApiOperation({
    summary: 'Crear un cliente',
    description:
      'Crea una organizacion y deja al usuario autenticado como `owner`. ' +
      'Regla de modo: si es la 2a organizacion del usuario (o posterior) se crea con `type: "agency"`; la 1a conserva su tipo `restaurant`. ' +
      'La transicion es transaccional (el alta y el tipo se confirman juntos) y no degrada ni reescribe organizaciones existentes.',
  })
  @ApiBody({ type: CreateOrganizationDto, examples: { basico: { value: { name: 'Grupo Sabor' } } } })
  @ApiResponse({ status: 201, type: OrganizationDto, description: 'Cliente creado. `type` es `agency` si es la 2a organizacion o posterior del usuario, `restaurant` en otro caso.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiValidationError()
  createOrganization(@Auth() ctx: AuthContext, @Body() dto: CreateOrganizationDto) {
    return this.orgs.create(ctx.user.id, dto.name);
  }

  @Get(':organization_id')
  @ApiOperation({
    summary: 'Detalle de un cliente',
    description: 'Devuelve el cliente si el usuario es miembro (incluye archivados). Si no es miembro responde 404.',
  })
  @ApiParam(ORG_ID)
  @ApiResponse({ status: 200, type: OrganizationDto, description: 'Detalle del cliente.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(404, 'No existe o el usuario no es miembro.', 'Cliente no encontrado')
  @ApiError(422, 'Id invalido.', INVALID_UUID)
  getOrganization(@Auth() ctx: AuthContext, @Param('organization_id', uuidPipe) id: string) {
    return this.orgs.get(ctx.user.id, id);
  }

  @Patch(':organization_id')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Editar o archivar un cliente',
    description:
      'Cambia el nombre y/o archiva (`archived: true`) o restaura (`archived: false`) el cliente. Requiere rol `owner` o `admin`. ' +
      'Archivar no borra datos.',
  })
  @ApiParam(ORG_ID)
  @ApiBody({ type: UpdateOrganizationDto, examples: { archivar: { value: { archived: true } }, renombrar: { value: { name: 'Grupo Sabor MX' } } } })
  @ApiResponse({ status: 200, type: OrganizationDto, description: 'Cliente actualizado.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', 'Solo owner o admin pueden modificar este cliente')
  @ApiError(404, 'No existe o el usuario no es miembro.', 'Cliente no encontrado')
  @ApiValidationError()
  updateOrganization(@Auth() ctx: AuthContext, @Param('organization_id', uuidPipe) id: string, @Body() dto: UpdateOrganizationDto) {
    return this.orgs.update(ctx.user.id, id, dto);
  }
}
