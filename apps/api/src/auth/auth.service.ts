import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { Membership, Organization, RefreshToken, Role, User } from '../database/entities';
import { PasswordService } from './password.service';
import { TokenError, TokenService } from './token.service';

export interface SessionTokens {
  access: string;
  refresh: string;
}

export interface Session {
  user: User;
  tokens: SessionTokens;
}

type RefreshOutcome = { kind: 'ok'; session: Session } | { kind: 'invalid' } | { kind: 'reuse'; userId: string };

const UNIQUE_VIOLATION = '23505';
/** Un refresh token recien rotado (carrera legitima: pestañas/recargas) no cuenta como robo dentro de esta ventana. */
const REUSE_GRACE_MS = 10_000;

const emailTaken = () => new ConflictException('El email ya esta registrado');
const invalidCredentials = () => new UnauthorizedException('Credenciales invalidas');
const invalidRefresh = () => new UnauthorizedException('Refresh token invalido');

/** Logica de autenticacion y sesiones. No conoce HTTP (cookies/requests): eso vive en el controller. */
@Injectable()
export class AuthService {
  constructor(
    private readonly ds: DataSource,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  /** Crea usuario + tenant (organizacion) + membership owner y abre sesion. El email ya llega normalizado. */
  async register(name: string, email: string, password: string): Promise<Session> {
    const passwordHash = await this.passwords.hash(password);
    let user: User;
    try {
      user = await this.ds.transaction(async (m) => {
        if (await m.exists(User, { where: { email } })) throw emailTaken();
        const created = await m.save(m.create(User, { email, name, passwordHash }));
        await this.createTenant(m, created);
        return created;
      });
    } catch (err) {
      if (err instanceof QueryFailedError && (err.driverError as { code?: string })?.code === UNIQUE_VIOLATION) {
        throw emailTaken();
      }
      throw err;
    }
    return { user, tokens: await this.startSession(this.ds.manager, user) };
  }

  async login(email: string, password: string): Promise<Session> {
    const user = await this.ds.manager.findOne(User, { where: { email } });
    if (!user) {
      await this.passwords.verifyDummy(password); // iguala tiempos: no revelar si el email existe
      throw invalidCredentials();
    }
    if (!(await this.passwords.verify(password, user.passwordHash)) || !user.isActive) throw invalidCredentials();
    if (this.passwords.needsRehash(user.passwordHash)) {
      user.passwordHash = await this.passwords.hash(password);
      await this.ds.manager.update(User, user.id, { passwordHash: user.passwordHash });
    }
    return { user, tokens: await this.startSession(this.ds.manager, user) };
  }

  /** Rota el refresh token. Reusar uno ya rotado revoca todas las sesiones del usuario. */
  async refresh(token: string | undefined): Promise<Session> {
    if (!token) throw invalidRefresh();
    let jti: string;
    try {
      jti = (await this.tokens.verify(token, 'refresh')).jti;
    } catch (err) {
      if (err instanceof TokenError) throw invalidRefresh();
      throw err;
    }
    const outcome = await this.ds.transaction<RefreshOutcome>(async (m) => {
      const row = await m.findOne(RefreshToken, { where: { id: jti }, lock: { mode: 'pessimistic_write' } });
      if (!row || row.expiresAt.getTime() <= Date.now()) return { kind: 'invalid' };
      if (row.revokedAt) {
        return Date.now() - row.revokedAt.getTime() <= REUSE_GRACE_MS
          ? { kind: 'invalid' }
          : { kind: 'reuse', userId: row.userId };
      }
      const user = await m.findOne(User, { where: { id: row.userId } });
      if (!user || !user.isActive) return { kind: 'invalid' };
      await m.update(RefreshToken, row.id, { revokedAt: new Date() });
      return { kind: 'ok', session: { user, tokens: await this.startSession(m, user) } };
    });
    if (outcome.kind === 'reuse') {
      // Posible robo: se revoca fuera de la transaccion para que el commit no se pierda por el 401.
      await this.revokeAll(outcome.userId);
      throw invalidRefresh();
    }
    if (outcome.kind === 'invalid') throw invalidRefresh();
    return outcome.session;
  }

  /** Idempotente: un token ausente o invalido se ignora. */
  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    try {
      const { jti } = await this.tokens.verify(token, 'refresh');
      await this.ds.manager
        .createQueryBuilder()
        .update(RefreshToken)
        .set({ revokedAt: new Date() })
        .where('id = :jti AND revoked_at IS NULL', { jti })
        .execute();
    } catch (err) {
      if (!(err instanceof TokenError)) throw err;
    }
  }

  /** Usuario activo por id (para el guard de access token). */
  async findActiveUser(userId: string): Promise<User | null> {
    const user = await this.ds.manager.findOne(User, { where: { id: userId } });
    return user?.isActive ? user : null;
  }

  private async createTenant(m: EntityManager, user: User): Promise<Organization> {
    const org = await m.save(m.create(Organization, { name: user.name || user.email }));
    await m.save(m.create(Membership, { userId: user.id, organizationId: org.id, role: Role.owner }));
    return org;
  }

  /** Tenant del usuario: su membership mas antigua (se repara creando el tenant si faltara). */
  private async resolveTenantId(m: EntityManager, user: User): Promise<string> {
    const membership = await m.findOne(Membership, { where: { userId: user.id }, order: { createdAt: 'ASC' } });
    return membership ? membership.organizationId : (await this.createTenant(m, user)).id;
  }

  private async startSession(m: EntityManager, user: User): Promise<SessionTokens> {
    const tenantId = await this.resolveTenantId(m, user);
    const refresh = await this.tokens.issueRefresh(user.id, tenantId);
    await m.insert(RefreshToken, { id: refresh.jti, userId: user.id, expiresAt: refresh.expiresAt });
    const access = await this.tokens.issueAccess(user.id, tenantId);
    return { access: access.token, refresh: refresh.token };
  }

  private async revokeAll(userId: string): Promise<void> {
    await this.ds.manager
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ revokedAt: new Date() })
      .where('user_id = :userId AND revoked_at IS NULL', { userId })
      .execute();
  }
}
