import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { Role } from '../database/entities';

export class MemberDto {
  @ApiProperty({ format: 'uuid', example: '9d1c6a52-0b7e-4f0a-8a55-2f4c1f7e9a10' })
  user_id!: string;

  @ApiProperty({ example: 'Ana Lopez' })
  name!: string;

  @ApiProperty({ example: 'ana@example.com' })
  email!: string;

  @ApiProperty({ enum: Role, example: Role.approver })
  role!: Role;

  @ApiProperty({ example: false, description: 'true si el miembro es el usuario autenticado.' })
  is_self!: boolean;

  @ApiProperty({ format: 'date-time', example: '2026-11-25T10:00:00Z', description: 'Fecha de alta de la membresia.' })
  joined_at!: string;
}

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: Role, example: Role.approver, description: 'Nuevo rol del miembro.' })
  @IsEnum(Role)
  role!: Role;
}
