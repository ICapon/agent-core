import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Branch, ConnectionStatus, MenuVersion, Membership, Platform, PlatformAccount, Organization, Restaurant, Role, User } from '../src/database/entities';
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
  let restaurantId: string;
  let archivedRestaurantId: string;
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
    const org = await ds.getRepository(Organization).save({ name: 'Taqueria El Sol', settings: {} });
    const empty = await ds.getRepository(Organization).save({ name: 'Sin marcas', settings: {} });
    const user = await ds
      .getRepository(User)
      .save({ email: `internal-${randomUUID()}@example.com`, name: 'Ana', passwordHash: 'x' });
    await ds.getRepository(Membership).save({ userId: user.id, organizationId: org.id, role: Role.owner });
    await ds.getRepository(Restaurant).save({ organizationId: org.id, name: 'El Sol Centro' });
    await ds.getRepository(Restaurant).save({ organizationId: org.id, name: 'El Sol Norte', currency: 'USD', timezone: 'UTC' });
    const other = await ds.getRepository(Organization).save({ name: 'Otro cliente', settings: {} });
    const archivedOrg = await ds.getRepository(Organization).save({ name: 'Cliente viejo', settings: {}, archivedAt: new Date() });
    await ds.getRepository(Membership).save({ userId: user.id, organizationId: archivedOrg.id, role: Role.viewer });
    const centro = await ds.getRepository(Restaurant).findOneByOrFail({ organizationId: org.id, name: 'El Sol Centro' });
    await ds.getRepository(Branch).save({ restaurantId: centro.id, name: 'Sucursal A', address: 'Av. 1' });
    await ds.getRepository(Branch).save({ restaurantId: centro.id, name: 'Sucursal B' });
    const old = await ds.getRepository(Restaurant).save({ organizationId: org.id, name: 'El Sol Viejo', archivedAt: new Date() });
    restaurantId = centro.id;
    archivedRestaurantId = old.id;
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
      `/internal/tenants/${randomUUID()}/restaurants`,
      `/internal/users/${randomUUID()}/membership`,
      `/internal/users/${randomUUID()}/organizations`,
      `/internal/tenants/${randomUUID()}/restaurants/${randomUUID()}`,
      `/internal/tenants/${randomUUID()}/restaurants/${randomUUID()}/platform-connections`,
      `/internal/tenants/${randomUUID()}/restaurants/${randomUUID()}/menu`,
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
      await get(`/internal/tenants/${tenantId}/restaurants/${restaurantId}`, 'wrong').expect(403);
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
        name: 'Taqueria El Sol',
        type: 'restaurant',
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

  describe('GET /internal/tenants/:id/restaurants', () => {
    it('200 con los restaurantes ordenados por alta', async () => {
      const res = await get(`/internal/tenants/${tenantId}/restaurants`).expect(200);
      expect(res.body.items.map((r: { name: string }) => r.name)).toEqual(['El Sol Centro', 'El Sol Norte']);
      expect(res.body.items[0]).toEqual({
        id: expect.any(String),
        tenant_id: tenantId,
        name: 'El Sol Centro',
        currency: 'MXN',
        timezone: 'America/Mexico_City',
        archived_at: null,
      });
    });

    it('oculta archivados por defecto y los incluye con include_archived=true', async () => {
      const res = await get(`/internal/tenants/${tenantId}/restaurants?include_archived=true`).expect(200);
      expect(res.body.items.map((r: { name: string }) => r.name)).toEqual(['El Sol Centro', 'El Sol Norte', 'El Sol Viejo']);
      expect(res.body.items[2].archived_at).toEqual(expect.any(String));
    });

    it('200 con lista vacia si el tenant no tiene restaurantes', async () => {
      const res = await get(`/internal/tenants/${emptyTenantId}/restaurants`).expect(200);
      expect(res.body).toEqual({ items: [] });
    });

    it('404 si el tenant no existe', async () => {
      await get(`/internal/tenants/${randomUUID()}/restaurants`).expect(404);
    });
  });

  describe('GET /internal/tenants/:id/restaurants/:rid', () => {
    it('200 con sucursales', async () => {
      const res = await get(`/internal/tenants/${tenantId}/restaurants/${restaurantId}`).expect(200);
      expect(res.body).toMatchObject({ id: restaurantId, tenant_id: tenantId, name: 'El Sol Centro', archived_at: null });
      expect(res.body.branches.map((b: { name: string }) => b.name)).toEqual(['Sucursal A', 'Sucursal B']);
      expect(res.body.branches[0]).toEqual({
        id: expect.any(String), restaurant_id: restaurantId, name: 'Sucursal A', address: 'Av. 1', hours: expect.any(Object),
      });
    });

    it('200 para un restaurante archivado (con archived_at)', async () => {
      const res = await get(`/internal/tenants/${tenantId}/restaurants/${archivedRestaurantId}`).expect(200);
      expect(res.body.archived_at).toEqual(expect.any(String));
      expect(res.body.branches).toEqual([]);
    });

    it('aislamiento: 404 si el restaurante es de otro tenant', async () => {
      const res = await get(`/internal/tenants/${otherTenantId}/restaurants/${restaurantId}`).expect(404);
      expect(res.body).toEqual({ detail: 'Restaurante no encontrado' });
    });

    it('404 si no existe y 422 con UUID invalido', async () => {
      await get(`/internal/tenants/${tenantId}/restaurants/${randomUUID()}`).expect(404);
      await get(`/internal/tenants/${tenantId}/restaurants/nope`).expect(422);
    });
  });

  describe('GET /internal/tenants/:id/restaurants/:rid/platform-connections', () => {
    it('200 con estado por sucursal, sin credenciales ni tokens; aislamiento de tenant', async () => {
      const branches = await ds.getRepository(Branch).find({ where: { restaurantId }, order: { name: 'ASC' } });
      await ds.getRepository(PlatformAccount).save({
        branchId: branches[0].id, platform: Platform.uber_eats, status: ConnectionStatus.connected,
        externalStoreId: 'store-1', connectedAt: new Date('2026-11-26T15:00:00.000Z'),
        credentialsEncrypted: Buffer.from('SECRETO-TOKEN'), lastError: null,
      });
      const res = await get(`/internal/tenants/${tenantId}/restaurants/${restaurantId}/platform-connections`).expect(200);
      expect(res.body.items).toEqual([
        {
          branch_id: branches[0].id, platform: 'uber_eats', status: 'connected', external_store_id: 'store-1',
          connected_at: '2026-11-26T15:00:00.000Z', last_sync_at: null, last_error: null,
        },
      ]);
      expect(JSON.stringify(res.body)).not.toMatch(/SECRETO|credential|token/i);
      await get(`/internal/tenants/${otherTenantId}/restaurants/${restaurantId}/platform-connections`).expect(404);
    });

    it('200 lista vacia sin cuentas; 404 si no existe; 422 con UUID invalido', async () => {
      const r = await ds.getRepository(Restaurant).findOneByOrFail({ organizationId: tenantId, name: 'El Sol Norte' });
      expect((await get(`/internal/tenants/${tenantId}/restaurants/${r.id}/platform-connections`).expect(200)).body).toEqual({ items: [] });
      await get(`/internal/tenants/${tenantId}/restaurants/${randomUUID()}/platform-connections`).expect(404);
      await get(`/internal/tenants/${tenantId}/restaurants/nope/platform-connections`).expect(422);
    });
  });

  describe('GET /internal/tenants/:id/restaurants/:rid/menu', () => {
    const snap = (price: string) => ({
      categories: [{ externalId: 'c1', name: 'Tacos', position: 0 }],
      items: [{ externalId: 'i1', name: 'Taco de birria', description: null, categoryExternalId: 'c1', categoryName: 'Tacos', price, currency: 'MXN', available: null }],
    });

    it('200 con el ultimo snapshot por sucursal, sin payload crudo; filtra por branch_id; aislamiento de tenant', async () => {
      const [a, b] = await ds.getRepository(Branch).find({ where: { restaurantId }, order: { name: 'ASC' } });
      const save = (branchId: string, number: number, price: string) =>
        ds.getRepository(MenuVersion).save({
          restaurantId, branchId, platform: Platform.uber_eats, number, snapshot: snap(price), raw: { secreto: 'CRUDO' },
          contentHash: `h${number}${branchId}`, diff: null, syncedAt: new Date('2026-11-27T20:00:00.000Z'), proposalId: null, note: null,
        });
      await save(a.id, 1, '80.00');
      await save(a.id, 2, '89.00');
      const url = `/internal/tenants/${tenantId}/restaurants/${restaurantId}/menu`;
      await save(b.id, 1, '70.00');
      const res = await get(url).expect(200);
      expect(res.body.items).toHaveLength(2);
      expect(res.body.items[0]).toMatchObject({ branch_id: a.id, platform: 'uber_eats', version: 2, synced_at: '2026-11-27T20:00:00.000Z' });
      expect(res.body.items[0].items[0]).toMatchObject({ name: 'Taco de birria', price: '89.00', currency: 'MXN' });
      expect(res.body.items[1]).toMatchObject({ branch_id: b.id, version: 1 });
      expect(JSON.stringify(res.body)).not.toMatch(/CRUDO|secreto|raw/i);
      const one = await get(`${url}?branch_id=${b.id}`).expect(200);
      expect(one.body.items.map((m: { branch_id: string }) => m.branch_id)).toEqual([b.id]);
      await get(`/internal/tenants/${otherTenantId}/restaurants/${restaurantId}/menu`).expect(404);
    });

    it('200 lista vacia sin menus; 404 si no existe; 422 con UUID invalido', async () => {
      const r = await ds.getRepository(Restaurant).findOneByOrFail({ organizationId: tenantId, name: 'El Sol Norte' });
      expect((await get(`/internal/tenants/${tenantId}/restaurants/${r.id}/menu`).expect(200)).body).toEqual({ items: [] });
      await get(`/internal/tenants/${tenantId}/restaurants/${randomUUID()}/menu`).expect(404);
      await get(`/internal/tenants/${tenantId}/restaurants/nope/menu`).expect(422);
      await get(`/internal/tenants/${tenantId}/restaurants/${restaurantId}/menu?branch_id=nope`).expect(422);
    });
  });

  describe('GET /internal/users/:id/organizations', () => {
    it('200 con clientes del usuario, rol y conteos; oculta archivados', async () => {
      const res = await get(`/internal/users/${userId}/organizations`).expect(200);
      expect(res.body.items).toEqual([
        {
          id: tenantId, name: 'Taqueria El Sol', type: 'restaurant', role: 'owner',
          restaurant_count: 2, branch_count: 2, archived_at: null, created_at: expect.any(String),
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
