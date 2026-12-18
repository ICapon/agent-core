import { ApiProperty } from '@nestjs/swagger';
import { ConnectionStatus, OrgType, Platform, Role } from '../../database/entities/enums';
import { BranchMenuDto } from '../../menu/menu.dto';

const TENANT_ID = '0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11';

/** Tenant (organizacion). */
export class TenantDto {
  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Id del tenant.' })
  id!: string;

  @ApiProperty({ example: 'Taqueria El Sol', description: 'Nombre del tenant.' })
  name!: string;

  @ApiProperty({ enum: OrgType, enumName: 'OrgType', example: OrgType.restaurant, description: 'Tipo de tenant.' })
  type!: OrgType;

  @ApiProperty({ format: 'date-time', example: '2026-01-15T10:30:00.000Z', description: 'Fecha de alta (ISO 8601).' })
  created_at!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null, description: 'Fecha de archivado; null si esta activo.' })
  archived_at!: string | null;
}

/** Cliente (organizacion) al que pertenece un usuario, con su rol y conteos. */
export class UserOrganizationDto {
  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Id del cliente (tenant).' })
  id!: string;

  @ApiProperty({ example: 'Taqueria El Sol' })
  name!: string;

  @ApiProperty({ enum: OrgType, enumName: 'OrgType', example: OrgType.restaurant })
  type!: OrgType;

  @ApiProperty({ enum: Role, enumName: 'Role', example: Role.owner, description: 'Rol del usuario en el cliente.' })
  role!: Role;

  @ApiProperty({ example: 2, description: 'Restaurantes activos (no archivados).' })
  restaurant_count!: number;

  @ApiProperty({ example: 5, description: 'Sucursales de los restaurantes activos.' })
  branch_count!: number;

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

/** Restaurante (marca) de un tenant. */
export class RestaurantDto {
  @ApiProperty({ format: 'uuid', example: '5d0c7c0e-8f3a-4b1f-b0a1-2c9a7e4d1f22', description: 'Id del restaurante.' })
  id!: string;

  @ApiProperty({ format: 'uuid', example: TENANT_ID, description: 'Tenant propietario.' })
  tenant_id!: string;

  @ApiProperty({ example: 'Taqueria El Sol', description: 'Nombre de la marca.' })
  name!: string;

  @ApiProperty({ example: 'MXN', description: 'Moneda ISO 4217.' })
  currency!: string;

  @ApiProperty({ example: 'America/Mexico_City', description: 'Zona horaria IANA.' })
  timezone!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null, description: 'Fecha de archivado; null si esta activo.' })
  archived_at!: string | null;
}

/** Sucursal de un restaurante. */
export class BranchDto {
  @ApiProperty({ format: 'uuid', example: '9c4e1b7a-2d58-4e0f-a3c6-8b1d5f7e2a33' })
  id!: string;

  @ApiProperty({ format: 'uuid', example: '5d0c7c0e-8f3a-4b1f-b0a1-2c9a7e4d1f22', description: 'Restaurante al que pertenece.' })
  restaurant_id!: string;

  @ApiProperty({ example: 'Centro' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Av. Juarez 100, CDMX' })
  address!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true, example: { mon: [{ open: '09:00', close: '22:00' }] }, description: 'Horario semanal.' })
  hours!: Record<string, unknown>;
}

/** Restaurante con sus sucursales. */
export class RestaurantDetailDto extends RestaurantDto {
  @ApiProperty({ format: 'date-time', example: '2026-01-15T10:30:00.000Z' })
  created_at!: string;

  @ApiProperty({ type: [BranchDto], description: 'Sucursales ordenadas por fecha de alta.' })
  branches!: BranchDto[];
}

/** Lista de restaurantes de un tenant. */
export class RestaurantListDto {
  @ApiProperty({ type: [RestaurantDto], description: 'Restaurantes ordenados por fecha de alta.' })
  items!: RestaurantDto[];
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

/** Estado de conexion de una sucursal con una plataforma de delivery. Nunca incluye credenciales ni tokens. */
export class PlatformConnectionDto {
  @ApiProperty({ format: 'uuid', example: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', description: 'Id de la sucursal.' })
  branch_id!: string;

  @ApiProperty({ enum: Platform, enumName: 'Platform', example: Platform.uber_eats })
  platform!: Platform;

  @ApiProperty({ enum: ConnectionStatus, enumName: 'ConnectionStatus', example: ConnectionStatus.connected })
  status!: ConnectionStatus;

  @ApiProperty({ type: String, nullable: true, example: 'store-1', description: 'Id de la tienda en la plataforma; null si aun no se elige.' })
  external_store_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: '2026-11-26T15:00:00.000Z' })
  connected_at!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null, description: 'Ultima sincronizacion con la plataforma.' })
  last_sync_at!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null, description: 'Ultimo error saneado (nunca contiene tokens).' })
  last_error!: string | null;
}

/** Conexiones con plataformas de las sucursales de un restaurante. */
export class PlatformConnectionListDto {
  @ApiProperty({
    type: [PlatformConnectionDto],
    description: 'Una fila por sucursal y plataforma con cuenta registrada. Lo que no aparece esta desconectado.',
    example: [
      {
        branch_id: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', platform: 'uber_eats', status: 'connected',
        external_store_id: 'store-1', connected_at: '2026-11-26T15:00:00.000Z', last_sync_at: null, last_error: null,
      },
    ],
  })
  items!: PlatformConnectionDto[];
}

/** Menu vigente de una sucursal en una plataforma (snapshot del modelo canonico). */
export class BranchMenuEntryDto extends BranchMenuDto {
  @ApiProperty({ format: 'uuid', example: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', description: 'Id de la sucursal.' })
  branch_id!: string;
}

/** Menus vigentes de las sucursales de un restaurante. */
export class RestaurantMenuDto {
  @ApiProperty({
    type: [BranchMenuEntryDto],
    description: 'Un menu por sucursal y plataforma ya sincronizada. Lo que no aparece aun no tiene menu leido.',
  })
  items!: BranchMenuEntryDto[];
}
