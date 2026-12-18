import type { Response } from 'express';
import { loadConfig } from '../config/configuration';
import { REFRESH_COOKIE_PATH, clearSessionCookies, setSessionCookies } from './session-cookies';

describe('session cookies', () => {
  const config = loadConfig({ AGENT_CORE_COOKIE_SECURE: 'true', AGENT_CORE_COOKIE_DOMAIN: 'example.com' });
  const res = () => ({ cookie: jest.fn(), clearCookie: jest.fn() }) as unknown as Response & {
    cookie: jest.Mock;
    clearCookie: jest.Mock;
  };

  it('setea access (path /) y refresh (path /api/v1/auth) HttpOnly con ttl de config', () => {
    const r = res();
    setSessionCookies(r, { access: 'A', refresh: 'R' }, config);
    expect(r.cookie).toHaveBeenCalledWith(
      'agent_core_access_token',
      'A',
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'lax', domain: 'example.com', path: '/', maxAge: 15 * 60 * 1000 }),
    );
    expect(r.cookie).toHaveBeenCalledWith(
      'agent_core_refresh_token',
      'R',
      expect.objectContaining({ httpOnly: true, path: REFRESH_COOKIE_PATH, maxAge: 7 * 86400 * 1000 }),
    );
    expect(r.cookie).toHaveBeenCalledWith(
      'agent_core_session',
      '1',
      expect.objectContaining({ httpOnly: true, path: '/', maxAge: 7 * 86400 * 1000 }),
    );
  });

  it('clear usa los mismos path/domain para que el navegador las borre', () => {
    const r = res();
    clearSessionCookies(r, config);
    expect(r.clearCookie).toHaveBeenCalledWith('agent_core_access_token', expect.objectContaining({ path: '/', domain: 'example.com' }));
    expect(r.clearCookie).toHaveBeenCalledWith(
      'agent_core_refresh_token',
      expect.objectContaining({ path: '/api/v1/auth', domain: 'example.com' }),
    );
    expect(r.clearCookie).toHaveBeenCalledWith('agent_core_session', expect.objectContaining({ path: '/', domain: 'example.com' }));
  });
});
