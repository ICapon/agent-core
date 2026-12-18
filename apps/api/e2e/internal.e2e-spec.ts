import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Membership, Organization, Role, User } from '../src/database/entities';
import { createTestApp, TestApp } from './support/test-app';

const TOKEN = 'e2e-service-token-0123456789';

describe('/internal (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  let tenantId: string;
  let emptyTenantId: string;
  let userId: string;
  let otherTenantId: string;
  let archivedOrgId: string;
  const server = () => app.getHttpServer();
  const get = (path: string, token: string | null = TOKEN) => {
    const r = request(server()).get(path);
    return token === null ? r : r.set('X-Service-Token', token);
  };

  beforeAll(async () => {
    process.env.AGENT_CORE_SERVICE_TOKEN = TOKEN;
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
    const org = await ds.getRepository(Organization).save({ name: 'Acme Corp', settings: {} });
    const empty = await ds.getRepository(Organization).save({ name: 'Sin miembros', settings: {} });
    const user = await ds
      .getRepository(User)
      .save({ email: `internal-${randomUUID()}@example.com`, name: 'Ana', passwordHash: 'x' });
    await ds.getRepository(Membership).save({ userId: user.id, organizationId: org.id, role: Role.owner });
    const other = await ds.getRepository(Organization).save({ name: 'Otro cliente', settings: {} });
    const archivedOrg = await ds.getRepository(Organization).save({ name: 'Cliente viejo', settings: {}, archivedAt: new Date() });
    await ds.getRepository(Membership).save({ userId: user.id, organizationId: archivedOrg.id, role: Role.viewer });
    archivedOrgId = archivedOrg.id;
    otherTenantId = other.id;
    tenantId = org.id;
    emptyTenantId = empty.id;
    userId = user.id;
  });

  afterAll(async () => {
    await t.close();
    delete process.env.AGENT_CORE_SERVICE_TOKEN;
  });

  describe('token de servicio', () => {
    it.each([
      `/internal/tenants/${randomUUID()}`,
      `/internal/users/${randomUUID()}/membership`,
      `/internal/users/${randomUUID()}/organizations`,
    ])('GET %s sin header -> 401', async (path) => {
      const res = await get(path, null).expect(401);
      expect(res.body).toEqual({ detail: 'Falta el token de servicio' });
    });

    it('token incorrecto -> 403', async () => {
      const res = await get(`/internal/tenants/${tenantId}`, 'wrong').expect(403);
      expect(res.body).toEqual({ detail: 'Token de servicio invalido' });
    });

    it('token vacio -> 401 y token incorrecto -> 403 en los endpoints nuevos', async () => {
      await get(`/internal/users/${userId}/organizations`, '').expect(401);
      await get(`/internal/users/${userId}/organizations`, 'wrong').expect(403);
      await get(`/internal/users/${userId}/membership`, 'wrong').expect(403);
    });

    it('no se sirve bajo /api/v1', async () => {
      await get(`/api/v1/internal/tenants/${tenantId}`).expect(404);
    });
  });

  describe('GET /internal/tenants/:id', () => {
    it('200 con el tenant', async () => {
      const res = await get(`/internal/tenants/${tenantId}`).expect(200);
      expect(res.body).toEqual({
        id: tenantId,
        name: 'Acme Corp',
        created_at: expect.any(String),
        archived_at: null,
      });
    });

    it('404 si no existe', async () => {
      const res = await get(`/internal/tenants/${randomUUID()}`).expect(404);
      expect(res.body).toEqual({ detail: 'Tenant no encontrado' });
    });

    it('422 si el id no es UUID', async () => {
      await get('/internal/tenants/not-a-uuid').expect(422);
    });
  });

  describe('GET /internal/users/:id/organizations', () => {
    it('200 con clientes del usuario, rol; oculta archivados', async () => {
      const res = await get(`/internal/users/${userId}/organizations`).expect(200);
      expect(res.body.items).toEqual([
        {
          id: tenantId, name: 'Acme Corp', role: 'owner',
          archived_at: null, created_at: expect.any(String),
        },
      ]);
    });

    it('include_archived=true incluye clientes archivados', async () => {
      const res = await get(`/internal/users/${userId}/organizations?include_archived=true`).expect(200);
      expect(res.body.items.map((o: { id: string }) => o.id)).toEqual([tenantId, archivedOrgId]);
    });

    it('aislamiento: solo clientes del usuario; vacio si no tiene', async () => {
      const res = await get(`/internal/users/${userId}/organizations?include_archived=true`).expect(200);
      expect(res.body.items.map((o: { id: string }) => o.id)).not.toContain(otherTenantId);
      const lone = await ds
        .getRepository(User)
        .save({ email: `lone-${randomUUID()}@example.com`, name: 'Sin clientes', passwordHash: 'x' });
      expect((await get(`/internal/users/${lone.id}/organizations`).expect(200)).body).toEqual({ items: [] });
      const nf = await get(`/internal/users/${randomUUID()}/organizations`).expect(404);
      expect(nf.body).toEqual({ detail: 'Usuario no encontrado' });
    });

    it('422 con UUID invalido', async () => {
      await get('/internal/users/nope/organizations').expect(422);
    });
  });

  describe('GET /internal/users/:id/membership', () => {
    it('200 con tenant y rol', async () => {
      const res = await get(`/internal/users/${userId}/membership`).expect(200);
      expect(res.body).toEqual({ user_id: userId, tenant_id: tenantId, role: 'owner' });
    });

    it('200 filtrando por tenant_id y 404 si no pertenece a ese tenant', async () => {
      await get(`/internal/users/${userId}/membership?tenant_id=${tenantId}`).expect(200);
      await get(`/internal/users/${userId}/membership?tenant_id=${emptyTenantId}`).expect(404);
    });

    it('404 si el usuario no tiene membresia', async () => {
      await get(`/internal/users/${randomUUID()}/membership`).expect(404);
    });

    it('422 con UUID invalido (path o query)', async () => {
      await get('/internal/users/nope/membership').expect(422);
      await get(`/internal/users/${userId}/membership?tenant_id=nope`).expect(422);
    });
  });

  it('falla cerrado: sin AGENT_CORE_SERVICE_TOKEN configurado todo da 403', async () => {
    delete process.env.AGENT_CORE_SERVICE_TOKEN;
    const closed = await createTestApp();
    try {
      await request(closed.app.getHttpServer())
        .get(`/internal/tenants/${tenantId}`)
        .set('X-Service-Token', TOKEN)
        .expect(403);
    } finally {
      await closed.close();
      process.env.AGENT_CORE_SERVICE_TOKEN = TOKEN;
    }
  });
});
