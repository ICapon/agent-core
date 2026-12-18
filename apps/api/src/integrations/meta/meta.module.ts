import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/auth.module';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { MetaAsset, MetaCommentReply, MetaConnection, MetaDataDeletionRequest, MetaOauthState, MetaPost, Restaurant } from '../../database/entities';
import { MediaModule } from '../../media/media.module';
import { OrganizationsModule } from '../../organizations/organizations.module';
import { CredentialsCipher } from '../credentials-cipher';
import { HttpMetaGraphClient } from './http-meta-graph-client';
import { MetaComplianceController } from './meta-compliance.controller';
import { MetaComplianceService } from './meta-compliance.service';
import { MetaConnectionController } from './meta-connection.controller';
import { MetaConnectionService } from './meta-connection.service';
import { META_GRAPH_CLIENT } from './meta-graph-client';
import { MetaInternalController } from './meta-internal.controller';
import { MetaPublishingService } from './meta-publishing.service';
import { ServiceTokenGuard } from '../../internal/service-token.guard';

/**
 * Meta integration (epic KAN-244). F0: compliance callbacks (Deauthorize, Data Deletion). F1: restaurant-level connection
 * (Facebook Login for Business), asset selection and disconnect. `META_GRAPH_CLIENT` is HTTP in production (tests
 * override it with `FakeMetaGraphClient`).
 */
@Module({
  imports: [
    AuthModule,
    OrganizationsModule,
    MediaModule,
    TypeOrmModule.forFeature([MetaDataDeletionRequest, MetaConnection, MetaAsset, MetaOauthState, MetaPost, MetaCommentReply, Restaurant]),
  ],
  controllers: [MetaComplianceController, MetaConnectionController],
  providers: [
    { provide: META_GRAPH_CLIENT, inject: [APP_CONFIG], useFactory: (c: AppConfig) => new HttpMetaGraphClient(c.meta) },
    CredentialsCipher,
    MetaConnectionService,
    MetaComplianceService,
    MetaPublishingService,
  ],
  exports: [MetaConnectionService, MetaComplianceService, MetaPublishingService, META_GRAPH_CLIENT],
})
export class MetaModule {}

/** `/internal` endpoints for the agent: a separate module so the internal OpenAPI spec includes only these controllers. */
@Module({ imports: [MetaModule], controllers: [MetaInternalController], providers: [ServiceTokenGuard] })
export class MetaInternalModule {}
