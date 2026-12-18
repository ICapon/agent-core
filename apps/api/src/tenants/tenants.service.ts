import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MediaService } from '../media/media.service';
import { Membership, Organization, Role } from '../database/entities';
import { AgentCleanupService, CleanupOutcome } from './agent-cleanup.service';

@Injectable()
export class TenantsService {
  constructor(
    @InjectRepository(Organization) private readonly orgs: Repository<Organization>,
    @InjectRepository(Membership) private readonly memberships: Repository<Membership>,
    private readonly agentCleanup: AgentCleanupService,
    private readonly media: MediaService,
  ) {}

  /**
   * Borra la organizacion (las FK ON DELETE CASCADE eliminan memberships, medios, documentos, integraciones, etc.)
   * y despues notifica al agente. Si el agente falla queda una tarea en `pending_agent_cleanups`.
   */
  async deleteTenant(tenantId: string, userId: string): Promise<CleanupOutcome> {
    const org = await this.orgs.findOne({ where: { id: tenantId } });
    if (!org) throw new NotFoundException('Tenant no encontrado');
    const membership = await this.memberships.findOne({ where: { userId, organizationId: tenantId } });
    if (membership?.role !== Role.owner) {
      throw new ForbiddenException('Solo el owner de la organizacion puede borrarla');
    }
    await this.media.purgeOrganization(tenantId); // S3 objects (the media_assets rows go with the cascade)
    await this.orgs.delete(tenantId);
    return this.agentCleanup.cleanupTenant(tenantId);
  }
}
