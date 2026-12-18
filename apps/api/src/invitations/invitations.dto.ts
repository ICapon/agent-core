import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, MaxLength } from 'class-validator';
import { InvitationStatus, Role } from '../database/entities';
import { OrganizationDto } from '../organizations/organizations.dto';

export const INVITABLE_ROLES = [Role.admin, Role.approver, Role.proposer, Role.viewer] as const;

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class CreateInvitationDto {
  @ApiProperty({ example: 'carla@example.com', maxLength: 320, description: 'Email del invitado (se normaliza a minusculas). No hace falta que ya tenga cuenta.' })
  @Transform(lower)
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({ enum: INVITABLE_ROLES, example: Role.approver, description: 'Rol que recibira. Nunca `owner`. Solo un owner puede invitar como `admin`.' })
  @IsIn(INVITABLE_ROLES)
  role!: Role;
}

export class InvitationDto {
  @ApiProperty({ format: 'uuid', example: '0c8e5f2a-3b1d-4e6f-9a7c-5d4b3a2f1e00' })
  id!: string;

  @ApiProperty({ example: 'carla@example.com' })
  email!: string;

  @ApiProperty({ enum: Role, example: Role.approver })
  role!: Role;

  @ApiProperty({ enum: InvitationStatus, example: InvitationStatus.pending })
  status!: InvitationStatus;

  @ApiProperty({ format: 'uuid', example: '9d1c6a52-0b7e-4f0a-8a55-2f4c1f7e9a10', description: 'Usuario que invito.' })
  invited_by!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-03T10:00:00Z' })
  expires_at!: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-26T10:00:00Z' })
  created_at!: string;
}

export class CreatedInvitationDto extends InvitationDto {
  @ApiPropertyOptional({ description: 'Token en claro. Solo se devuelve al crear; no se puede recuperar despues.', example: 'x3Zr0Qm1wE9n8Yb4tK7uJc2VfLhP6sAdGoIeNyBqXzU' })
  token!: string;

  @ApiProperty({ example: 'http://localhost:3000/invite/x3Zr0Qm1wE9n8Yb4tK7uJc2VfLhP6sAdGoIeNyBqXzU', description: 'Enlace para compartir con el invitado. Solo se devuelve al crear.' })
  invite_url!: string;
}

export class InvitationListDto {
  @ApiProperty({ type: [InvitationDto] })
  items!: InvitationDto[];
}

export class InvitationPreviewDto {
  @ApiProperty({ example: 'Grupo Sabor' })
  organization_name!: string;

  @ApiProperty({ enum: Role, example: Role.approver })
  role!: Role;

  @ApiProperty({ format: 'date-time', example: '2026-12-03T10:00:00Z' })
  expires_at!: string;
}

export { OrganizationDto };
