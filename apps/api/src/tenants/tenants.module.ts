import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { Membership, Organization, PendingAgentCleanup } from '../database/entities';
import { AGENT_HTTP_CLIENT, AgentCleanupService, fetchAgentClient } from './agent-cleanup.service';
import { TenantsController } from './tenants.controller';
import { TenantsService } from './tenants.service';

@Module({
  imports: [AuthModule, MediaModule, TypeOrmModule.forFeature([Organization, Membership, PendingAgentCleanup])],
  controllers: [TenantsController],
  providers: [TenantsService, AgentCleanupService, { provide: AGENT_HTTP_CLIENT, useValue: fetchAgentClient }],
  exports: [AgentCleanupService],
})
export class TenantsModule {}
