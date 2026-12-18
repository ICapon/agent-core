import { ExecutionContext, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/configuration';
import { Role } from '../database/entities';
import { InternalService } from './internal.service';
import { ServiceTokenGuard } from './service-token.guard';

const ctx = (headers: Record<string, string | string[]>) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

describe('loadConfig.serviceToken', () => {
  it('lee AGENT_CORE_SERVICE_TOKEN y por defecto es vacio', () => {
    expect(loadConfig({}).serviceToken).toBe('');
    expect(loadConfig({ AGENT_CORE_SERVICE_TOKEN: 'abc' }).serviceToken).toBe('abc');
  });
});

describe('ServiceTokenGuard', () => {
  const guard = (token: string) => new ServiceTokenGuard(loadConfig({ AGENT_CORE_SERVICE_TOKEN: token }));

  it('sin header -> 401', () => {
    expect(() => guard('secret').canActivate(ctx({}))).toThrow(UnauthorizedException);
  });

  it('token incorrecto -> 403', () => {
    expect(() => guard('secret').canActivate(ctx({ 'x-service-token': 'nope' }))).toThrow(ForbiddenException);
  });

  it('token correcto -> permite', () => {
    expect(guard('secret').canActivate(ctx({ 'x-service-token': 'secret' }))).toBe(true);
  });

  it('falla cerrado: sin token configurado, ningun header pasa (403)', () => {
    expect(() => guard('').canActivate(ctx({ 'x-service-token': 'anything' }))).toThrow(ForbiddenException);
    expect(() => guard('').canActivate(ctx({}))).toThrow(UnauthorizedException);
  });
});

describe('InternalService', () => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  const repos = { findOne: jest.fn(), find: jest.fn() };
  const service = new InternalService({ getRepository: () => repos } as never);

  beforeEach(() => {
    repos.findOne.mockReset();
    repos.find.mockReset();
  });

  it('getTenant mapea la organizacion', async () => {
    repos.findOne.mockResolvedValue({ id: tenantId, name: 'Sol', type: 'restaurant', createdAt: new Date('2026-01-01T00:00:00Z') });
    await expect(service.getTenant(tenantId)).resolves.toEqual({
      id: tenantId,
      name: 'Sol',
      type: 'restaurant',
      created_at: '2026-01-01T00:00:00.000Z',
      archived_at: null,
    });
  });

  it('getTenant -> 404 si no existe', async () => {
    repos.findOne.mockResolvedValue(null);
    await expect(service.getTenant(tenantId)).rejects.toThrow(NotFoundException);
  });

  it('listRestaurants -> 404 si el tenant no existe', async () => {
    repos.findOne.mockResolvedValue(null);
    await expect(service.listRestaurants(tenantId)).rejects.toThrow(NotFoundException);
    expect(repos.find).not.toHaveBeenCalled();
  });

  it('listRestaurants mapea las filas', async () => {
    repos.findOne.mockResolvedValue({ id: tenantId, name: 'Sol', type: 'restaurant', createdAt: new Date() });
    repos.find.mockResolvedValue([{ id: 'r1', organizationId: tenantId, name: 'A', currency: 'MXN', timezone: 'America/Mexico_City' }]);
    await expect(service.listRestaurants(tenantId)).resolves.toEqual([
      { id: 'r1', tenant_id: tenantId, name: 'A', currency: 'MXN', timezone: 'America/Mexico_City', archived_at: null },
    ]);
    expect(repos.find.mock.calls[0][0].where).toHaveProperty('archivedAt');
    await service.listRestaurants(tenantId, true);
    expect(repos.find.mock.calls[1][0].where).toEqual({ organizationId: tenantId });
  });

  it('getRestaurant filtra por tenant, ordena sucursales y mapea', async () => {
    const restId = randomUUID();
    repos.findOne.mockResolvedValue({
      id: restId, organizationId: tenantId, name: 'A', currency: 'MXN', timezone: 'UTC', archivedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      branches: [
        { id: 'b2', restaurantId: restId, name: 'Norte', address: null, hours: {}, createdAt: new Date('2026-01-03T00:00:00Z') },
        { id: 'b1', restaurantId: restId, name: 'Centro', address: 'x', hours: {}, createdAt: new Date('2026-01-02T00:00:00Z') },
      ],
    });
    const r = await service.getRestaurant(tenantId, restId);
    expect(repos.findOne.mock.calls[0][0].where).toEqual({ id: restId, organizationId: tenantId });
    expect(r.branches.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(r.archived_at).toBeNull();
  });

  it('getRestaurant -> 404 si no existe en el tenant', async () => {
    repos.findOne.mockResolvedValue(null);
    await expect(service.getRestaurant(tenantId, randomUUID())).rejects.toThrow(NotFoundException);
  });

  it('getMembership filtra por tenant solo si se indica', async () => {
    repos.findOne.mockResolvedValue({ userId, organizationId: tenantId, role: Role.owner });
    await expect(service.getMembership(userId)).resolves.toEqual({ user_id: userId, tenant_id: tenantId, role: Role.owner });
    expect(repos.findOne.mock.calls[0][0].where).toEqual({ userId });
    await service.getMembership(userId, tenantId);
    expect(repos.findOne.mock.calls[1][0].where).toEqual({ userId, organizationId: tenantId });
  });

  it('getMembership -> 404 si no hay', async () => {
    repos.findOne.mockResolvedValue(null);
    await expect(service.getMembership(userId)).rejects.toThrow(NotFoundException);
  });
});
