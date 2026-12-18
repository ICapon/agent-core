import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { MediaCleanupService } from './media-cleanup.service';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { DisabledStorage, S3StorageService } from './s3-storage.service';
import { STORAGE_PORT } from './storage.port';

/** Image library (KAN-240). Without `S3_BUCKET` the storage is `DisabledStorage` (endpoints answer 503), like uberEats without `clientId`. */
@Module({
  imports: [AuthModule],
  controllers: [MediaController],
  providers: [
    MediaService,
    MediaCleanupService,
    { provide: STORAGE_PORT, inject: [APP_CONFIG], useFactory: (c: AppConfig) => (c.media.bucket ? new S3StorageService(c.media) : new DisabledStorage()) },
  ],
  exports: [MediaService],
})
export class MediaModule {}
