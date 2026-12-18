import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { PendingAgentCleanup } from '../database/entities';

/** Cliente HTTP minimo (inyectable para tests). Devuelve el status; lanza ante errores de red/timeout. */
export interface AgentHttpClient {
  delete(url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number }>;
}

export const AGENT_HTTP_CLIENT = Symbol('AGENT_HTTP_CLIENT');

export const fetchAgentClient: AgentHttpClient = {
  async delete(url, headers, timeoutMs) {
    const res = await fetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status };
  },
};

export type CleanupOutcome = 'done' | 'pending';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Maximo backoff entre intentos de reconciliacion: 1 h. */
const MAX_RECONCILE_BACKOFF_MS = 3_600_000;

/**
 * Pide al agente borrar los datos de un tenant (conversaciones/mensajes):
 * DELETE {AGENT_URL}/internal/tenants/{id}/data con `X-Service-Token`.
 * - 2xx y 404 (nada que borrar) = exito (idempotente).
 * - Errores (red, 5xx, 401/403...) se reintentan con backoff; si siguen fallando se registra una fila en
 *   `pending_agent_cleanups` y un job periodico la reintenta. Nunca lanza: el borrado en Nest no depende del agente.
 */
@Injectable()
export class AgentCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentCleanupService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectRepository(PendingAgentCleanup) private readonly pending: Repository<PendingAgentCleanup>,
    @Inject(AGENT_HTTP_CLIENT) private readonly http: AgentHttpClient,
  ) {}

  onModuleInit(): void {
    const seconds = this.config.agent.reconcileIntervalSeconds;
    if (seconds <= 0) return;
    this.timer = setInterval(() => void this.reconcilePending(), seconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Borra en el agente con reintentos; si falla definitivamente deja la tarea pendiente. */
  async cleanupTenant(tenantId: string, userId?: string): Promise<CleanupOutcome> {
    const error = await this.tryDelete(tenantId, userId, this.config.agent.retryAttempts);
    if (error === null) return 'done';
    try {
      await this.pending.save(
        this.pending.create({
          tenantId,
          userId: userId ?? null,
          attempts: this.config.agent.retryAttempts,
          lastError: error,
          nextAttemptAt: new Date(Date.now() + this.backoffMs(this.config.agent.retryAttempts)),
        }),
      );
      this.logger.warn(`Agente no confirmo el borrado del tenant ${tenantId}; tarea pendiente registrada (${error})`);
    } catch (err) {
      this.logger.error(`No se pudo registrar la tarea pendiente del tenant ${tenantId}: ${String(err)}`);
    }
    return 'pending';
  }

  /** Reintenta las tareas pendientes vencidas (un intento por tarea y pasada). Devuelve cuantas se resolvieron. */
  async reconcilePending(limit = 50): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let resolved = 0;
    try {
      const due = await this.pending.find({
        where: { nextAttemptAt: LessThanOrEqual(new Date()) },
        order: { nextAttemptAt: 'ASC' },
        take: limit,
      });
      for (const task of due) {
        const error = await this.tryDelete(task.tenantId, task.userId ?? undefined, 1);
        if (error === null) {
          await this.pending.delete(task.id);
          resolved += 1;
        } else {
          const attempts = task.attempts + 1;
          await this.pending.update(task.id, {
            attempts,
            lastError: error,
            nextAttemptAt: new Date(Date.now() + this.backoffMs(attempts)),
          });
        }
      }
    } catch (err) {
      this.logger.error(`Fallo el job de reconciliacion: ${String(err)}`);
    } finally {
      this.running = false;
    }
    return resolved;
  }

  private backoffMs(attempts: number): number {
    const base = Math.max(this.config.agent.retryBaseMs, 1000);
    return Math.min(base * 2 ** Math.max(attempts - 1, 0), MAX_RECONCILE_BACKOFF_MS);
  }

  /** Devuelve null si el agente confirmo (2xx/404) o un mensaje de error tras agotar los intentos. */
  private async tryDelete(tenantId: string, userId: string | undefined, attempts: number): Promise<string | null> {
    const { url, retryBaseMs, timeoutMs } = this.config.agent;
    if (!url) return 'AGENT_URL no configurada';
    if (!this.config.serviceToken) return 'AGENT_CORE_SERVICE_TOKEN no configurado';
    const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
    const target = `${url}/internal/tenants/${encodeURIComponent(tenantId)}/data${query}`;
    let last = 'sin respuesta';
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const { status } = await this.http.delete(target, { 'X-Service-Token': this.config.serviceToken }, timeoutMs);
        if ((status >= 200 && status < 300) || status === 404) return null;
        last = `HTTP ${status}`;
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
      if (attempt < attempts) await sleep(retryBaseMs * 2 ** (attempt - 1));
    }
    return last;
  }
}
