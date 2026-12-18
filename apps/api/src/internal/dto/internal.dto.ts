import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../database/entities/enums';

const TENANT_ID = '0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11';

/** Tenant (organizacion). */
export class TenantDto {
  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Id del tenant.' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp', description: 'Nombre del tenant.' })
  name!: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-15T10:30:00.000Z', description: 'Fecha de alta (ISO 8601).' })
  created_at!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null, description: 'Fecha de archivado; null si esta activo.' })
  archived_at!: string | null;
}

/** Cliente (organizacion) al que pertenece un usuario, con su rol y conteos. */
export class UserOrganizationDto {
  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Id del cliente (tenant).' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ enum: Role, enumName: 'Role', example: Role.owner, description: 'Rol del usuario en el cliente.' })
  role!: Role;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null })
  archived_at!: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-01-15T10:30:00.000Z' })
  created_at!: string;
}

/** Clientes de un usuario. */
export class UserOrganizationListDto {
  @ApiProperty({ type: [UserOrganizationDto], description: 'Clientes ordenados por fecha de alta.' })
  items!: UserOrganizationDto[];
}

/** Pertenencia de un usuario a un tenant, con su rol. */
export class MembershipDto {
  @ApiProperty({ format: 'uuid', example: '7a1e9c34-52de-4f60-8a0b-3d8f2b6c4e55', description: 'Id del usuario.' })
  user_id!: string;

  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Id del tenant.' })
  tenant_id!: string;

  @ApiProperty({ enum: Role, enumName: 'Role', example: Role.owner, description: 'Rol del usuario en el tenant.' })
  role!: Role;
}
