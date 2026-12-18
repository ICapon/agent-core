import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { OrgType, Role } from '../database/entities';

export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Alta de un cliente (organizacion). */
export class CreateOrganizationDto {
  @ApiProperty({ minLength: 1, maxLength: 200, example: 'Grupo Sabor', description: 'Nombre del cliente.' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;
}

/** Edicion parcial de un cliente. `archived` archiva (true) o restaura (false). */
export class UpdateOrganizationDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 200, example: 'Grupo Sabor MX' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ example: true, description: 'true archiva el cliente (y deja de listarse); false lo restaura.' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class OrganizationDto {
  @ApiProperty({ format: 'uuid', example: '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60' })
  id!: string;

  @ApiProperty({ example: 'Grupo Sabor' })
  name!: string;

  @ApiProperty({
    enum: OrgType,
    example: OrgType.agency,
    description: 'Modo del cliente. `agency` lo asigna el backend al crear la 2a organizacion del usuario; el front lo usa para el modo agencia.',
  })
  type!: OrgType;

  @ApiProperty({ enum: Role, example: Role.owner, description: 'Rol del usuario autenticado en esta organizacion.' })
  role!: Role;

  @ApiProperty({ example: 2, description: 'Restaurantes activos (no archivados).' })
  restaurant_count!: number;

  @ApiProperty({ example: 5, description: 'Sucursales de los restaurantes activos.' })
  branch_count!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null })
  archived_at!: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-11-25T10:00:00Z' })
  created_at!: string;
}
