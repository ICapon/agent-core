import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Role } from '../database/entities';

export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Alta de un cliente (organizacion). */
export class CreateOrganizationDto {
  @ApiProperty({ minLength: 1, maxLength: 200, example: 'Acme Corp', description: 'Nombre del cliente.' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;
}

/** Edicion parcial de un cliente. `archived` archiva (true) o restaura (false). */
export class UpdateOrganizationDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 200, example: 'Acme Corp MX' })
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

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ enum: Role, example: Role.owner, description: 'Rol del usuario autenticado en esta organizacion.' })
  role!: Role;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null })
  archived_at!: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-11-25T10:00:00Z' })
  created_at!: string;
}
