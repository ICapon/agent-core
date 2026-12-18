import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { MenuVersion, Membership, Organization, PlatformAccount, Restaurant, User } from '../database/entities';
import { menuVersionToDto } from '../menu/menu.service';
import type { BranchMenuEntryDto, MembershipDto, PlatformConnectionDto, RestaurantDetailDto, RestaurantDto, TenantDto, UserOrganizationDto } from './dto/internal.dto';

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** Consultas de negocio que necesita el agente. Solo lectura. */
@Injectable()
export class InternalService {
  constructor(private readonly ds: DataSource) {}

  async getTenant(tenantId: string): Promise<TenantDto> {
    const org = await this.ds.getRepository(Organization).findOne({ where: { id: tenantId } });
    if (!org) throw new NotFoundException('Tenant no encontrado');
    return { id: org.id, name: org.name, type: org.type, created_at: org.createdAt.toISOString(), archived_at: iso(org.archivedAt) };
  }

  /** Clientes (organizaciones) del usuario, con rol y conteos de activos. Oculta archivados por defecto. */
  async listUserOrganizations(userId: string, includeArchived = false): Promise<UserOrganizationDto[]> {
    if (!(await this.ds.getRepository(User).exists({ where: { id: userId } }))) {
      throw new NotFoundException('Usuario no encontrado');
    }
    const qb = this.ds
      .getRepository(Organization)
      .createQueryBuilder('o')
      .innerJoin(Membership, 'm', 'm.organization_id = o.id AND m.user_id = :userId', { userId })
      .select(['o.id AS id', 'o.name AS name', 'o.type AS type', 'm.role AS role'])
      .addSelect('o.archived_at', 'archived_at')
      .addSelect('o.created_at', 'created_at')
      .addSelect(
        `(SELECT count(*) FROM restaurants r WHERE r.organization_id = o.id AND r.archived_at IS NULL)::int`,
        'restaurant_count',
      )
      .addSelect(
        `(SELECT count(*) FROM branches b JOIN restaurants r ON r.id = b.restaurant_id
           WHERE r.organization_id = o.id AND r.archived_at IS NULL)::int`,
        'branch_count',
      )
      .orderBy('o.created_at', 'ASC')
      .addOrderBy('o.id', 'ASC');
    if (!includeArchived) qb.andWhere('o.archived_at IS NULL');
    const rows = await qb.getRawMany<
      Omit<UserOrganizationDto, 'archived_at' | 'created_at'> & { archived_at: Date | null; created_at: Date }
    >();
    return rows.map((r) => ({ ...r, archived_at: iso(r.archived_at), created_at: new Date(r.created_at).toISOString() }));
  }

  async listRestaurants(tenantId: string, includeArchived = false): Promise<RestaurantDto[]> {
    await this.getTenant(tenantId);
    const rows = await this.ds.getRepository(Restaurant).find({
      where: { organizationId: tenantId, ...(includeArchived ? {} : { archivedAt: IsNull() }) },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map((r) => ({
      id: r.id,
      tenant_id: r.organizationId,
      name: r.name,
      currency: r.currency,
      timezone: r.timezone,
      archived_at: iso(r.archivedAt),
    }));
  }

  /** Restaurante con sucursales. 404 si no existe o pertenece a otro tenant (aislamiento). */
  async getRestaurant(tenantId: string, restaurantId: string): Promise<RestaurantDetailDto> {
    const r = await this.ds
      .getRepository(Restaurant)
      .findOne({ where: { id: restaurantId, organizationId: tenantId }, relations: { branches: true } });
    if (!r) throw new NotFoundException('Restaurante no encontrado');
    return {
      id: r.id,
      tenant_id: r.organizationId,
      name: r.name,
      currency: r.currency,
      timezone: r.timezone,
      archived_at: iso(r.archivedAt),
      created_at: r.createdAt.toISOString(),
      branches: (r.branches ?? [])
        .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime() || x.id.localeCompare(y.id))
        .map((b) => ({ id: b.id, restaurant_id: b.restaurantId, name: b.name, address: b.address, hours: b.hours })),
    };
  }

  /**
   * Estado de conexion con plataformas de las sucursales del restaurante. Solo metadatos: selecciona columnas
   * explicitas y nunca `credentials_encrypted`. 404 si el restaurante no existe o es de otro tenant.
   */
  async listPlatformConnections(tenantId: string, restaurantId: string): Promise<PlatformConnectionDto[]> {
    if (!(await this.ds.getRepository(Restaurant).exists({ where: { id: restaurantId, organizationId: tenantId } }))) {
      throw new NotFoundException('Restaurante no encontrado');
    }
    const rows = await this.ds
      .getRepository(PlatformAccount)
      .createQueryBuilder('a')
      .innerJoin('a.branch', 'b')
      .select(['a.id', 'a.branchId', 'a.platform', 'a.status', 'a.externalStoreId', 'a.connectedAt', 'a.lastSyncAt', 'a.lastError'])
      .where('b.restaurant_id = :restaurantId', { restaurantId })
      .orderBy('b.created_at', 'ASC')
      .addOrderBy('b.id', 'ASC')
      .addOrderBy('a.platform', 'ASC')
      .getMany();
    return rows.map((a) => ({
      branch_id: a.branchId,
      platform: a.platform,
      status: a.status,
      external_store_id: a.externalStoreId,
      connected_at: iso(a.connectedAt),
      last_sync_at: iso(a.lastSyncAt),
      last_error: a.lastError,
    }));
  }

  /** 404 si el restaurante no existe o es de otro tenant. */
  async assertRestaurant(tenantId: string, restaurantId: string): Promise<void> {
    if (!(await this.ds.getRepository(Restaurant).exists({ where: { id: restaurantId, organizationId: tenantId } }))) {
      throw new NotFoundException('Restaurante no encontrado');
    }
  }

  /**
   * Ultimo snapshot de menu por sucursal y plataforma del restaurante (solo lectura). `branchId` limita a una sucursal.
   * 404 si el restaurante no existe o es de otro tenant (aislamiento).
   */
  async getRestaurantMenu(tenantId: string, restaurantId: string, branchId?: string): Promise<BranchMenuEntryDto[]> {
    if (!(await this.ds.getRepository(Restaurant).exists({ where: { id: restaurantId, organizationId: tenantId } }))) {
      throw new NotFoundException('Restaurante no encontrado');
    }
    const qb = this.ds
      .getRepository(MenuVersion)
      .createQueryBuilder('v')
      .innerJoin('v.branch', 'b')
      .where('v.restaurant_id = :restaurantId AND b.restaurant_id = :restaurantId', { restaurantId })
      .andWhere('v.branch_id IS NOT NULL')
      .andWhere(
        `v.number = (SELECT max(n.number) FROM menu_versions n WHERE n.branch_id = v.branch_id AND n.platform = v.platform)`,
      )
      .orderBy('b.created_at', 'ASC')
      .addOrderBy('b.id', 'ASC')
      .addOrderBy('v.platform', 'ASC');
    if (branchId) qb.andWhere('v.branch_id = :branchId', { branchId });
    const rows = await qb.getMany();
    return rows.map((v) => ({ branch_id: v.branchId as string, ...menuVersionToDto(v) }));
  }

  /** Con `tenantId` busca esa pertenencia; sin el, la mas antigua del usuario. */
  async getMembership(userId: string, tenantId?: string): Promise<MembershipDto> {
    const row = await this.ds.getRepository(Membership).findOne({
      where: tenantId ? { userId, organizationId: tenantId } : { userId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    if (!row) throw new NotFoundException('El usuario no tiene membresia');
    return { user_id: row.userId, tenant_id: row.organizationId, role: row.role };
  }
}
