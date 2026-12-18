import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/configuration';

export type TokenType = 'access' | 'refresh';

/**
 * Claims del JWT (HS256, secreto AGENT_CORE_JWT_SECRET compartido con el agente):
 *   sub        UUID del usuario
 *   tenant_id  UUID del tenant (organizacion)  -> lo exige apps/agent/src/agent_core/core/security.py
 *   jti        id del token (en refresh = refresh_tokens.id)
 *   type       "access" | "refresh"
 *   iat, exp   emision / expiracion
 */
export interface TokenPayload {
  sub: string;
  tenant_id: string;
  jti: string;
  type: TokenType;
  iat: number;
  exp: number;
}

export class TokenError extends Error {}

export interface IssuedToken {
  token: string;
  jti: string;
  expiresAt: Date;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  issueAccess(userId: string, tenantId: string): Promise<IssuedToken> {
    return this.issue('access', userId, tenantId, this.config.jwt.accessTtlMinutes * 60);
  }

  /**
   * Access token con TTL corto (por defecto 5 min) para canales server-side (p. ej. Telegram -> agente): se emite
   * por turno y nunca se entrega a un cliente. Mismo formato que `issueAccess` (el agente lo valida igual).
   */
  issueShortLivedAccess(userId: string, tenantId: string, ttlSeconds = 300): Promise<IssuedToken> {
    return this.issue('access', userId, tenantId, Math.max(30, Math.min(ttlSeconds, this.config.jwt.accessTtlMinutes * 60)));
  }

  issueRefresh(userId: string, tenantId: string): Promise<IssuedToken> {
    return this.issue('refresh', userId, tenantId, this.config.jwt.refreshTtlDays * 86400);
  }

  /** Verifica firma, expiracion y tipo. Lanza TokenError si algo falla. */
  async verify(token: string, expected: TokenType): Promise<TokenPayload> {
    let payload: Partial<TokenPayload>;
    try {
      payload = await this.jwt.verifyAsync<Partial<TokenPayload>>(token, {
        secret: this.config.jwt.secret,
        algorithms: [this.config.jwt.algorithm],
      });
    } catch (err) {
      throw new TokenError(err instanceof Error ? err.message : 'token invalido');
    }
    if (!payload.sub || !payload.tenant_id || !payload.jti || payload.exp === undefined) {
      throw new TokenError('claims requeridos ausentes');
    }
    if (payload.type !== expected) throw new TokenError('tipo de token incorrecto');
    return payload as TokenPayload;
  }

  private async issue(type: TokenType, userId: string, tenantId: string, ttlSeconds: number): Promise<IssuedToken> {
    const jti = randomUUID();
    const token = await this.jwt.signAsync(
      { sub: userId, tenant_id: tenantId, jti, type },
      { secret: this.config.jwt.secret, algorithm: this.config.jwt.algorithm, expiresIn: ttlSeconds },
    );
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    return { token, jti, expiresAt: new Date(exp * 1000) };
  }
}
