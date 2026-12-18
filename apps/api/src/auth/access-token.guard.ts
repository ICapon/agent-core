import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { User } from '../database/entities';
import { AuthService } from './auth.service';
import { TokenError, TokenService } from './token.service';

export interface AuthContext {
  user: User;
  tenantId: string;
  /** jti of the access token: identifies the session for traceability. */
  sessionId: string;
}

export type AuthenticatedRequest = Request & { auth: AuthContext };

/** Protege rutas con la cookie de access token. Reutilizable en cualquier controller. */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = (req.cookies as Record<string, string> | undefined)?.[this.config.cookies.accessName];
    if (!token) throw new UnauthorizedException('No autenticado');
    let payload;
    try {
      payload = await this.tokens.verify(token, 'access');
    } catch (err) {
      if (err instanceof TokenError) throw new UnauthorizedException('Sesion invalida o expirada');
      throw err;
    }
    const user = await this.auth.findActiveUser(payload.sub);
    if (!user) throw new UnauthorizedException('No autenticado');
    req.auth = { user, tenantId: payload.tenant_id, sessionId: payload.jti };
    return true;
  }
}
