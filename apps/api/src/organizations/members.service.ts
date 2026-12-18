import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Membership, Role } from '../database/entities';
import { MemberDto } from './members.dto';
import { OrganizationsService } from './organizations.service';
import { canAssignRole, canManageRole } from './role-permissions';

const NOT_FOUND = 'Cliente no encontrado';
const MEMBER_NOT_FOUND = 'Miembro no encontrado';

/**
 * Gestion de miembros (KAN-51). Todo cambio corre en una transaccion que bloquea con FOR UPDATE las
 * membresias de la organizacion y revalida actor y objetivo ya bajo bloqueo: asi dos cambios
 * concurrentes se serializan y la organizacion nunca se queda sin `owner`.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly ds: DataSource,
    private readonly orgs: OrganizationsService,
    @InjectRepository(Membership) private readonly memberships: Repository<Membership>,
  ) {}

  async list(actorId: string, organizationId: string): Promise<MemberDto[]> {
    await this.orgs.requireMembership(actorId, organizationId);
    const rows = await this.memberships
      .createQueryBuilder('m')
      .innerJoin('m.user', 'u')
      .select(['m.user_id AS user_id', 'u.name AS name', 'u.email AS email', 'm.role AS role', 'm.created_at AS joined_at'])
      .where('m.organization_id = :organizationId', { organizationId })
      .orderBy('m.created_at', 'ASC')
      .addOrderBy('m.id', 'ASC')
      .getRawMany<{ user_id: string; name: string; email: string; role: Role; joined_at: Date }>();
    return rows.map((r) => ({ ...r, is_self: r.user_id === actorId, joined_at: new Date(r.joined_at).toISOString() }));
  }

  async changeRole(actorId: string, organizationId: string, targetUserId: string, newRole: Role): Promise<MemberDto> {
    await this.ds.transaction(async (em) => {
      const { actor, target, owners } = await this.lockAndLoad(em, actorId, organizationId, targetUserId);
      if (!canAssignRole(actor.role, target.role, newRole, actorId === targetUserId)) {
        throw new ForbiddenException('No tienes permiso para asignar ese rol a este miembro');
      }
      if (target.role === newRole) return;
      if (target.role === Role.owner && owners === 1) {
        throw new ConflictException('La organizacion debe conservar al menos un owner');
      }
      await em.getRepository(Membership).update(target.id, { role: newRole });
    });
    return this.getMember(actorId, organizationId, targetUserId);
  }

  /** Quita a un miembro, o permite salir cuando `targetUserId` es el propio actor. */
  async remove(actorId: string, organizationId: string, targetUserId: string): Promise<void> {
    await this.ds.transaction(async (em) => {
      const { actor, target, owners } = await this.lockAndLoad(em, actorId, organizationId, targetUserId);
      const isSelf = actorId === targetUserId;
      if (!isSelf && !canManageRole(actor.role, target.role)) {
        throw new ForbiddenException('No tienes permiso para quitar a este miembro');
      }
      if (target.role === Role.owner && owners === 1) {
        throw new ConflictException('La organizacion debe conservar al menos un owner');
      }
      await em.getRepository(Membership).delete(target.id);
    });
  }

  private async getMember(actorId: string, organizationId: string, userId: string): Promise<MemberDto> {
    const member = (await this.list(actorId, organizationId)).find((m) => m.user_id === userId);
    if (!member) throw new NotFoundException(MEMBER_NOT_FOUND);
    return member;
  }

  /**
   * Bloquea todas las membresias de la organizacion (orden estable por id: sin deadlocks entre
   * transacciones concurrentes) y devuelve actor, objetivo y numero de owners ya bajo bloqueo.
   */
  private async lockAndLoad(em: EntityManager, actorId: string, organizationId: string, targetUserId: string) {
    const all = await em.getRepository(Membership).find({
      where: { organizationId },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const actor = all.find((m) => m.userId === actorId);
    if (!actor) throw new NotFoundException(NOT_FOUND); // no es miembro: no revela la organizacion
    const target = all.find((m) => m.userId === targetUserId);
    if (!target) {
      // Un miembro de rango bajo no debe poder sondear quien pertenece; un 404 uniforme basta.
      throw new NotFoundException(MEMBER_NOT_FOUND);
    }
    return { actor, target, owners: all.filter((m) => m.role === Role.owner).length };
  }
}
