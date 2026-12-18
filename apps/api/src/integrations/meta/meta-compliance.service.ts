import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { MetaConnection, MetaDataDeletionRequest } from '../../database/entities';
import { AuditService } from '../../audit/audit.service';
import { FatalJobError, JobsService } from '../../jobs/jobs.service';
import type { MetaDataDeletionResponseDto, MetaDataDeletionStatusDto } from './meta-compliance.dto';
import { MetaConnectionService } from './meta-connection.service';
import { InvalidSignedRequestError, verifySignedRequest } from './signed-request';

export const META_ERASE_USER_DATA_JOB = 'meta.erase_user_data';

/** Masks a Meta user id for logs: enough to correlate, not to identify. */
const mask = (id: string) => `${id.slice(0, 3)}***(${id.length})`;

/**
 * Meta compliance callbacks (KAN-274): Deauthorize and Data Deletion Request, both required to take the app Live.
 *
 * Deauthorize wipes the tokens and assets of every connection the Meta user authorized; Data Deletion removes those
 * connections entirely (the unique link between a Meta user and Agent Core data is `meta_connections.meta_user_id`).
 */
@Injectable()
export class MetaComplianceService implements OnModuleInit {
  private readonly log = new Logger(MetaComplianceService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectRepository(MetaDataDeletionRequest) private readonly requests: Repository<MetaDataDeletionRequest>,
    @InjectRepository(MetaConnection) private readonly connections: Repository<MetaConnection>,
    private readonly jobs: JobsService,
    private readonly connectionsSvc: MetaConnectionService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.jobs.register(META_ERASE_USER_DATA_JOB, (job) => this.runEraseJob(job.payload));
  }

  /** Meta tells us the user removed the app: revoke what we hold for them. Idempotent. */
  async deauthorize(signedRequest: string): Promise<void> {
    const { user_id } = this.verify(signedRequest);
    await this.revokeConnections(user_id);
    this.log.log(`Meta deauthorize for user ${mask(user_id)}`);
  }

  /** Meta tells us the user asked to delete their data. Returns the status URL + confirmation code Meta expects. */
  async requestDataDeletion(signedRequest: string): Promise<MetaDataDeletionResponseDto> {
    const { user_id } = this.verify(signedRequest);
    if (!this.config.meta.publicBaseUrl) throw new ServiceUnavailableException('Meta no esta configurado (falta AGENT_CORE_META_PUBLIC_BASE_URL)');
    // Meta retries: an open request for the same user is reused instead of creating a second one.
    const open = await this.requests.findOne({ where: { metaUserId: user_id, status: 'pending' }, order: { requestedAt: 'DESC' } });
    const row = open ?? (await this.requests.save(this.requests.create({ confirmationCode: randomBytes(16).toString('hex'), metaUserId: user_id })));
    await this.jobs.enqueue(META_ERASE_USER_DATA_JOB, { code: row.confirmationCode }, { idempotencyKey: row.confirmationCode });
    this.log.log(`Meta data deletion requested for user ${mask(user_id)}`);
    return { url: this.statusUrl(row.confirmationCode), confirmation_code: row.confirmationCode };
  }

  async status(code: string): Promise<MetaDataDeletionStatusDto> {
    const row = await this.requests.findOne({ where: { confirmationCode: code } });
    if (!row) throw new NotFoundException('Solicitud no encontrada');
    return {
      confirmation_code: row.confirmationCode,
      status: row.status,
      requested_at: row.requestedAt.toISOString(),
      completed_at: row.completedAt?.toISOString() ?? null,
    };
  }

  /** Job handler. Marks the request completed once the data is gone; a thrown error is retried with backoff. */
  async runEraseJob(payload: Record<string, unknown>): Promise<void> {
    const row = await this.requests.findOne({ where: { confirmationCode: String(payload.code ?? '') } });
    if (!row) throw new FatalJobError('Data deletion request not found');
    if (row.status === 'completed') return;
    await this.eraseUserData(row.metaUserId);
    await this.requests.update(row.id, { status: 'completed', completedAt: new Date(), lastError: null });
  }

  /** Deletes every connection (and, by cascade, its assets and encrypted tokens) that this Meta user authorized. Audit rows keep ids only. */
  protected async eraseUserData(metaUserId: string): Promise<void> {
    const conns = await this.connections.findBy({ metaUserId });
    for (const c of conns) {
      await this.connections.delete(c.id);
      await this.audit.record({
        organizationId: c.organizationId, actorKind: 'system', action: 'meta.user_data_erased', entityType: 'meta_connection', entityId: c.id,
        payload: { restaurant_id: c.restaurantId, reason: 'data_deletion_request' },
      });
    }
    this.log.log(`Meta data deletion: ${conns.length} connection(s) erased for user ${mask(metaUserId)}`);
  }

  /** The user removed the app on Meta: every connection they authorized is wiped (tokens and assets) and marked `disconnected`. */
  protected async revokeConnections(metaUserId: string): Promise<void> {
    const conns = await this.connections.findBy({ metaUserId });
    for (const c of conns) {
      if (c.status === 'disconnected') continue;
      await this.connectionsSvc.wipe(c);
      await this.audit.record({
        organizationId: c.organizationId, actorKind: 'system', action: 'meta.connection_deauthorized', entityType: 'meta_connection', entityId: c.id,
        payload: { restaurant_id: c.restaurantId },
      });
    }
    this.log.log(`Meta deauthorize: ${conns.length} connection(s) revoked for user ${mask(metaUserId)}`);
  }

  private statusUrl(code: string): string {
    return `${this.config.meta.publicBaseUrl}/api/v1/integrations/meta/data-deletion/status?code=${code}`;
  }

  private verify(signedRequest: string) {
    if (!this.config.meta.enabled) throw new ServiceUnavailableException('Meta no esta configurado (falta AGENT_CORE_META_APP_SECRET)');
    try {
      return verifySignedRequest(signedRequest, this.config.meta.appSecret);
    } catch (e) {
      if (e instanceof InvalidSignedRequestError) throw new BadRequestException('signed_request invalido');
      throw e;
    }
  }
}
