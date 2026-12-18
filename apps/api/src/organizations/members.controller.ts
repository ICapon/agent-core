import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { Role } from '../database/entities';
import { ApiError, ApiValidationError } from '../common/swagger';
import { MemberDto, UpdateMemberRoleDto } from './members.dto';
import { MembersService } from './members.service';

const INVALID_UUID = 'El identificador debe ser un UUID valido';
const uuidPipe = new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException(INVALID_UUID) });
const ORG_ID = {
  name: 'organization_id',
  format: 'uuid',
  description: 'Id del cliente (organizacion).',
  example: '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60',
} as const;
const USER_ID = {
  name: 'user_id',
  format: 'uuid',
  description: 'Id del usuario miembro.',
  example: '9d1c6a52-0b7e-4f0a-8a55-2f4c1f7e9a10',
} as const;

@ApiTags('members')
@UseGuards(AccessTokenGuard)
@Controller('organizations/:organization_id/members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar miembros de un cliente',
    description:
      'Miembros de la organizacion con nombre, email y rol. Cualquier miembro puede consultarla. ' +
      'No incluye invitaciones ni tokens. Si el usuario no es miembro responde 404 (no revela que la organizacion existe).',
  })
  @ApiParam(ORG_ID)
  @ApiResponse({
    status: 200,
    type: [MemberDto],
    description: 'Miembros ordenados por fecha de alta.',
    content: {
      'application/json': {
        example: [
          { user_id: '9d1c6a52-0b7e-4f0a-8a55-2f4c1f7e9a10', name: 'Ana Lopez', email: 'ana@example.com', role: 'owner', is_self: true, joined_at: '2026-11-25T10:00:00Z' },
        ],
      },
    },
  })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(404, 'No existe o el usuario no es miembro.', 'Cliente no encontrado')
  @ApiError(422, 'Id invalido.', INVALID_UUID)
  listMembers(@Auth() ctx: AuthContext, @Param('organization_id', uuidPipe) orgId: string) {
    return this.members.list(ctx.user.id, orgId);
  }

  @Patch(':user_id')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cambiar el rol de un miembro',
    description:
      'Reglas: `owner` puede asignar cualquier rol (incluido `owner`, para promover a un miembro existente); `admin` solo gestiona ' +
      '`approver`, `proposer` y `viewer` (ni toca owners/admins ni asigna esos roles); el resto no puede. Nadie cambia su propio rol. ' +
      'La organizacion siempre conserva al menos un `owner` (409 si el cambio lo impediria). El cambio es transaccional y serializado con ' +
      'las demas operaciones de miembros.',
  })
  @ApiParam(ORG_ID)
  @ApiParam(USER_ID)
  @ApiBody({ type: UpdateMemberRoleDto, examples: { aprobador: { value: { role: 'approver' } } } })
  @ApiResponse({ status: 200, type: MemberDto, description: 'Miembro con el rol actualizado.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente o intento de cambiar el propio rol.', 'No tienes permiso para asignar ese rol a este miembro')
  @ApiError(404, 'La organizacion no existe / el usuario no es miembro, o el objetivo no es miembro.', 'Miembro no encontrado')
  @ApiError(409, 'El cambio dejaria la organizacion sin owner.', 'La organizacion debe conservar al menos un owner')
  @ApiValidationError()
  changeMemberRole(
    @Auth() ctx: AuthContext,
    @Param('organization_id', uuidPipe) orgId: string,
    @Param('user_id', uuidPipe) userId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.members.changeRole(ctx.user.id, orgId, userId, dto.role as Role);
  }

  @Delete(':user_id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Quitar a un miembro o salir del cliente',
    description:
      'Si `user_id` es el usuario autenticado, abandona la organizacion (cualquier rol). Si es otro miembro, `owner` puede quitar a cualquiera ' +
      'y `admin` solo a `approver`, `proposer` y `viewer`. El ultimo `owner` no puede salir ni ser quitado (409). El usuario quitado pierde ' +
      'el acceso en su siguiente request, tambien desde `/internal`.',
  })
  @ApiParam(ORG_ID)
  @ApiParam(USER_ID)
  @ApiResponse({ status: 204, description: 'Miembro quitado.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', 'No tienes permiso para quitar a este miembro')
  @ApiError(404, 'La organizacion no existe / el usuario no es miembro, o el objetivo no es miembro.', 'Miembro no encontrado')
  @ApiError(409, 'Dejaria la organizacion sin owner.', 'La organizacion debe conservar al menos un owner')
  @ApiError(422, 'Id invalido.', INVALID_UUID)
  async removeMember(
    @Auth() ctx: AuthContext,
    @Param('organization_id', uuidPipe) orgId: string,
    @Param('user_id', uuidPipe) userId: string,
  ): Promise<void> {
    await this.members.remove(ctx.user.id, orgId, userId);
  }
}
