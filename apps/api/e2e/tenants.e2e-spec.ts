import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AgentCleanupService, fetchAgentClient } from '../src/tenants/agent-cleanup.service';
import { Membership, Organization, PendingAgentCleanup, Restaurant, Role, User } from '../src/database/entities';
import { cookieValue, createTestApp, TestApp } from './support/test-app';

const SERVICE_TOKEN = 'e2e-service-token-0123456789';
const ACCESS = 'agent_core_access_token';

/**
 * Agente FALSO (servidor HTTP) que valida metodo, ruta y X-Service-Token como el real
 * (apps/agent/src/agent_core/api/internal.py) y guarda "conversaciones" por tenant en memoria.
 * El test de contrato real (CONTRACT_AGENT_URL) esta al final de este archivo.
 */
class FakeAgent {
  conversations = new Map<string, string[]>();
  requests: Array<{ method: string; url: string; token?: string }> = [];
  mode: 'ok' | 'down' = 'ok';
  private server!: Server;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const token = req.headers['x-service-token'] as string | undefined;
      this.requests.push({ method: req.method ?? '', url: req.url ?? '', token });
      const m = /^\/internal\/tenants\/([^/]+)\/data(\?.*)?$/.exec(req.url ?? '');
      if (this.mode === 'down') return res.writeHead(503).end();
      if (req.method !== 'DELETE' || !m) return res.writeHead(404).end();
      if (!token) return res.writeHead(401).end();
      if (token !== SERVICE_TOKEN) return res.writeHead(403).end();
      const had = this.conversations.delete(m[1]);
      res.writeHead(had ? 200 : 404).end();
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop = () => new Promise<void>((r) => this.server.close(() => r()));
}

describe('DELETE /api/v1/tenants/:id (e2e)', () => {
  const agent = new FakeAgent();
  let t: TestApp;
  let app: INestApplication;
  let ds: DataSource;
  const server = () => app.getHttpServer();

  async function register() {
    const email = `tenant-${randomUUID()}@example.com`;
    const res = await request(server()).post('/api/v1/auth/register').send({ name: 'Ana', email, password: 'password-123' });
    expect(res.status).toBe(201);
    const cookie = `${ACCESS}=${cookieValue(res, ACCESS)}`;
    const user = await ds.getRepository(User).findOneByOrFail({ email });
    const membership = await ds.getRepository(Membership).findOneByOrFail({ userId: user.id });
    return { cookie, user, tenantId: membership.organizationId };
  }

  beforeAll(async () => {
    await agent.start();
    process.env.AGENT_URL = agent.url;
    process.env.AGENT_CORE_SERVICE_TOKEN = SERVICE_TOKEN;
    process.env.AGENT_CORE_AGENT_CLEANUP_BACKOFF_MS = '1';
    process.env.AGENT_CORE_AGENT_CLEANUP_RECONCILE_SECONDS = '0';
    t = await createTestApp();
    app = t.app;
    ds = t.ds;
  });

  afterAll(async () => {
    await t.close();
    await agent.stop();
    for (const k of ['AGENT_URL', 'AGENT_CORE_SERVICE_TOKEN', 'AGENT_CORE_AGENT_CLEANUP_BACKOFF_MS', 'AGENT_CORE_AGENT_CLEANUP_RECONCILE_SECONDS']) {
      delete process.env[k];
    }
  });

  beforeEach(() => {
    agent.mode = 'ok';
    agent.requests = [];
  });

  it('401 sin sesion', async () => {
    const res = await request(server()).delete(`/api/v1/tenants/${randomUUID()}`);
    expect(res.status).toBe(401);
  });

  it('422 con id invalido', async () => {
    const { cookie } = await register();
    const res = await request(server()).delete('/api/v1/tenants/no-es-uuid').set('Cookie', cookie);
    expect(res.status).toBe(422);
  });

  it('403 si el tenant no es el de la sesion', async () => {
    const a = await register();
    const b = await register();
    const res = await request(server()).delete(`/api/v1/tenants/${b.tenantId}`).set('Cookie', a.cookie);
    expect(res.status).toBe(403);
    expect(await ds.getRepository(Organization).existsBy({ id: b.tenantId })).toBe(true);
    expect(agent.requests).toHaveLength(0);
  });

  it('403 si el usuario no es owner', async () => {
    const a = await register();
    await ds.getRepository(Membership).update({ userId: a.user.id, organizationId: a.tenantId }, { role: Role.admin });
    const res = await request(server()).delete(`/api/v1/tenants/${a.tenantId}`).set('Cookie', a.cookie);
    expect(res.status).toBe(403);
    expect(await ds.getRepository(Organization).existsBy({ id: a.tenantId })).toBe(true);
  });

  it('404 si la organizacion ya no existe', async () => {
    const a = await register();
    await ds.getRepository(Organization).delete(a.tenantId);
    const res = await request(server()).delete(`/api/v1/tenants/${a.tenantId}`).set('Cookie', a.cookie);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Tenant no encontrado' });
  });

  it('204: borra la organizacion y sus datos en Nest y el agente no conserva conversaciones del tenant', async () => {
    const a = await register();
    const other = await register();
    await ds.getRepository(Restaurant).save({ organizationId: a.tenantId, name: 'El Sol' });
    agent.conversations.set(a.tenantId, ['conv-1', 'conv-2']);
    agent.conversations.set(other.tenantId, ['conv-x']);

    const res = await request(server()).delete(`/api/v1/tenants/${a.tenantId}`).set('Cookie', a.cookie);

    expect(res.status).toBe(204);
    // Nest: organizacion, memberships y restaurantes (cascade) eliminados
    expect(await ds.getRepository(Organization).existsBy({ id: a.tenantId })).toBe(false);
    expect(await ds.getRepository(Membership).countBy({ organizationId: a.tenantId })).toBe(0);
    expect(await ds.getRepository(Restaurant).countBy({ organizationId: a.tenantId })).toBe(0);
    // Agente: metodo, ruta y token correctos; sin conversaciones del tenant; las de otro tenant intactas
    expect(agent.requests).toEqual([
      { method: 'DELETE', url: `/internal/tenants/${a.tenantId}/data`, token: SERVICE_TOKEN },
    ]);
    expect(agent.conversations.has(a.tenantId)).toBe(false);
    expect(agent.conversations.get(other.tenantId)).toEqual(['conv-x']);
    expect(await ds.getRepository(PendingAgentCleanup).countBy({ tenantId: a.tenantId })).toBe(0);
  });

  it('204 aunque el agente este caido: registra pending_agent_cleanups y la reconciliacion lo completa', async () => {
    const a = await register();
    agent.mode = 'down';
    agent.conversations.set(a.tenantId, ['conv-1']);

    const res = await request(server()).delete(`/api/v1/tenants/${a.tenantId}`).set('Cookie', a.cookie);

    expect(res.status).toBe(204);
    expect(await ds.getRepository(Organization).existsBy({ id: a.tenantId })).toBe(false);
    expect(agent.requests).toHaveLength(3); // 3 intentos con backoff
    const pending = await ds.getRepository(PendingAgentCleanup).findBy({ tenantId: a.tenantId });
    expect(pending).toHaveLength(1);
    expect(pending[0].lastError).toBe('HTTP 503');
    expect(agent.conversations.has(a.tenantId)).toBe(true);

    // el agente se recupera y corre el job de reconciliacion (se fuerza el vencimiento)
    agent.mode = 'ok';
    await ds.getRepository(PendingAgentCleanup).update({ tenantId: a.tenantId }, { nextAttemptAt: new Date(0) });
    const resolved = await app.get(AgentCleanupService).reconcilePending();
    expect(resolved).toBeGreaterThanOrEqual(1);
    expect(await ds.getRepository(PendingAgentCleanup).countBy({ tenantId: a.tenantId })).toBe(0);
    expect(agent.conversations.has(a.tenantId)).toBe(false);
  });
});

/**
 * Contrato contra el agente REAL: solo corre si CONTRACT_AGENT_URL esta definida
 * (p.ej. CONTRACT_AGENT_URL=http://localhost:8200 AGENT_CORE_SERVICE_TOKEN=... con el agente levantado).
 * Verifica que el agente acepta el metodo/ruta/token que usa Nest (un tenant inexistente responde 404 = exito).
 */
const contractUrl = process.env.CONTRACT_AGENT_URL;
(contractUrl ? describe : describe.skip)('contrato con el agente real (CONTRACT_AGENT_URL)', () => {
  it('DELETE /internal/tenants/{id}/data con X-Service-Token es aceptado (2xx/404) y sin token es 401/403', async () => {
    const token = process.env.CONTRACT_SERVICE_TOKEN ?? process.env.AGENT_CORE_SERVICE_TOKEN ?? '';
    const url = `${contractUrl}/internal/tenants/${randomUUID()}/data`;
    const ok = await fetchAgentClient.delete(url, { 'X-Service-Token': token }, 5000);
    expect([200, 204, 404]).toContain(ok.status);
    const denied = await fetchAgentClient.delete(url, {}, 5000);
    expect([401, 403]).toContain(denied.status);
  });
});
