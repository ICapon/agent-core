import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Membership, Organization, Role } from '../database/entities';
import { applyAgencyRule } from './agency-rule';
import { OrganizationDto, UpdateOrganizationDto } from './organizations.dto';

const WRITERS: Role[] = [Role.owner, Role.admin];

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(Organization) private readonly orgs: Repository<Organization>,
    @InjectRepository(Membership) private readonly memberships: Repository<Membership>,
  ) {}

  /**
   * Membership del usuario en la organizacion. 404 si no es miembro (no revela que existe);
   * 403 si `write` y el rol no es owner/admin.
   */
  async requireMembership(userId: string, organizationId: string, write = false): Promise<Membership> {
    const m = await this.memberships.findOne({ where: { userId, organizationId } });
    if (!m) throw new NotFoundException('Cliente no encontrado');
    if (write && !WRITERS.includes(m.role)) {
      throw new ForbiddenException('Solo owner o admin pueden modificar este cliente');
    }
    return m;
  }

  private async list(userId: string, orgId?: string, includeArchived = false): Promise<OrganizationDto[]> {
    const qb = this.orgs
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
      .orderBy('o.created_at', 'ASC');
    if (orgId) qb.andWhere('o.id = :orgId', { orgId });
    if (!includeArchived) qb.andWhere('o.archived_at IS NULL');
    const rows = await qb.getRawMany<{
      id: string; name: string; type: OrganizationDto['type']; role: Role;
      archived_at: Date | null; created_at: Date; restaurant_count: number; branch_count: number;
    }>();
    return rows.map((r) => ({
      ...r,
      archived_at: r.archived_at ? new Date(r.archived_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
    }));
  }

  listForUser(userId: string, includeArchived = false) {
    return this.list(userId, undefined, includeArchived);
  }

  async get(userId: string, id: string): Promise<OrganizationDto> {
    await this.requireMembership(userId, id);
    const [org] = await this.list(userId, id, true);
    return org;
  }

  /** Crea el cliente y deja al usuario como owner. Si es la 2a organizacion del usuario, nace como `agency`. */
  async create(userId: string, name: string): Promise<OrganizationDto> {
    const org = await this.orgs.manager.transaction(async (em) => {
      const o = await em.getRepository(Organization).save({ name, settings: {} });
      await em.getRepository(Membership).save({ userId, organizationId: o.id, role: Role.owner });
      await applyAgencyRule(em, userId, o.id);
      return o;
    });
    return this.get(userId, org.id);
  }

  async update(userId: string, id: string, dto: UpdateOrganizationDto): Promise<OrganizationDto> {
    await this.requireMembership(userId, id, true);
    const patch: { name?: string; archivedAt?: Date | null } = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.archived !== undefined) patch.archivedAt = dto.archived ? new Date() : null;
    if (Object.keys(patch).length) await this.orgs.update(id, patch);
    return this.get(userId, id);
  }
}
