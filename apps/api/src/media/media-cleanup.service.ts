import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { MediaService } from './media.service';

/** Periodic cleanup (KAN-264, KAN-268): expired direct uploads, hard purge of deleted assets and S3 prefixes of deleted organizations. Disabled with MEDIA_CLEANUP_INTERVAL_SECONDS=0. */
@Injectable()
export class MediaCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaCleanupService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig, private readonly media: MediaService) {}

  onModuleInit(): void {
    const seconds = this.config.media.cleanupIntervalSeconds;
    // without a bucket there is nothing to clean (storage is disabled)
    if (seconds <= 0 || !this.config.media.bucket) return;
    this.timer = setInterval(() => void this.tick(), seconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const expired = await this.media.expirePending();
      const purged = await this.media.purgeDeleted();
      const orphans = await this.media.reconcileOrphans();
      if (expired + purged + orphans > 0) this.logger.log(`media: ${expired} pendientes vencidos, ${purged} borrados purgados, ${orphans} prefijos huerfanos purgados`);
      return expired + purged + orphans;
    } catch (err) {
      this.logger.warn(`Limpieza de media fallo: ${String(err)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
