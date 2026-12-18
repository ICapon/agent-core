import type { CookieOptions, Response } from 'express';
import { AppConfig } from '../config/configuration';
import { SessionTokens } from './auth.service';

export const REFRESH_COOKIE_PATH = '/api/v1/auth';
/** Ruta de la cookie marcadora de sesion: visible para el proxy de Next en cualquier pagina. */
export const SESSION_HINT_COOKIE_PATH = '/';

function base(config: AppConfig): CookieOptions {
  const { secure, sameSite, domain } = config.cookies;
  return { httpOnly: true, secure, sameSite, domain };
}

/**
 * Cookies HttpOnly de sesion: access (path /), refresh (path /api/v1/auth) y una marcadora `session` (path /, mismo
 * ttl que el refresh, sin token): el refresh no viaja a las paginas, asi que el proxy de Next usa la marcadora para
 * saber que hay una sesion renovable aunque el access ya haya expirado.
 */
export function setSessionCookies(res: Response, tokens: SessionTokens, config: AppConfig): void {
  res.cookie(config.cookies.accessName, tokens.access, {
    ...base(config),
    path: '/',
    maxAge: config.jwt.accessTtlMinutes * 60 * 1000,
  });
  res.cookie(config.cookies.refreshName, tokens.refresh, {
    ...base(config),
    path: REFRESH_COOKIE_PATH,
    maxAge: config.jwt.refreshTtlDays * 86400 * 1000,
  });
  res.cookie(config.cookies.sessionName, '1', {
    ...base(config),
    path: SESSION_HINT_COOKIE_PATH,
    maxAge: config.jwt.refreshTtlDays * 86400 * 1000,
  });
}

export function clearSessionCookies(res: Response, config: AppConfig): void {
  res.clearCookie(config.cookies.accessName, { ...base(config), path: '/' });
  res.clearCookie(config.cookies.refreshName, { ...base(config), path: REFRESH_COOKIE_PATH });
  res.clearCookie(config.cookies.sessionName, { ...base(config), path: SESSION_HINT_COOKIE_PATH });
}
