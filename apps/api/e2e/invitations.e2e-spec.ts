import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.service';
import { Invitation, InvitationStatus, Membership, Role, User } from '../src/database/entities';
import { hashToken } from '../src/invitations/invitations.service';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';

describe('Invitaciones (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const server = () => app.getHttpServer();
  const base = (org: string) => `/api/v1/organizations/${org}/invitations`;

  type Actor = { cookie: string; user: User; orgId: string };

  async function registerWith(email: string): Promise<Actor> {
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, user, orgId: m.organizationId };
  }
  const register = () => registerWith(`inv-${randomUUID()}@example.com`);
  const newEmail = () => `new-${randomUUID()}@example.com`;

  async function join(orgId: string, role: Role): Promise<Actor> {
    const u = await register();
    await ds.getRepository(Membership).delete({ userId: u.user.id });
    await ds.getRepository(Membership).save({ userId: u.user.id, organizationId: orgId, role });
    return { ...u, orgId };
  }

  const invite = (who: Actor, orgId: string, email: string, role: string) =>
    request(server()).post(base(orgId)).set('Cookie', who.cookie).send({ email, role });
  const tokenOf = (res: { body: { token: string } }) => res.body.token;
  const roleOf = async (orgId: string, userId: string) =>
    (await ds.getRepository(Membership).findOne({ where: { organizationId: orgId, userId } }))?.role ?? null;

  beforeAll(async () => {
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    await t.close();
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
  });

  describe('crear', () => {
    it('owner invita: devuelve token e invite_url una vez; en BD solo el hash; email en minusculas', async () => {
      const owner = await register();
      const email = newEmail();
      const res = await invite(owner, owner.orgId, email.toUpperCase(), 'approver');
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ email, role: 'approver', status: 'pending', invited_by: owner.user.id });
      expect(res.body.token).toHaveLength(43); // 32 bytes en base64url
      expect(res.body.invite_url).toMatch(new RegExp(`/invite/${res.body.token}$`));
      const row = await ds.getRepository(Invitation).findOneByOrFail({ id: res.body.id });
      expect(row.tokenHash).toBe(hashToken(res.body.token));
      expect(JSON.stringify(row)).not.toContain(res.body.token);
      const expires = new Date(row.expiresAt).getTime() - Date.now();
      expect(expires).toBeGreaterThan(6.9 * 86_400_000);
      expect(expires).toBeLessThan(7.1 * 86_400_000);
    });

    it('el listado no expone token ni enlace y solo muestra pendientes vigentes', async () => {
      const owner = await register();
      const a = await invite(owner, owner.orgId, newEmail(), 'viewer');
      const b = await invite(owner, owner.orgId, newEmail(), 'viewer');
      await request(server()).delete(`${base(owner.orgId)}/${b.body.id}`).set('Cookie', owner.cookie).expect(204);
      const res = await request(server()).get(base(owner.orgId)).set('Cookie', owner.cookie);
      expect(res.status).toBe(200);
      expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([a.body.id]);
      expect(JSON.stringify(res.body)).not.toMatch(/token|invite_url/);
    });

    it('no enumera cuentas: mismo resultado para email con cuenta y sin cuenta', async () => {
      const owner = await register();
      const other = await register();
      const r1 = await invite(owner, owner.orgId, other.user.email, 'viewer');
      const r2 = await invite(owner, owner.orgId, newEmail(), 'viewer');
      expect(r1.status).toBe(201);
      expect(r2.status).toBe(201);
      expect(Object.keys(r1.body).sort()).toEqual(Object.keys(r2.body).sort());
    });

    it('nunca owner (422), email invalido (422), id invalido (422), sin sesion (401)', async () => {
      const owner = await register();
      expect((await invite(owner, owner.orgId, newEmail(), 'owner')).status).toBe(422);
      expect((await invite(owner, owner.orgId, 'no-es-email', 'viewer')).status).toBe(422);
      expect((await invite(owner, owner.orgId, newEmail(), 'root')).status).toBe(422);
      expect((await request(server()).post(base('no-uuid')).set('Cookie', owner.cookie).send({ email: newEmail(), role: 'viewer' })).status).toBe(422);
      expect((await request(server()).post(base(owner.orgId)).send({ email: newEmail(), role: 'viewer' })).status).toBe(401);
    });

    it('permisos: admin no invita admin; approver/proposer/viewer no invitan; no miembro 404', async () => {
      const owner = await register();
      const admin = await join(owner.orgId, Role.admin);
      expect((await invite(admin, owner.orgId, newEmail(), 'admin')).status).toBe(403);
      expect((await invite(admin, owner.orgId, newEmail(), 'viewer')).status).toBe(201);
      expect((await invite(owner, owner.orgId, newEmail(), 'admin')).status).toBe(201);
      for (const role of [Role.approver, Role.proposer, Role.viewer]) {
        const m = await join(owner.orgId, role);
        expect((await invite(m, owner.orgId, newEmail(), 'viewer')).status).toBe(403);
        expect((await request(server()).get(base(owner.orgId)).set('Cookie', m.cookie)).status).toBe(403);
      }
      const stranger = await register();
      const foreign = await invite(stranger, owner.orgId, newEmail(), 'viewer');
      const missing = await invite(stranger, randomUUID(), newEmail(), 'viewer');
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual(missing.body);
    });

    it('409: ya es miembro o ya hay pendiente; una vencida no bloquea una nueva', async () => {
      const owner = await register();
      const member = await join(owner.orgId, Role.viewer);
      expect((await invite(owner, owner.orgId, member.user.email, 'viewer')).status).toBe(409);
      const email = newEmail();
      const first = await invite(owner, owner.orgId, email, 'viewer');
      expect(first.status).toBe(201);
      expect((await invite(owner, owner.orgId, email, 'proposer')).status).toBe(409);
      await ds.getRepository(Invitation).update(first.body.id, { expiresAt: new Date(Date.now() - 1000) });
      const second = await invite(owner, owner.orgId, email, 'proposer');
      expect(second.status).toBe(201);
      expect((await ds.getRepository(Invitation).findOneByOrFail({ id: first.body.id })).status).toBe(InvitationStatus.expired);
    });
  });

  describe('revocar', () => {
    it('revoca: el enlace deja de funcionar; no se revoca dos veces; admin no revoca invitacion admin', async () => {
      const owner = await register();
      const admin = await join(owner.orgId, Role.admin);
      const inv = await invite(owner, owner.orgId, newEmail(), 'viewer');
      const adminInv = await invite(owner, owner.orgId, newEmail(), 'admin');
      expect((await request(server()).delete(`${base(owner.orgId)}/${adminInv.body.id}`).set('Cookie', admin.cookie)).status).toBe(403);
      expect((await request(server()).delete(`${base(owner.orgId)}/${inv.body.id}`).set('Cookie', admin.cookie)).status).toBe(204);
      expect((await request(server()).get(`/api/v1/invitations/${tokenOf(inv)}`)).status).toBe(404);
      expect((await request(server()).delete(`${base(owner.orgId)}/${inv.body.id}`).set('Cookie', owner.cookie)).status).toBe(404);
      const stranger = await register();
      expect((await request(server()).delete(`${base(owner.orgId)}/${adminInv.body.id}`).set('Cookie', stranger.cookie)).status).toBe(404);
      expect((await ds.getRepository(Invitation).findOneByOrFail({ id: adminInv.body.id })).status).toBe('pending');
    });

    it('una invitacion revocada no se puede aceptar', async () => {
      const owner = await register();
      const invitee = await register();
      const inv = await invite(owner, owner.orgId, invitee.user.email, 'viewer');
      await request(server()).delete(`${base(owner.orgId)}/${inv.body.id}`).set('Cookie', owner.cookie).expect(204);
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie)).status).toBe(404);
      expect(await roleOf(owner.orgId, invitee.user.id)).toBeNull();
    });
  });

  describe('preview publico', () => {
    it('sin sesion: solo organizacion, rol y vencimiento', async () => {
      const owner = await register();
      const inv = await invite(owner, owner.orgId, newEmail(), 'proposer');
      const res = await request(server()).get(`/api/v1/invitations/${tokenOf(inv)}`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(['expires_at', 'organization_name', 'role']);
      expect(res.body.role).toBe('proposer');
    });

    it('404 identico para inexistente, vencido y revocado', async () => {
      const owner = await register();
      const expired = await invite(owner, owner.orgId, newEmail(), 'viewer');
      await ds.getRepository(Invitation).update(expired.body.id, { expiresAt: new Date(Date.now() - 1000) });
      const revoked = await invite(owner, owner.orgId, newEmail(), 'viewer');
      await request(server()).delete(`${base(owner.orgId)}/${revoked.body.id}`).set('Cookie', owner.cookie).expect(204);
      const bodies = [];
      for (const token of ['x'.repeat(43), tokenOf(expired), tokenOf(revoked)]) {
        const res = await request(server()).get(`/api/v1/invitations/${token}`);
        expect(res.status).toBe(404);
        bodies.push(res.body);
      }
      expect(bodies[1]).toEqual(bodies[0]);
      expect(bodies[2]).toEqual(bodies[0]);
    });

    it('rate limit por IP: 429 con Retry-After', async () => {
      const limiter = app.get(RateLimitService);
      limiter.reset();
      limiter.configure({ attempts: 3 });
      try {
        for (let i = 0; i < 3; i++) expect((await request(server()).get('/api/v1/invitations/nope')).status).toBe(404);
        const res = await request(server()).get('/api/v1/invitations/nope');
        expect(res.status).toBe(429);
        expect(res.headers['retry-after']).toBeDefined();
      } finally {
        limiter.configure({ attempts: 1000 });
        limiter.reset();
      }
    });
  });

  describe('aceptar', () => {
    it('invitado sin cuenta: se registra despues con ese email, acepta y queda con el rol; un solo uso', async () => {
      const owner = await register();
      const email = newEmail();
      const inv = await invite(owner, owner.orgId, email, 'approver');
      const invitee = await registerWith(email);
      const res = await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: owner.orgId, role: 'approver' });
      expect(await roleOf(owner.orgId, invitee.user.id)).toBe('approver');
      const row = await ds.getRepository(Invitation).findOneByOrFail({ id: inv.body.id });
      expect(row).toMatchObject({ status: 'accepted', acceptedBy: invitee.user.id });
      // un solo uso
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie)).status).toBe(404);
      expect((await request(server()).get(`/api/v1/invitations/${tokenOf(inv)}`)).status).toBe(404);
      // aparece en la lista de miembros del owner
      const members = await request(server()).get(`/api/v1/organizations/${owner.orgId}/members`).set('Cookie', owner.cookie);
      expect(members.body.find((m: { user_id: string }) => m.user_id === invitee.user.id)).toMatchObject({ role: 'approver' });
    });

    it('email distinto: 403 y no se crea membresia ni se consume la invitacion', async () => {
      const owner = await register();
      const inv = await invite(owner, owner.orgId, newEmail(), 'viewer');
      const other = await register();
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', other.cookie)).status).toBe(403);
      expect(await roleOf(owner.orgId, other.user.id)).toBeNull();
      expect((await ds.getRepository(Invitation).findOneByOrFail({ id: inv.body.id })).status).toBe('pending');
    });

    it('sin sesion 401; token inexistente 404; vencida: 410 al dueno del email y 403 a otra cuenta', async () => {
      const owner = await register();
      const invitee = await register();
      const inv = await invite(owner, owner.orgId, invitee.user.email, 'viewer');
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`)).status).toBe(401);
      expect((await request(server()).post(`/api/v1/invitations/${'y'.repeat(43)}/accept`).set('Cookie', invitee.cookie)).status).toBe(404);
      await ds.getRepository(Invitation).update(inv.body.id, { expiresAt: new Date(Date.now() - 1000) });
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie)).status).toBe(410);
      const stranger = await register();
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', stranger.cookie)).status).toBe(403);
      expect(await roleOf(owner.orgId, invitee.user.id)).toBeNull();
    });

    it('409 si ya es miembro (ej. lo anadieron despues de invitarlo); el rol existente no cambia', async () => {
      const owner = await register();
      const invitee = await register();
      const inv = await invite(owner, owner.orgId, invitee.user.email, 'viewer');
      await ds.getRepository(Membership).save({ userId: invitee.user.id, organizationId: owner.orgId, role: Role.approver });
      expect((await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie)).status).toBe(409);
      expect(await roleOf(owner.orgId, invitee.user.id)).toBe('approver');
    });

    it('carrera: dos aceptaciones simultaneas del mismo token -> una membresia', async () => {
      const owner = await register();
      const invitee = await register();
      const inv = await invite(owner, owner.orgId, invitee.user.email, 'proposer');
      const [r1, r2] = await Promise.all([
        request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie),
        request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 404]);
      expect(await ds.getRepository(Membership).count({ where: { userId: invitee.user.id, organizationId: owner.orgId } })).toBe(1);
    });

    it('aislamiento: aceptar no da acceso a otras organizaciones del invitador', async () => {
      const owner = await register();
      const second = await request(server()).post('/api/v1/organizations').set('Cookie', owner.cookie).send({ name: 'Otro' });
      const invitee = await register();
      const inv = await invite(owner, owner.orgId, invitee.user.email, 'admin');
      await request(server()).post(`/api/v1/invitations/${tokenOf(inv)}/accept`).set('Cookie', invitee.cookie).expect(200);
      expect((await request(server()).get(`/api/v1/organizations/${second.body.id}`).set('Cookie', invitee.cookie)).status).toBe(404);
    });
  });
});
