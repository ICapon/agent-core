import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Membership, Organization, User } from '../database/entities';
import type { MembershipDto, TenantDto, UserOrganizationDto } from './dto/internal.dto';

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** Consultas de tenencia que necesita el agente. Solo lectura. */
@Injectable()
export class InternalService {
  constructor(private readonly ds: DataSource) {}

  async getTenant(tenantId: string): Promise<TenantDto> {
    const org = await this.ds.getRepository(Organization).findOne({ where: { id: tenantId } });
    if (!org) throw new NotFoundException('Tenant no encontrado');
    return { id: org.id, name: org.name, created_at: org.createdAt.toISOString(), archived_at: iso(org.archivedAt) };
  }

  /** Clientes (organizaciones) del usuario, con su rol. Oculta archivados por defecto. */
  async listUserOrganizations(userId: string, includeArchived = false): Promise<UserOrganizationDto[]> {
    if (!(await this.ds.getRepository(User).exists({ where: { id: userId } }))) {
      throw new NotFoundException('Usuario no encontrado');
    }
    const qb = this.ds
      .getRepository(Organization)
      .createQueryBuilder('o')
      .innerJoin(Membership, 'm', 'm.organization_id = o.id AND m.user_id = :userId', { userId })
      .select(['o.id AS id', 'o.name AS name', 'm.role AS role'])
      .addSelect('o.archived_at', 'archived_at')
      .addSelect('o.created_at', 'created_at')
      .orderBy('o.created_at', 'ASC')
      .addOrderBy('o.id', 'ASC');
    if (!includeArchived) qb.andWhere('o.archived_at IS NULL');
    const rows = await qb.getRawMany<
      Omit<UserOrganizationDto, 'archived_at' | 'created_at'> & { archived_at: Date | null; created_at: Date }
    >();
    return rows.map((r) => ({ ...r, archived_at: iso(r.archived_at), created_at: new Date(r.created_at).toISOString() }));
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
