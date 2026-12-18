import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Platform } from '../database/entities';

export type AuditActorKind = 'user' | 'agent' | 'system';

export interface AuditEntry {
  organizationId: string;
  actorKind: AuditActorKind;
  /** Null for `agent`/`system` actors (or when the user is unknown). */
  actorUserId?: string | null;
  /** Dotted verb, e.g. `menu.price_applied`, `meta.connection_disconnected`. */
  action: string;
  entityType: string;
  entityId?: string | null;
  platform?: Platform | null;
  /** Before/after, external ids, results. Secrets are redacted by key name before saving. */
  payload?: Record<string, unknown>;
}

const SECRET_KEY = /token|secret|password|authorization|credential|signed_request|cookie/i;
const REDACTED = '[redacted]';

/** Deep copy with the value of every secret-looking key replaced. Arrays and nesting are walked; depth is capped. */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? REDACTED : redactSecrets(v, depth + 1)]),
    );
  }
  return value;
}

/**
 * Append-only audit trail on `audit_logs` (KAN-280): who did what, to which entity, with what outcome. Rows are only
 * ever inserted. Anything under a key that looks like a secret (token, secret, password, authorization, ...) is
 * redacted before it reaches the database, so a careless caller cannot leak credentials into the log.
 */
@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  async record(entry: AuditEntry): Promise<AuditLog> {
    return this.repo.save(
      this.repo.create({
        organizationId: entry.organizationId,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        platform: entry.platform ?? null,
        payload: redactSecrets(entry.payload ?? {}) as Record<string, unknown>,
      }),
    );
  }
}
