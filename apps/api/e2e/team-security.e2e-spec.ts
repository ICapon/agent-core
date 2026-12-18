import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Invitation, InvitationStatus, Membership, Role, User } from '../src/database/entities';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const SERVICE_TOKEN = 'e2e-service-token-0123456789';

/** E2E de seguridad de Equipo (KAN-55): aislamiento, enumeracion, reutilizacion de tokens y carreras de owner. */
describe('Equipo: seguridad (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const server = () => app.getHttpServer();
  const members = (org: string, user?: string) => `/api/v1/organizations/${org}/members${user ? `/${user}` : ''}`;
  const invs = (org: string, id?: string) => `/api/v1/organizations/${org}/invitations${id ? `/${id}` : ''}`;

  type Actor = { cookie: string; user: User; orgId: string };

  async function register(): Promise<Actor> {
    const email = `sec-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, user, orgId: m.organizationId };
  }
  async function join(orgId: string, role: Role): Promise<Actor> {
    const u = await register();
    await ds.getRepository(Membership).delete({ userId: u.user.id });
    await ds.getRepository(Membership).save({ userId: u.user.id, organizationId: orgId, role });
    return { ...u, orgId };
  }
  const invite = (who: Actor, email: string, role = 'viewer') =>
    request(server()).post(invs(who.orgId)).set('Cookie', who.cookie).send({ email, role });
  const owners = (orgId: string) => ds.getRepository(Membership).count({ where: { organizationId: orgId, role: Role.owner } });

  beforeAll(async () => {
    process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS = '1000';
    process.env.AGENT_CORE_SERVICE_TOKEN = SERVICE_TOKEN;
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
  });
  afterAll(async () => {
    await t.close();
    delete process.env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS;
  });

  describe('aislamiento entre organizaciones', () => {
    it('owner/admin de A no ve ni toca miembros ni invitaciones de B: 404 identico al de una organizacion inexistente', async () => {
      const a = await register();
      const b = await register();
      const victim = await join(b.orgId, Role.viewer);
      const bInv = await invite(b, `v-${randomUUID()}@example.com`);
      const ghost = randomUUID();
      const probes = (org: string) => [
        request(server()).get(members(org)).set('Cookie', a.cookie),
        request(server()).patch(members(org, victim.user.id)).set('Cookie', a.cookie).send({ role: 'admin' }),
        request(server()).delete(members(org, victim.user.id)).set('Cookie', a.cookie),
        request(server()).get(invs(org)).set('Cookie', a.cookie),
        request(server()).post(invs(org)).set('Cookie', a.cookie).send({ email: 'x@example.com', role: 'viewer' }),
        request(server()).delete(invs(org, bInv.body.id)).set('Cookie', a.cookie),
      ];
      const foreign = await Promise.all(probes(b.orgId));
      const missing = await Promise.all(probes(ghost));
      foreign.forEach((r, i) => {
        expect(r.status).toBe(404);
        expect(r.body).toEqual(missing[i].body);
      });
      expect(await ds.getRepository(Membership).count({ where: { userId: victim.user.id, role: Role.viewer } })).toBe(1);
      expect((await ds.getRepository(Invitation).findOneByOrFail({ id: bInv.body.id })).status).toBe(InvitationStatus.pending);
    });

    it('IDOR de invitacion: usar el id de una invitacion de B bajo la ruta de A no la revoca', async () => {
      const a = await register();
      const b = await register();
      const bInv = await invite(b, `v-${randomUUID()}@example.com`);
      const res = await request(server()).delete(invs(a.orgId, bInv.body.id)).set('Cookie', a.cookie);
      expect(res.status).toBe(404);
      expect((await ds.getRepository(Invitation).findOneByOrFail({ id: bInv.body.id })).status).toBe(InvitationStatus.pending);
    });

    it('un miembro de A (rol bajo) no puede usar su sesion para enumerar miembros de B', async () => {
      const a = await register();
      const b = await register();
      const low = await join(a.orgId, Role.viewer);
      expect((await request(server()).get(members(b.orgId)).set('Cookie', low.cookie)).status).toBe(404);
    });

    it('aceptar una invitacion de B no concede nada en A ni en otras organizaciones del invitador', async () => {
      const b = await register();
      const other = await request(server()).post('/api/v1/organizations').set('Cookie', b.cookie).send({ name: 'Otra de B' });
      const invitee = await register();
      const inv = await invite(b, invitee.user.email, 'viewer');
      await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', invitee.cookie).expect(200);
      expect((await request(server()).get(members(other.body.id)).set('Cookie', invitee.cookie)).status).toBe(404);
      expect((await request(server()).get(invs(b.orgId)).set('Cookie', invitee.cookie)).status).toBe(403); // viewer
    });
  });

  describe('tokens e invitaciones', () => {
    it('inexistente, vencido, revocado, usado y manipulado: preview y accept devuelven respuestas indistinguibles', async () => {
      const owner = await register();
      const invitee = await register();
      const expired = await invite(owner, `e-${randomUUID()}@example.com`);
      await ds.getRepository(Invitation).update(expired.body.id, { expiresAt: new Date(Date.now() - 1000) });
      const revoked = await invite(owner, `r-${randomUUID()}@example.com`);
      await request(server()).delete(invs(owner.orgId, revoked.body.id)).set('Cookie', owner.cookie).expect(204);
      const used = await invite(owner, invitee.user.email);
      await request(server()).post(`/api/v1/invitations/${used.body.token}/accept`).set('Cookie', invitee.cookie).expect(200);
      const live = await invite(owner, `l-${randomUUID()}@example.com`);
      const tampered = `${live.body.token.slice(0, -1)}${live.body.token.endsWith('A') ? 'B' : 'A'}`;
      const tokens = [randomUUID(), 'x'.repeat(43), expired.body.token, revoked.body.token, used.body.token, tampered];
      const previews = await Promise.all(tokens.map((tk) => request(server()).get(`/api/v1/invitations/${tk}`)));
      previews.forEach((r) => expect(r.status).toBe(404));
      previews.forEach((r) => expect(r.body).toEqual(previews[0].body));
      // aceptar con sesion valida: inexistente/revocado/usado/manipulado -> 404 igual; (vencida a su dueno -> 410, ver abajo)
      const other = await register();
      for (const tk of [tokens[0], tokens[1], tokens[3], tokens[4], tokens[5]]) {
        const r = await request(server()).post(`/api/v1/invitations/${tk}/accept`).set('Cookie', other.cookie);
        expect(r.status).toBe(404);
        expect(r.body).toEqual(previews[0].body);
      }
      // un tercero con el token vencido NO aprende que existio: 403 (no es su email), nunca 410
      expect((await request(server()).post(`/api/v1/invitations/${expired.body.token}/accept`).set('Cookie', other.cookie)).status).toBe(403);
    });

    it('reutilizacion: un token aceptado no sirve de nuevo ni para otra cuenta; la membresia es unica', async () => {
      const owner = await register();
      const invitee = await register();
      const thief = await register();
      const inv = await invite(owner, invitee.user.email, 'approver');
      await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', invitee.cookie).expect(200);
      expect((await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', invitee.cookie)).status).toBe(404);
      expect((await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', thief.cookie)).status).toBe(404);
      expect(await ds.getRepository(Membership).count({ where: { organizationId: owner.orgId, userId: thief.user.id } })).toBe(0);
    });

    it('email ajeno (403) no consume el token: el dueno legitimo aun puede aceptar', async () => {
      const owner = await register();
      const invitee = await register();
      const thief = await register();
      const inv = await invite(owner, invitee.user.email);
      expect((await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', thief.cookie)).status).toBe(403);
      expect((await request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', invitee.cookie)).status).toBe(200);
    });

    it('el token en claro solo aparece al crear: ni listados, ni miembros, ni la BD lo contienen', async () => {
      const owner = await register();
      const inv = await invite(owner, `s-${randomUUID()}@example.com`);
      const token = inv.body.token as string;
      const list = await request(server()).get(invs(owner.orgId)).set('Cookie', owner.cookie);
      const mem = await request(server()).get(members(owner.orgId)).set('Cookie', owner.cookie);
      expect(JSON.stringify([list.body, mem.body])).not.toContain(token);
      const rows = await ds.query('SELECT * FROM invitations WHERE id = $1', [inv.body.id]);
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    it('una invitacion no puede otorgar owner ni escalar: admin invitando admin/owner falla', async () => {
      const owner = await register();
      const admin = await join(owner.orgId, Role.admin);
      expect((await invite(admin, `a-${randomUUID()}@example.com`, 'admin')).status).toBe(403);
      expect((await invite(admin, `o-${randomUUID()}@example.com`, 'owner')).status).toBe(422);
      expect((await invite(owner, `o-${randomUUID()}@example.com`, 'owner')).status).toBe(422);
    });

    it('carrera: revocar y aceptar a la vez -> un solo resultado coherente (nunca acceso tras revocar)', async () => {
      for (let i = 0; i < 5; i++) {
        const owner = await register();
        const invitee = await register();
        const inv = await invite(owner, invitee.user.email);
        const inviteeId = invitee.user.id;
        const [rev, acc] = await Promise.all([
          request(server()).delete(invs(owner.orgId, inv.body.id)).set('Cookie', owner.cookie),
          request(server()).post(`/api/v1/invitations/${inv.body.token}/accept`).set('Cookie', invitee.cookie),
        ]);
        const member = (await ds.getRepository(Membership).count({ where: { organizationId: owner.orgId, userId: inviteeId } })) === 1;
        const status = (await ds.getRepository(Invitation).findOneByOrFail({ id: inv.body.id })).status;
        // o gano revocar (204 + 404 y sin membresia) o gano aceptar (200 + 404 al revocar y membresia)
        if (rev.status === 204) {
          expect(acc.status).toBe(404);
          expect(member).toBe(false);
          expect(status).toBe('revoked');
        } else {
          expect(rev.status).toBe(404);
          expect(acc.status).toBe(200);
          expect(member).toBe(true);
          expect(status).toBe('accepted');
        }
      }
    });
  });

  describe('carreras de owner', () => {
    it('tres owners: degradar, quitar y salir a la vez nunca dejan la organizacion sin owner', async () => {
      for (let i = 0; i < 5; i++) {
        const a = await register();
        const b = await join(a.orgId, Role.owner);
        const c = await join(a.orgId, Role.owner);
        await Promise.all([
          request(server()).patch(members(a.orgId, b.user.id)).set('Cookie', a.cookie).send({ role: 'viewer' }),
          request(server()).patch(members(a.orgId, c.user.id)).set('Cookie', b.cookie).send({ role: 'viewer' }),
          request(server()).delete(members(a.orgId, a.user.id)).set('Cookie', c.cookie),
          request(server()).delete(members(a.orgId, c.user.id)).set('Cookie', c.cookie),
          request(server()).delete(members(a.orgId, b.user.id)).set('Cookie', a.cookie),
        ]);
        expect(await owners(a.orgId)).toBeGreaterThanOrEqual(1);
      }
    });

    it('un admin cuyo rol cambia a la vez no conserva poderes: sus cambios se evaluan bajo bloqueo', async () => {
      for (let i = 0; i < 5; i++) {
        const owner = await register();
        const admin = await join(owner.orgId, Role.admin);
        const target = await join(owner.orgId, Role.viewer);
        const [demote, act] = await Promise.all([
          request(server()).patch(members(owner.orgId, admin.user.id)).set('Cookie', owner.cookie).send({ role: 'viewer' }),
          request(server()).delete(members(owner.orgId, target.user.id)).set('Cookie', admin.cookie),
        ]);
        expect(demote.status).toBe(200);
        expect([204, 403]).toContain(act.status); // ordenado antes (204) o despues (403); nunca otro
        expect(await owners(owner.orgId)).toBe(1);
      }
    });
  });

  describe('usuario quitado', () => {
    it('deja de resolver clientes en /internal/users/{id}/organizations y /membership', async () => {
      const owner = await register();
      const m = await join(owner.orgId, Role.approver);
      const orgs = () => request(server()).get(`/internal/users/${m.user.id}/organizations`).set('X-Service-Token', SERVICE_TOKEN);
      const before = await orgs();
      expect((before.body.items ?? before.body).map((o: { id: string }) => o.id)).toContain(owner.orgId);
      await request(server()).delete(members(owner.orgId, m.user.id)).set('Cookie', owner.cookie).expect(204);
      const after = await orgs();
      expect(after.status).toBe(200);
      expect((after.body.items ?? after.body).map((o: { id: string }) => o.id)).not.toContain(owner.orgId);
      const mem = await request(server()).get(`/internal/users/${m.user.id}/membership?tenant_id=${owner.orgId}`).set('X-Service-Token', SERVICE_TOKEN);
      expect(mem.status).toBe(404);
    });

    it('con un JWT cuyo tenant por defecto ya no le pertenece: sin 500 en ninguna ruta de Equipo', async () => {
      const owner = await register();
      const m = await join(owner.orgId, Role.admin);
      await request(server()).delete(members(owner.orgId, m.user.id)).set('Cookie', owner.cookie).expect(204);
      const calls = [
        request(server()).get('/api/v1/auth/me').set('Cookie', m.cookie),
        request(server()).get('/api/v1/organizations').set('Cookie', m.cookie),
        request(server()).get(members(owner.orgId)).set('Cookie', m.cookie),
        request(server()).get(invs(owner.orgId)).set('Cookie', m.cookie),
        request(server()).post(invs(owner.orgId)).set('Cookie', m.cookie).send({ email: 'z@example.com', role: 'viewer' }),
      ];
      for (const r of await Promise.all(calls)) expect(r.status).toBeLessThan(500);
    });
  });
});
