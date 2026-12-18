import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/configuration';

export const SERVICE_TOKEN_HEADER = 'X-Service-Token';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Protege /internal/* con el token de servicio compartido (mismo esquema que el agente).
 * 401 sin header; 403 con token incorrecto o si AGENT_CORE_SERVICE_TOKEN no esta configurado (falla cerrado).
 */
@Injectable()
export class ServiceTokenGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers[SERVICE_TOKEN_HEADER.toLowerCase()];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) throw new UnauthorizedException('Falta el token de servicio');
    const expected = this.config.serviceToken;
    if (!expected || !timingSafeEqual(digest(token), digest(expected))) {
      throw new ForbiddenException('Token de servicio invalido');
    }
    return true;
  }
}
