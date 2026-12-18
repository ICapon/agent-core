import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsInternalModule, AnalyticsModule } from './analytics/analytics.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AppConfigModule } from './config/app-config.module';
import { loadConfig } from './config/configuration';
import { buildDataSourceOptions } from './database/data-source';
import { DocumentsInternalModule, DocumentsModule } from './documents/documents.module';
import { FinanceInternalModule } from './finance/finance-internal.module';
import { FinanceModule } from './finance/finance.module';
import { HealthModule } from './health/health.module';
import { InvitationsModule } from './invitations/invitations.module';
import { JobsModule } from './jobs/jobs.module';
import { InternalModule } from './internal/internal.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { MetaInternalModule, MetaModule } from './integrations/meta/meta.module';
import { TelegramModule } from './integrations/telegram/telegram.module';
import { UberWebhookModule } from './integrations/ubereats/webhook/uber-webhook.module';
import { UberReportsModule } from './integrations/ubereats/reports/uber-reports.module';
import { MediaModule } from './media/media.module';
import { MenuModule } from './menu/menu.module';
import { PlatformsModule } from './platforms/platforms.module';
import { RestaurantsModule } from './restaurants/restaurants.module';
import { TenantsModule } from './tenants/tenants.module';

export interface AppModuleOptions {
  /** false: no abre conexion a Postgres (exportacion OpenAPI, tests sin BD). Por defecto true. */
  connectDatabase?: boolean;
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions = {}): DynamicModule {
    const connect = options.connectDatabase ?? true;
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', 'apps/api/.env'] }),
        AppConfigModule,
        TypeOrmModule.forRootAsync({
          useFactory: () => ({
            ...buildDataSourceOptions(loadConfig().databaseUrl),
            manualInitialization: !connect,
          }),
        }),
        AuthModule,
        HealthModule,
        JobsModule,
        AuditModule,
        InternalModule,
        TenantsModule,
        OrganizationsModule,
        InvitationsModule,
        RestaurantsModule,
        PlatformsModule,
        MenuModule,
        FinanceModule,
        FinanceInternalModule,
        MediaModule,
        DocumentsModule,
        DocumentsInternalModule,
        UberWebhookModule,
        TelegramModule,
        MetaModule,
        MetaInternalModule,
        UberReportsModule,
        AnalyticsModule,
        AnalyticsInternalModule,
      ],
    };
  }
}
