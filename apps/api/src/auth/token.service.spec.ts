import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/configuration';
import { TokenError, TokenService } from './token.service';

const SECRET = 'test-secret-test-secret-test-secret-0123456789';
const config = loadConfig({ AGENT_CORE_JWT_SECRET: SECRET });
const jwt = new JwtService();
const svc = new TokenService(jwt, config);

/** Port de test_security.py (legacy) + claims requeridos por el agente (tenant_id). */
describe('TokenService', () => {
  const uid = randomUUID();
  const tenant = randomUUID();

  it('access token: roundtrip con sub, tenant_id, type y exp', async () => {
    const { token, expiresAt } = await svc.issueAccess(uid, tenant);
    const p = await svc.verify(token, 'access');
    expect(p).toMatchObject({ sub: uid, tenant_id: tenant, type: 'access' });
    expect(p.exp * 1000).toBe(expiresAt.getTime());
    expect(p.exp - p.iat).toBe(config.jwt.accessTtlMinutes * 60);
  });

  it('short-lived access token: 5 min por defecto, acotado al TTL de access, mismo formato', async () => {
    const { token } = await svc.issueShortLivedAccess(uid, tenant);
    const p = await svc.verify(token, 'access');
    expect(p).toMatchObject({ sub: uid, tenant_id: tenant, type: 'access' });
    expect(p.exp - p.iat).toBe(300);
    const capped = await svc.verify((await svc.issueShortLivedAccess(uid, tenant, 99999)).token, 'access');
    expect(capped.exp - capped.iat).toBe(config.jwt.accessTtlMinutes * 60);
  });

  it('firma HS256 con el secreto compartido (lo que valida el agente)', async () => {
    const { token } = await svc.issueAccess(uid, tenant);
    const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    expect(header.alg).toBe('HS256');
    expect(jwt.verify(token, { secret: SECRET, algorithms: ['HS256'] })).toMatchObject({ tenant_id: tenant });
  });

  it('refresh token: roundtrip, jti y expira en ~7 dias; type mismatch falla', async () => {
    const { token, jti, expiresAt } = await svc.issueRefresh(uid, tenant);
    const p = await svc.verify(token, 'refresh');
    expect(p.jti).toBe(jti);
    expect(p.sub).toBe(uid);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(6 * 86400 * 1000);
    await expect(svc.verify(token, 'access')).rejects.toBeInstanceOf(TokenError);
  });

  it('un access token no vale como refresh', async () => {
    const { token } = await svc.issueAccess(uid, tenant);
    await expect(svc.verify(token, 'refresh')).rejects.toBeInstanceOf(TokenError);
  });

  it('token expirado', async () => {
    const token = jwt.sign(
      { sub: uid, tenant_id: tenant, jti: randomUUID(), type: 'access' },
      { secret: SECRET, expiresIn: -5 },
    );
    await expect(svc.verify(token, 'access')).rejects.toBeInstanceOf(TokenError);
  });

  it('firma invalida y basura', async () => {
    const forged = jwt.sign(
      { sub: uid, tenant_id: tenant, jti: randomUUID(), type: 'access' },
      { secret: 'another-secret-another-secret-another-secret-123', expiresIn: 60 },
    );
    await expect(svc.verify(forged, 'access')).rejects.toBeInstanceOf(TokenError);
    await expect(svc.verify('garbage', 'access')).rejects.toBeInstanceOf(TokenError);
  });

  it('rechaza alg distinto de HS256 (none / HS512)', async () => {
    const hs512 = jwt.sign(
      { sub: uid, tenant_id: tenant, jti: randomUUID(), type: 'access' },
      { secret: SECRET, algorithm: 'HS512', expiresIn: 60 },
    );
    await expect(svc.verify(hs512, 'access')).rejects.toBeInstanceOf(TokenError);
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
      JSON.stringify({ sub: uid, tenant_id: tenant, jti: randomUUID(), type: 'access', exp: 9999999999 }),
    ).toString('base64url')}.`;
    await expect(svc.verify(none, 'access')).rejects.toBeInstanceOf(TokenError);
  });

  it('exige tenant_id y jti', async () => {
    const noTenant = jwt.sign({ sub: uid, jti: randomUUID(), type: 'access' }, { secret: SECRET, expiresIn: 60 });
    await expect(svc.verify(noTenant, 'access')).rejects.toBeInstanceOf(TokenError);
    const noJti = jwt.sign({ sub: uid, tenant_id: tenant, type: 'access' }, { secret: SECRET, expiresIn: 60 });
    await expect(svc.verify(noJti, 'access')).rejects.toBeInstanceOf(TokenError);
  });
});
