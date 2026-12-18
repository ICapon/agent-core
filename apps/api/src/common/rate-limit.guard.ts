import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RateLimitService } from './rate-limit.service';

export const RATE_LIMIT_SCOPE = 'rate-limit-scope';

/** Marca un handler con el scope de rate limit (contador independiente por scope). */
export const RateLimit = (scope: string) => SetMetadata(RATE_LIMIT_SCOPE, scope);

/** IP del cliente. Detras de nginx viene en X-Forwarded-For (nginx lo sobreescribe). */
export function clientIp(req: Pick<Request, 'headers' | 'ip' | 'socket'>): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.ip || req.socket?.remoteAddress || 'unknown';
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const scope = this.reflector.get<string | undefined>(RATE_LIMIT_SCOPE, context.getHandler());
    if (!scope) return true;
    const http = context.switchToHttp();
    const decision = this.limiter.hit(scope, clientIp(http.getRequest<Request>()));
    if (!decision.allowed) {
      http.getResponse<Response>().setHeader('Retry-After', String(decision.retryAfter));
      throw new HttpException('Demasiados intentos. Intenta de nuevo mas tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
