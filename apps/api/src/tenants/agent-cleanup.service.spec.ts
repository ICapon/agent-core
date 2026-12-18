import type { Repository } from 'typeorm';
import { loadConfig } from '../config/configuration';
import type { PendingAgentCleanup } from '../database/entities';
import { AgentCleanupService, type AgentHttpClient } from './agent-cleanup.service';

const TENANT = '3f2b8c1e-5d7a-4c61-9a0e-1b2c3d4e5f60';

function setup(responses: Array<number | Error>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const queue = [...responses];
  const http: AgentHttpClient = {
    async delete(url, headers) {
      calls.push({ url, headers });
      const next = queue.shift() ?? 500;
      if (next instanceof Error) throw next;
      return { status: next };
    },
  };
  const rows: PendingAgentCleanup[] = [];
  const repo = {
    create: (v: Partial<PendingAgentCleanup>) => v as PendingAgentCleanup,
    save: jest.fn(async (v: PendingAgentCleanup) => {
      rows.push(v);
      return v;
    }),
    find: jest.fn(async () => [...rows]),
    delete: jest.fn(async (id: string) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
    }),
    update: jest.fn(async (id: string, patch: Partial<PendingAgentCleanup>) => {
      Object.assign(rows.find((r) => r.id === id) ?? {}, patch);
    }),
  } as unknown as Repository<PendingAgentCleanup>;
  const config = loadConfig({
    AGENT_URL: 'http://agent:8200/',
    AGENT_CORE_SERVICE_TOKEN: 'tok',
    AGENT_CORE_AGENT_CLEANUP_BACKOFF_MS: '1',
    AGENT_CORE_AGENT_CLEANUP_RECONCILE_SECONDS: '0',
  });
  return { service: new AgentCleanupService(config, repo, http), calls, rows, repo };
}

describe('AgentCleanupService', () => {
  it('llama DELETE /internal/tenants/{id}/data con X-Service-Token', async () => {
    const { service, calls } = setup([204]);
    await expect(service.cleanupTenant(TENANT)).resolves.toBe('done');
    expect(calls).toEqual([
      { url: `http://agent:8200/internal/tenants/${TENANT}/data`, headers: { 'X-Service-Token': 'tok' } },
    ]);
  });

  it('incluye user_id cuando se pide', async () => {
    const { service, calls } = setup([200]);
    await service.cleanupTenant(TENANT, 'u-1');
    expect(calls[0].url).toBe(`http://agent:8200/internal/tenants/${TENANT}/data?user_id=u-1`);
  });

  it('404 del agente = exito (idempotente), sin reintentos ni pendiente', async () => {
    const { service, calls, rows } = setup([404]);
    await expect(service.cleanupTenant(TENANT)).resolves.toBe('done');
    expect(calls).toHaveLength(1);
    expect(rows).toHaveLength(0);
  });

  it('reintenta hasta 3 veces y tiene exito si el agente se recupera', async () => {
    const { service, calls, rows } = setup([503, new Error('ECONNREFUSED'), 204]);
    await expect(service.cleanupTenant(TENANT)).resolves.toBe('done');
    expect(calls).toHaveLength(3);
    expect(rows).toHaveLength(0);
  });

  it('si falla 3 veces registra la tarea pendiente y no lanza', async () => {
    const { service, calls, rows } = setup([500, 502, new Error('timeout')]);
    await expect(service.cleanupTenant(TENANT)).resolves.toBe('pending');
    expect(calls).toHaveLength(3);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: TENANT, userId: null, attempts: 3, lastError: 'timeout' });
  });

  it('sin AGENT_URL deja la tarea pendiente sin llamar', async () => {
    const { calls, rows, repo } = setup([]);
    const svc = new AgentCleanupService(loadConfig({ AGENT_CORE_SERVICE_TOKEN: 'tok' }), repo, {
      delete: async () => {
        throw new Error('no deberia llamarse');
      },
    });
    await expect(svc.cleanupTenant(TENANT)).resolves.toBe('pending');
    expect(calls).toHaveLength(0);
    expect(rows[0].lastError).toMatch(/AGENT_URL/);
  });

  it('el job reintenta las pendientes: borra las resueltas y reprograma las que fallan', async () => {
    const { service, rows } = setup([500, 500, 500, 500, 500, 500, 404, 500]);
    await service.cleanupTenant(TENANT);
    await service.cleanupTenant('b0b0b0b0-0000-4000-8000-000000000001');
    rows.forEach((r, i) => (r.id = `row-${i}`));
    expect(rows).toHaveLength(2);
    // ahora: primera pendiente -> 404 (resuelta), segunda -> 500 (sigue pendiente)
    await expect(service.reconcilePending()).resolves.toBe(1);
    expect(rows).toHaveLength(1);
    expect(rows[0].attempts).toBe(3 + 1);
  });
});
