/**
 * e2e Jest/supertest del contrato de auth (cookies HttpOnly, rotacion/reuso de refresh, 401 generico, 409, 422, 429) + compatibilidad
 * de claims JWT con el agente (apps/agent/src/agent_core/core/security.py).
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '../src/config/configuration';
import { RefreshToken, User } from '../src/database/entities';
import { Membership } from '../src/database/entities';
import { RateLimitService } from '../src/common/rate-limit.service';
import { cookieLine, cookieValue, createTestApp, TestApp, verifyHs256 } from './support/test-app';

const PW = 'correct-horse-battery';
const BASE = '/api/v1/auth';
const body = (kw: Record<string, unknown> = {}) => ({ name: 'Ana', email: 'Ana@Example.com', password: PW, ...kw });

describe('auth (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let cfg: AppConfig;
  let rateLimit: RateLimitService;
  const server = () => app.getHttpServer();
  const register = (agent: { post: (u: string) => request.Test }, kw: Record<string, unknown> = {}) =>
    agent.post(`${BASE}/register`).send(body(kw));

  beforeAll(async () => {
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
    cfg = app.get(APP_CONFIG);
    rateLimit = app.get(RateLimitService);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    await ds.query('TRUNCATE users, organizations CASCADE');
    rateLimit.reset();
    rateLimit.configure({ attempts: 1000 });
  });

  it('register: happy path (201, cookies HttpOnly, argon2, /me)', async () => {
    const agent = request.agent(server());
    const r = await register(agent).expect(201);
    expect(r.body).toMatchObject({ email: 'ana@example.com', name: 'Ana', is_active: true });
    expect(r.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.body.created_at).toBeTruthy();
    expect(r.body).not.toHaveProperty('password');
    expect(r.body).not.toHaveProperty('password_hash');

    const access = cookieLine(r, cfg.cookies.accessName)!;
    const refresh = cookieLine(r, cfg.cookies.refreshName)!;
    expect(access).toBeDefined();
    expect(refresh).toBeDefined();
    for (const line of [access, refresh]) {
      expect(line.toLowerCase()).toContain('httponly');
      expect(line.toLowerCase()).toContain('samesite=lax');
    }
    expect(access).toContain('Path=/;');
    expect(refresh).toContain('Path=/api/v1/auth;');

    const user = await ds.getRepository(User).findOneByOrFail({ email: 'ana@example.com' });
    expect(user.passwordHash.startsWith('$argon2')).toBe(true);

    const me = await agent.get(`${BASE}/me`).expect(200);
    expect(me.body.email).toBe('ana@example.com');
  });

  it('register: crea tenant (organizacion + membership owner) y el JWT es compatible con el agente', async () => {
    const r = await register(request(server())).expect(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email: 'ana@example.com' });
    const membership = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    expect(membership.role).toBe('owner');

    const claims = verifyHs256(cookieValue(r, cfg.cookies.accessName)!, cfg.jwt.secret);
    expect(claims.sub).toBe(user.id);
    expect(claims.tenant_id).toBe(membership.organizationId);
    expect(claims.type).toBe('access');
    expect(typeof claims.exp).toBe('number');
    expect(claims.exp as number).toBeGreaterThan(Date.now() / 1000);

    const refreshClaims = verifyHs256(cookieValue(r, cfg.cookies.refreshName)!, cfg.jwt.secret);
    expect(refreshClaims.type).toBe('refresh');
    expect(refreshClaims.sub).toBe(user.id);
    expect(refreshClaims.jti).toBeTruthy();
  });

  it('register: email duplicado (case-insensitive) -> 409', async () => {
    await register(request(server())).expect(201);
    const r = await register(request(server()), { email: 'ANA@example.com' }).expect(409);
    expect(r.body).toEqual({ detail: 'El email ya esta registrado' });
  });

  it.each([
    ['email invalido', { email: 'no-email' }],
    ['password corto', { password: 'short' }],
    ['name solo espacios', { name: '   ' }],
    ['name vacio', { name: '' }],
    ['password > 128', { password: 'x'.repeat(129) }],
  ])('register: validacion 422 (%s)', async (_label, override) => {
    const r = await register(request(server()), override).expect(422);
    expect(Array.isArray(r.body.detail)).toBe(true);
  });

  it('login: ok y ko (mensaje generico)', async () => {
    await register(request(server())).expect(201);
    const ok = await request(server()).post(`${BASE}/login`).send({ email: 'ana@example.com', password: PW }).expect(200);
    expect(ok.body.email).toBe('ana@example.com');
    expect(cookieValue(ok, cfg.cookies.accessName)).toBeTruthy();

    const badPw = await request(server())
      .post(`${BASE}/login`)
      .send({ email: 'ana@example.com', password: 'wrong-password' })
      .expect(401);
    const noUser = await request(server())
      .post(`${BASE}/login`)
      .send({ email: 'nobody@example.com', password: 'wrong-password' })
      .expect(401);
    expect(badPw.body).toEqual(noUser.body);
    expect(badPw.body).toEqual({ detail: 'Credenciales invalidas' });
  });

  it('login: usuario inactivo -> 401 y su sesion deja de valer', async () => {
    const agent = request.agent(server());
    await register(agent).expect(201);
    await ds.query("UPDATE users SET is_active = false WHERE email = 'ana@example.com'");
    await agent.get(`${BASE}/me`).expect(401);
    await request(server()).post(`${BASE}/login`).send({ email: 'ana@example.com', password: PW }).expect(401);
  });

  it('me: sin cookie -> 401', async () => {
    const r = await request(server()).get(`${BASE}/me`).expect(401);
    expect(r.body).toEqual({ detail: 'No autenticado' });
  });

  it('me: cookie basura -> 401', async () => {
    await request(server()).get(`${BASE}/me`).set('Cookie', `${cfg.cookies.accessName}=garbage`).expect(401);
  });

  it('me: un refresh token no sirve como access token', async () => {
    const r = await register(request(server())).expect(201);
    const refresh = cookieValue(r, cfg.cookies.refreshName)!;
    await request(server()).get(`${BASE}/me`).set('Cookie', `${cfg.cookies.accessName}=${refresh}`).expect(401);
  });

  it('refresh: rota el token y detecta reuso (revoca toda la familia)', async () => {
    const first = await register(request(server())).expect(201);
    const old = cookieValue(first, cfg.cookies.refreshName)!;

    const r = await request(server()).post(`${BASE}/refresh`).set('Cookie', `${cfg.cookies.refreshName}=${old}`).expect(200);
    const fresh = cookieValue(r, cfg.cookies.refreshName)!;
    expect(fresh).toBeTruthy();
    expect(fresh).not.toBe(old);
    const newAccess = cookieValue(r, cfg.cookies.accessName)!;
    await request(server()).get(`${BASE}/me`).set('Cookie', `${cfg.cookies.accessName}=${newAccess}`).expect(200);

    // fuera de la ventana de gracia (carrera legitima), reusar el refresh viejo es robo: falla y revoca toda la familia
    await ds.query("UPDATE refresh_tokens SET revoked_at = now() - interval '1 minute' WHERE revoked_at IS NOT NULL");
    await request(server()).post(`${BASE}/refresh`).set('Cookie', `${cfg.cookies.refreshName}=${old}`).expect(401);
    await request(server()).post(`${BASE}/refresh`).set('Cookie', `${cfg.cookies.refreshName}=${fresh}`).expect(401);
    const rows = await ds.getRepository(RefreshToken).find();
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it('refresh: sin cookie -> 401', async () => {
    const r = await request(server()).post(`${BASE}/refresh`).expect(401);
    expect(r.body).toEqual({ detail: 'Refresh token invalido' });
  });

  it('logout: revoca refresh, limpia cookies y es idempotente (204)', async () => {
    const agent = request.agent(server());
    const r = await register(agent).expect(201);
    const refresh = cookieValue(r, cfg.cookies.refreshName)!;

    const out = await agent.post(`${BASE}/logout`).expect(204);
    expect(cookieLine(out, cfg.cookies.accessName)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookieLine(out, cfg.cookies.refreshName)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await agent.get(`${BASE}/me`).expect(401);

    const rows = await ds.getRepository(RefreshToken).find();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
    await request(server()).post(`${BASE}/refresh`).set('Cookie', `${cfg.cookies.refreshName}=${refresh}`).expect(401);

    await request(server()).post(`${BASE}/logout`).expect(204); // sin cookie: sigue siendo 204
  });

  it('rate limit: login limitado por IP (429 + Retry-After)', async () => {
    rateLimit.configure({ attempts: 3 });
    const codes: number[] = [];
    let last: request.Response | undefined;
    for (let i = 0; i < 5; i++) {
      last = await request(server()).post(`${BASE}/login`).send({ email: 'x@example.com', password: 'whatever1' });
      codes.push(last.status);
    }
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    expect(Number(last!.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(last!.body).toEqual({ detail: 'Demasiados intentos. Intenta de nuevo mas tarde.' });
  });

  it('rate limit: register tiene su propio contador', async () => {
    rateLimit.configure({ attempts: 1 });
    await register(request(server())).expect(201);
    await register(request(server()), { email: 'otra@example.com' }).expect(429);
    await request(server()).post(`${BASE}/login`).send({ email: 'x@example.com', password: 'whatever1' }).expect(401);
  });
});
