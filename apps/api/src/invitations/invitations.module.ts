import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { OrganizationsModule } from '../organizations/organizations.module';
import { InvitationsController, OrganizationInvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { LogMailer, MAILER } from './mailer';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [OrganizationInvitationsController, InvitationsController],
  providers: [InvitationsService, RateLimitGuard, { provide: MAILER, useClass: LogMailer }],
})
export class InvitationsModule {}
