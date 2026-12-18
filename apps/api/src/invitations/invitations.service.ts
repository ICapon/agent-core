import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { Invitation, InvitationStatus, Membership, Organization, Role, User } from '../database/entities';
import { OrganizationDto } from '../organizations/organizations.dto';
import { OrganizationsService } from '../organizations/organizations.service';
import { canInviteWithRole } from '../organizations/role-permissions';
import { CreatedInvitationDto, InvitationDto, InvitationPreviewDto } from './invitations.dto';
import { MAILER, type Mailer } from './mailer';

const TTL_DAYS = 7;
const UNIQUE_VIOLATION = '23505';
const NOT_FOUND = 'Invitacion no encontrada';

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function toDto(i: Invitation): InvitationDto {
  return {
    id: i.id,
    email: i.email,
    role: i.role,
    status: i.status,
    invited_by: i.invitedBy,
    expires_at: i.expiresAt.toISOString(),
    created_at: i.createdAt.toISOString(),
  };
}

/** Invitaciones a una organizacion (KAN-52). El token solo existe en claro al crearla; en BD solo su hash. */
@Injectable()
export class InvitationsService {
  private readonly logger = new Logger('Invitations');

  constructor(
    private readonly ds: DataSource,
    private readonly orgs: OrganizationsService,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private event(name: string, data: Record<string, unknown>) {
    this.logger.log(JSON.stringify({ event: name, ...data })); // nunca incluye token ni enlace
  }

  async create(actor: User, organizationId: string, email: string, role: Role): Promise<CreatedInvitationDto> {
    const membership = await this.orgs.requireMembership(actor.id, organizationId, true);
    if (!canInviteWithRole(membership.role, role)) {
      throw new ForbiddenException('No tienes permiso para invitar con ese rol');
    }
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_DAYS * 86_400_000);
    let saved: Invitation;
    try {
      saved = await this.ds.transaction(async (em) => {
        // una invitacion vencida no debe bloquear una nueva (indice unico de pendientes)
        await em
          .createQueryBuilder()
          .update(Invitation)
          .set({ status: InvitationStatus.expired })
          .where("organization_id = :organizationId AND email = :email AND status = 'pending' AND expires_at <= now()", { organizationId, email })
          .execute();
        const member = await em
          .getRepository(Membership)
          .createQueryBuilder('m')
          .innerJoin(User, 'u', 'u.id = m.user_id')
          .where('m.organization_id = :organizationId AND u.email = :email', { organizationId, email })
          .getCount();
        if (member) throw new ConflictException('Esa persona ya es miembro del cliente');
        return em.getRepository(Invitation).save({
          organizationId,
          email,
          role,
          tokenHash: hashToken(token),
          invitedBy: actor.id,
          status: InvitationStatus.pending,
          expiresAt,
        });
      });
    } catch (err) {
      if (err instanceof QueryFailedError && (err.driverError as { code?: string })?.code === UNIQUE_VIOLATION) {
        throw new ConflictException('Ya hay una invitacion pendiente para ese email');
      }
      throw err;
    }
    const inviteUrl = `${this.config.webBaseUrl}/invite/${token}`;
    this.event('invitation.created', { invitationId: saved.id, organizationId, role, invitedBy: actor.id });
    const org = await this.ds.getRepository(Organization).findOneByOrFail({ id: organizationId });
    // el correo es opcional: un fallo del Mailer no invalida la invitacion (el enlace ya se devuelve)
    await this.mailer
      .sendInvitation({ to: email, organizationName: org.name, role, inviterName: actor.name, inviteUrl, expiresAt })
      .catch((err: unknown) => this.logger.warn(`Mailer fallo: ${(err as Error).message}`));
    return { ...toDto(saved), token, invite_url: inviteUrl };
  }

  async list(actorId: string, organizationId: string): Promise<InvitationDto[]> {
    await this.orgs.requireMembership(actorId, organizationId, true);
    const rows = await this.ds
      .getRepository(Invitation)
      .createQueryBuilder('i')
      .where("i.organization_id = :organizationId AND i.status = 'pending' AND i.expires_at > now()", { organizationId })
      .orderBy('i.created_at', 'DESC')
      .addOrderBy('i.id', 'ASC')
      .getMany();
    return rows.map(toDto);
  }

  async revoke(actorId: string, organizationId: string, invitationId: string): Promise<void> {
    const membership = await this.orgs.requireMembership(actorId, organizationId, true);
    await this.ds.transaction(async (em) => {
      const inv = await em
        .getRepository(Invitation)
        .findOne({ where: { id: invitationId, organizationId }, lock: { mode: 'pessimistic_write' } });
      if (!inv || inv.status !== InvitationStatus.pending) throw new NotFoundException(NOT_FOUND);
      if (!canInviteWithRole(membership.role, inv.role)) {
        throw new ForbiddenException('No tienes permiso para revocar esta invitacion');
      }
      await em.getRepository(Invitation).update(inv.id, { status: InvitationStatus.revoked });
      this.event('invitation.revoked', { invitationId: inv.id, organizationId, revokedBy: actorId });
    });
  }

  /** Busca por hash y confirma en tiempo constante. Null si no existe. */
  private async findByToken(em: EntityManager, token: string, lock = false): Promise<Invitation | null> {
    const hash = hashToken(token);
    const inv = await em.getRepository(Invitation).findOne({ where: { tokenHash: hash }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!inv) return null;
    const a = Buffer.from(inv.tokenHash);
    const b = Buffer.from(hash);
    return a.length === b.length && timingSafeEqual(a, b) ? inv : null;
  }

  /** Vista previa publica. Misma respuesta 404 para inexistente, vencida, revocada o ya usada. */
  async preview(token: string): Promise<InvitationPreviewDto> {
    const inv = await this.findByToken(this.ds.manager, token);
    if (!inv || inv.status !== InvitationStatus.pending || inv.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException(NOT_FOUND);
    }
    const org = await this.ds.getRepository(Organization).findOneByOrFail({ id: inv.organizationId });
    return { organization_name: org.name, role: inv.role, expires_at: inv.expiresAt.toISOString() };
  }

  async accept(user: User, token: string): Promise<OrganizationDto> {
    const organizationId = await this.ds.transaction(async (em) => {
      const inv = await this.findByToken(em, token, true);
      if (!inv || inv.status !== InvitationStatus.pending) throw new NotFoundException(NOT_FOUND);
      if (inv.email !== user.email.toLowerCase()) {
        throw new ForbiddenException('Esta invitacion es para otra cuenta');
      }
      if (inv.expiresAt.getTime() <= Date.now()) throw new GoneException('La invitacion expiro');
      const already = await em.getRepository(Membership).exists({ where: { userId: user.id, organizationId: inv.organizationId } });
      if (already) throw new ConflictException('Ya eres miembro de este cliente');
      await em.getRepository(Membership).save({ userId: user.id, organizationId: inv.organizationId, role: inv.role });
      await em.getRepository(Invitation).update(inv.id, {
        status: InvitationStatus.accepted,
        acceptedBy: user.id,
        acceptedAt: new Date(),
      });
      this.event('invitation.accepted', { invitationId: inv.id, organizationId: inv.organizationId, userId: user.id, role: inv.role });
      return inv.organizationId;
    });
    return this.orgs.get(user.id, organizationId);
  }
}
