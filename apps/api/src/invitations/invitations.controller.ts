import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { ApiError, ApiRateLimited, ApiValidationError } from '../common/swagger';
import { OrganizationDto } from '../organizations/organizations.dto';
import { CreatedInvitationDto, CreateInvitationDto, InvitationListDto, InvitationPreviewDto } from './invitations.dto';
import { InvitationsService } from './invitations.service';

const INVALID_UUID = 'El identificador debe ser un UUID valido';
const uuidPipe = new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException(INVALID_UUID) });
const ORG_ID = { name: 'organization_id', format: 'uuid', description: 'Id del cliente (organizacion).', example: '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60' } as const;
const INV_ID = { name: 'invitation_id', format: 'uuid', description: 'Id de la invitacion.', example: '0c8e5f2a-3b1d-4e6f-9a7c-5d4b3a2f1e00' } as const;
const TOKEN = { name: 'token', description: 'Token de invitacion (el del enlace).', example: 'x3Zr0Qm1wE9n8Yb4tK7uJc2VfLhP6sAdGoIeNyBqXzU' } as const;

@ApiTags('invitations')
@UseGuards(AccessTokenGuard)
@Controller('organizations/:organization_id/invitations')
export class OrganizationInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Invitar a una persona al cliente',
    description:
      'Crea una invitacion para un email (no necesita tener cuenta) con un rol. Requiere `owner` o `admin`; solo un `owner` puede invitar como `admin`; ' +
      'nunca se invita como `owner` (para eso se promueve a un miembro existente). Vence a los 7 dias. ' +
      'La respuesta incluye `token` e `invite_url` **una sola vez**: en BD solo se guarda su hash. ' +
      'No revela si el email ya tiene cuenta. 409 si ya es miembro o ya hay una invitacion pendiente para ese email (revocarla para crear otra).',
  })
  @ApiParam(ORG_ID)
  @ApiBody({ type: CreateInvitationDto, examples: { aprobador: { value: { email: 'carla@example.com', role: 'approver' } } } })
  @ApiResponse({ status: 201, type: CreatedInvitationDto, description: 'Invitacion creada, con el enlace.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente para invitar con ese rol.', 'No tienes permiso para invitar con ese rol')
  @ApiError(404, 'No existe o el usuario no es miembro.', 'Cliente no encontrado')
  @ApiError(409, 'Ya es miembro o ya hay una invitacion pendiente.', 'Ya hay una invitacion pendiente para ese email')
  @ApiValidationError('Email invalido o rol no permitido (`owner` nunca se puede invitar).')
  createInvitation(@Auth() ctx: AuthContext, @Param('organization_id', uuidPipe) orgId: string, @Body() dto: CreateInvitationDto) {
    return this.invitations.create(ctx.user, orgId, dto.email, dto.role);
  }

  @Get()
  @ApiOperation({
    summary: 'Listar invitaciones pendientes',
    description: 'Invitaciones pendientes y vigentes del cliente. Requiere `owner` o `admin`. Nunca incluye tokens ni enlaces.',
  })
  @ApiParam(ORG_ID)
  @ApiResponse({ status: 200, type: InvitationListDto, description: 'Pendientes, mas recientes primero.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', 'Solo owner o admin pueden modificar este cliente')
  @ApiError(404, 'No existe o el usuario no es miembro.', 'Cliente no encontrado')
  async listInvitations(@Auth() ctx: AuthContext, @Param('organization_id', uuidPipe) orgId: string): Promise<InvitationListDto> {
    return { items: await this.invitations.list(ctx.user.id, orgId) };
  }

  @Delete(':invitation_id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Revocar una invitacion',
    description: 'Revoca una invitacion pendiente: su enlace deja de funcionar. Requiere `owner` o `admin` (un admin no revoca invitaciones de rol `admin`).',
  })
  @ApiParam(ORG_ID)
  @ApiParam(INV_ID)
  @ApiResponse({ status: 204, description: 'Invitacion revocada.' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'Rol insuficiente.', 'No tienes permiso para revocar esta invitacion')
  @ApiError(404, 'No existe, no es pendiente o el usuario no es miembro.', 'Invitacion no encontrada')
  @ApiError(422, 'Id invalido.', INVALID_UUID)
  async revokeInvitation(
    @Auth() ctx: AuthContext,
    @Param('organization_id', uuidPipe) orgId: string,
    @Param('invitation_id', uuidPipe) invId: string,
  ): Promise<void> {
    await this.invitations.revoke(ctx.user.id, orgId, invId);
  }
}

@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get(':token')
  @UseGuards(RateLimitGuard)
  @RateLimit('invitation-preview')
  @ApiOperation({
    summary: 'Vista previa de una invitacion (publico)',
    description:
      'Sin autenticacion. Devuelve solo nombre del cliente, rol y vencimiento. Misma respuesta 404 para un token inexistente, vencido, revocado o ya usado ' +
      '(no filtra informacion). Tiene rate limit por IP.',
  })
  @ApiParam(TOKEN)
  @ApiResponse({ status: 200, type: InvitationPreviewDto, description: 'Datos minimos de la invitacion.' })
  @ApiError(404, 'Token inexistente, vencido, revocado o ya usado.', 'Invitacion no encontrada')
  @ApiRateLimited()
  previewInvitation(@Param('token') token: string) {
    return this.invitations.preview(token);
  }

  @Post(':token/accept')
  @HttpCode(200)
  @UseGuards(RateLimitGuard, AccessTokenGuard)
  @RateLimit('invitation-accept')
  @ApiOperation({
    summary: 'Aceptar una invitacion',
    description:
      'Requiere sesion. El email de la cuenta debe coincidir con el de la invitacion (403 si no). Crea la membresia con el rol invitado y consume la invitacion ' +
      'en una sola transaccion (un solo uso). Devuelve el cliente al que se unio. Tiene rate limit por IP.',
  })
  @ApiParam(TOKEN)
  @ApiResponse({ status: 200, type: OrganizationDto, description: 'Cliente al que se unio el usuario (con su rol).' })
  @ApiError(401, 'No autenticado.', 'No autenticado')
  @ApiError(403, 'La invitacion es para otra cuenta.', 'Esta invitacion es para otra cuenta')
  @ApiError(404, 'Token inexistente, revocado o ya usado.', 'Invitacion no encontrada')
  @ApiError(409, 'El usuario ya es miembro.', 'Ya eres miembro de este cliente')
  @ApiError(410, 'La invitacion vencio (solo se informa al dueno del email).', 'La invitacion expiro')
  @ApiRateLimited()
  acceptInvitation(@Auth() ctx: AuthContext, @Param('token') token: string) {
    return this.invitations.accept(ctx.user, token);
  }
}
