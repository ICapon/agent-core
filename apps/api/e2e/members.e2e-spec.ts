import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Membership, Role, User } from '../src/database/entities';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const ACCESS = 'agent_core_access_token';
const SERVICE_TOKEN = 'e2e-service-token-0123456789';

describe('Miembros de una organizacion (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const server = () => app.getHttpServer();
  const url = (org: string, user?: string) => `/api/v1/organizations/${org}/members${user ? `/${user}` : ''}`;

  type Actor = { cookie: string; user: User; orgId: string };

  async function register(): Promise<Actor> {
    const email = `mb-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const m = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie: `${ACCESS}=${cookieValue(res, ACCESS)}`, user, orgId: m.organizationId };
  }

  /** Crea un usuario con sesion y lo anade a la organizacion con el rol dado. */
  async function join(orgId: string, role: Role): Promise<Actor> {
    const u = await register();
    await ds.getRepository(Membership).delete({ userId: u.user.id });
    await ds.getRepository(Membership).save({ userId: u.user.id, organizationId: orgId, role });
    return { ...u, orgId };
  }

  const roleOf = async (orgId: string, userId: string) =>
    (await ds.getRepository(Membership).findOne({ where: { organizationId: orgId, userId } }))?.role ?? null;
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

  it('401 sin sesion y 422 con id invalido', async () => {
    const a = await register();
    expect((await request(server()).get(url(a.orgId))).status).toBe(401);
    expect((await request(server()).get(url('no-uuid')).set('Cookie', a.cookie)).status).toBe(422);
    expect((await request(server()).patch(url(a.orgId, 'no-uuid')).set('Cookie', a.cookie).send({ role: 'viewer' })).status).toBe(422);
  });

  describe('GET', () => {
    it('cualquier miembro lista; is_self marca al usuario; sin tokens ni password', async () => {
      const owner = await register();
      const viewer = await join(owner.orgId, Role.viewer);
      const res = await request(server()).get(url(owner.orgId)).set('Cookie', viewer.cookie);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      const me = res.body.find((m: { user_id: string }) => m.user_id === viewer.user.id);
      expect(me).toMatchObject({ role: 'viewer', is_self: true, email: viewer.user.email });
      expect(JSON.stringify(res.body)).not.toMatch(/password|token/i);
    });

    it('no miembro: 404 identico para organizacion ajena e inexistente (sin enumeracion)', async () => {
      const a = await register();
      const b = await register();
      const foreign = await request(server()).get(url(b.orgId)).set('Cookie', a.cookie);
      const missing = await request(server()).get(url(randomUUID())).set('Cookie', a.cookie);
      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(foreign.body).toEqual(missing.body);
    });
  });

  describe('PATCH rol', () => {
    it('owner cambia roles y promueve a owner; el resultado devuelve el miembro', async () => {
      const owner = await register();
      const m = await join(owner.orgId, Role.viewer);
      const res = await request(server()).patch(url(owner.orgId, m.user.id)).set('Cookie', owner.cookie).send({ role: 'approver' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ user_id: m.user.id, role: 'approver' });
      expect((await request(server()).patch(url(owner.orgId, m.user.id)).set('Cookie', owner.cookie).send({ role: 'owner' })).status).toBe(200);
      expect(await roleOf(owner.orgId, m.user.id)).toBe('owner');
    });

    it('rol invalido: 422', async () => {
      const owner = await register();
      const m = await join(owner.orgId, Role.viewer);
      expect((await request(server()).patch(url(owner.orgId, m.user.id)).set('Cookie', owner.cookie).send({ role: 'root' })).status).toBe(422);
    });

    it('nadie cambia su propio rol (ni owner con otro owner presente)', async () => {
      const owner = await register();
      await join(owner.orgId, Role.owner);
      const admin = await join(owner.orgId, Role.admin);
      expect((await request(server()).patch(url(owner.orgId, owner.user.id)).set('Cookie', owner.cookie).send({ role: 'viewer' })).status).toBe(403);
      expect((await request(server()).patch(url(owner.orgId, admin.user.id)).set('Cookie', admin.cookie).send({ role: 'owner' })).status).toBe(403);
      expect(await roleOf(owner.orgId, owner.user.id)).toBe('owner');
      expect(await roleOf(owner.orgId, admin.user.id)).toBe('admin');
    });

    it('admin no escala: no toca owners/admins ni asigna admin/owner; si gestiona roles bajos', async () => {
      const owner = await register();
      const admin = await join(owner.orgId, Role.admin);
      const admin2 = await join(owner.orgId, Role.admin);
      const viewer = await join(owner.orgId, Role.viewer);
      const patch = (target: Actor, role: string) =>
        request(server()).patch(url(owner.orgId, target.user.id)).set('Cookie', admin.cookie).send({ role });
      expect((await patch(owner, 'viewer')).status).toBe(403);
      expect((await patch(admin2, 'viewer')).status).toBe(403);
      expect((await patch(viewer, 'admin')).status).toBe(403);
      expect((await patch(viewer, 'owner')).status).toBe(403);
      expect((await patch(viewer, 'proposer')).status).toBe(200);
      expect(await roleOf(owner.orgId, owner.user.id)).toBe('owner');
      expect(await roleOf(owner.orgId, viewer.user.id)).toBe('proposer');
    });

    it.each([Role.approver, Role.proposer, Role.viewer])('%s no puede cambiar roles (403)', async (role) => {
      const owner = await register();
      const actor = await join(owner.orgId, role);
      const other = await join(owner.orgId, Role.viewer);
      expect((await request(server()).patch(url(owner.orgId, other.user.id)).set('Cookie', actor.cookie).send({ role: 'approver' })).status).toBe(403);
    });

    it('404: objetivo que no es miembro, y actor de otra organizacion', async () => {
      const owner = await register();
      const stranger = await register();
      expect((await request(server()).patch(url(owner.orgId, stranger.user.id)).set('Cookie', owner.cookie).send({ role: 'viewer' })).status).toBe(404);
      const m = await join(owner.orgId, Role.viewer);
      expect((await request(server()).patch(url(owner.orgId, m.user.id)).set('Cookie', stranger.cookie).send({ role: 'admin' })).status).toBe(404);
      expect(await roleOf(owner.orgId, m.user.id)).toBe('viewer');
    });

    it('siempre >= 1 owner: owner degrada a otro owner; el ultimo no puede degradarse (self=403)', async () => {
      const owner = await register();
      const o2 = await join(owner.orgId, Role.owner);
      expect((await request(server()).patch(url(owner.orgId, o2.user.id)).set('Cookie', owner.cookie).send({ role: 'admin' })).status).toBe(200);
      expect(await owners(owner.orgId)).toBe(1);
      expect((await request(server()).patch(url(owner.orgId, owner.user.id)).set('Cookie', owner.cookie).send({ role: 'admin' })).status).toBe(403);
      expect(await owners(owner.orgId)).toBe(1);
    });

    it('carrera: dos owners se degradan a la vez -> exactamente uno lo logra y queda 1 owner', async () => {
      for (let i = 0; i < 5; i++) {
        const a = await register();
        const b = await join(a.orgId, Role.owner);
        const [r1, r2] = await Promise.all([
          request(server()).patch(url(a.orgId, b.user.id)).set('Cookie', a.cookie).send({ role: 'viewer' }),
          request(server()).patch(url(a.orgId, a.user.id)).set('Cookie', b.cookie).send({ role: 'viewer' }),
        ]);
        expect([r1.status, r2.status].sort()).toEqual([200, 403]); // el segundo ya no es owner (403) -> nunca 0 owners
        expect(await owners(a.orgId)).toBe(1);
      }
    });
  });

  describe('DELETE (quitar / salir)', () => {
    it('owner quita a cualquiera; admin solo a roles bajos', async () => {
      const owner = await register();
      const admin = await join(owner.orgId, Role.admin);
      const admin2 = await join(owner.orgId, Role.admin);
      const viewer = await join(owner.orgId, Role.viewer);
      const del = (who: Actor, target: Actor) => request(server()).delete(url(owner.orgId, target.user.id)).set('Cookie', who.cookie);
      expect((await del(admin, owner)).status).toBe(403);
      expect((await del(admin, admin2)).status).toBe(403);
      expect((await del(admin, viewer)).status).toBe(204);
      expect(await roleOf(owner.orgId, viewer.user.id)).toBeNull();
      expect((await del(owner, admin2)).status).toBe(204);
      expect(await roleOf(owner.orgId, admin2.user.id)).toBeNull();
    });

    it('roles bajos no quitan a otros pero si pueden salir', async () => {
      const owner = await register();
      const prop = await join(owner.orgId, Role.proposer);
      const viewer = await join(owner.orgId, Role.viewer);
      expect((await request(server()).delete(url(owner.orgId, viewer.user.id)).set('Cookie', prop.cookie)).status).toBe(403);
      expect((await request(server()).delete(url(owner.orgId, prop.user.id)).set('Cookie', prop.cookie)).status).toBe(204);
      expect(await roleOf(owner.orgId, prop.user.id)).toBeNull();
    });

    it('el ultimo owner no puede salir (409) ni se puede quitar; con 2 owners uno puede salir', async () => {
      const owner = await register();
      expect((await request(server()).delete(url(owner.orgId, owner.user.id)).set('Cookie', owner.cookie)).status).toBe(409);
      const o2 = await join(owner.orgId, Role.owner);
      expect((await request(server()).delete(url(owner.orgId, o2.user.id)).set('Cookie', o2.cookie)).status).toBe(204);
      expect(await owners(owner.orgId)).toBe(1);
      expect((await request(server()).delete(url(owner.orgId, owner.user.id)).set('Cookie', owner.cookie)).status).toBe(409);
    });

    it('carrera: dos owners salen a la vez -> uno sale y el otro recibe 404/409; queda 1 owner', async () => {
      for (let i = 0; i < 5; i++) {
        const a = await register();
        const b = await join(a.orgId, Role.owner);
        const [r1, r2] = await Promise.all([
          request(server()).delete(url(a.orgId, a.user.id)).set('Cookie', a.cookie),
          request(server()).delete(url(a.orgId, b.user.id)).set('Cookie', b.cookie),
        ]);
        expect([r1.status, r2.status].sort()).toEqual([204, 409]);
        expect(await owners(a.orgId)).toBe(1);
      }
    });

    it('carrera: owner quita a otro owner mientras este lo quita a el -> queda 1 owner', async () => {
      const a = await register();
      const b = await join(a.orgId, Role.owner);
      const [r1, r2] = await Promise.all([
        request(server()).delete(url(a.orgId, b.user.id)).set('Cookie', a.cookie),
        request(server()).delete(url(a.orgId, a.user.id)).set('Cookie', b.cookie),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([204, 404]); // el perdedor ya no es miembro
      expect(await owners(a.orgId)).toBe(1);
    });

    it('404 si el objetivo no es miembro o el actor es de otra organizacion', async () => {
      const owner = await register();
      const stranger = await register();
      expect((await request(server()).delete(url(owner.orgId, stranger.user.id)).set('Cookie', owner.cookie)).status).toBe(404);
      expect((await request(server()).delete(url(owner.orgId, owner.user.id)).set('Cookie', stranger.cookie)).status).toBe(404);
    });
  });

  describe('acceso del usuario quitado', () => {
    it('pierde la organizacion y sus restaurantes en el siguiente request, tambien en /internal; sin 500', async () => {
      const owner = await register();
      const m = await join(owner.orgId, Role.approver);
      // el JWT de `m` lleva como tenant_id por defecto una organizacion; tras quitarlo ya no le pertenece
      const rest = await request(server()).post('/api/v1/restaurants').set('Cookie', owner.cookie).send({ organization_id: owner.orgId, name: 'R1' });
      expect(rest.status).toBe(201);
      expect((await request(server()).get(`/api/v1/restaurants/${rest.body.id}`).set('Cookie', m.cookie)).status).toBe(200);
      const internalOrgs = () =>
        request(server()).get(`/internal/users/${m.user.id}/organizations`).set('X-Service-Token', SERVICE_TOKEN);
      expect((await internalOrgs()).body.items?.length ?? (await internalOrgs()).body.length).toBe(1);

      expect((await request(server()).delete(url(owner.orgId, m.user.id)).set('Cookie', owner.cookie)).status).toBe(204);

      expect((await request(server()).get(url(owner.orgId)).set('Cookie', m.cookie)).status).toBe(404);
      expect((await request(server()).get(`/api/v1/organizations/${owner.orgId}`).set('Cookie', m.cookie)).status).toBe(404);
      expect((await request(server()).get(`/api/v1/restaurants/${rest.body.id}`).set('Cookie', m.cookie)).status).toBe(404);
      const list = await request(server()).get('/api/v1/organizations').set('Cookie', m.cookie);
      expect(list.status).toBe(200);
      expect(list.body).toEqual([]);
      const internal = await internalOrgs();
      expect(internal.status).toBe(200);
      expect(internal.body.items ?? internal.body).toEqual([]);
      const mem = await request(server())
        .get(`/internal/users/${m.user.id}/membership?tenant_id=${owner.orgId}`)
        .set('X-Service-Token', SERVICE_TOKEN);
      expect(mem.status).toBe(404);
      // sin membresias el endpoint de sesion no revienta
      expect((await request(server()).get('/api/v1/auth/me').set('Cookie', m.cookie)).status).toBeLessThan(500);
    });
  });
});
