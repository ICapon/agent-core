import { createHash, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { TelegramProcessedUpdate } from '../../../database/entities';
import { TelegramUpdateHandler } from '../telegram-update-handler';
import type { TelegramUpdate } from '../telegram.types';

const sha = (s: string) => createHash('sha256').update(s).digest();

/** Constant-time comparison (hashing equalizes lengths). */
export function secretMatches(provided: string | undefined, expected: string): boolean {
  if (!expected || typeof provided !== 'string') return false;
  return timingSafeEqual(sha(provided), sha(expected));
}

export type TelegramReceiveResult = 'accepted' | 'duplicate';

@Injectable()
export class TelegramWebhookService {
  private readonly log = new Logger(TelegramWebhookService.name);
  private readonly inflight = new Set<Promise<void>>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectRepository(TelegramProcessedUpdate) private readonly processed: Repository<TelegramProcessedUpdate>,
    private readonly handler: TelegramUpdateHandler,
  ) {}

  /** Validates the secret header, dedupes by `update_id` (in DB) and schedules processing; returns without waiting for it. */
  async receive(body: unknown, secretHeader: string | undefined): Promise<TelegramReceiveResult> {
    const tg = this.config.telegram;
    if (!tg.enabled || !tg.webhookSecret) throw new ServiceUnavailableException('El webhook de Telegram no esta configurado');
    if (!secretMatches(secretHeader, tg.webhookSecret)) {
      this.log.warn('Telegram webhook rejected: invalid or missing secret token');
      throw new UnauthorizedException('Secret token invalido');
    }
    const updateId = (body as { update_id?: unknown } | null)?.update_id;
    if (typeof body !== 'object' || body === null || typeof updateId !== 'number' || !Number.isSafeInteger(updateId)) {
      throw new BadRequestException('Update invalido: falta update_id');
    }
    const res = await this.processed.createQueryBuilder().insert().values({ updateId }).orIgnore().execute();
    if (!(res.raw as unknown[]).length) {
      this.log.log(`Telegram update ${updateId} duplicate, ignored`);
      return 'duplicate';
    }
    const job = this.handler.handle(body as TelegramUpdate).finally(() => this.inflight.delete(job));
    this.inflight.add(job);
    return 'accepted';
  }

  /** Resolves when all updates being processed finish (tests and graceful shutdown). */
  async idle(): Promise<void> {
    while (this.inflight.size) await Promise.allSettled([...this.inflight]);
  }

  /** Housekeeping: drops processed-update ids older than `days`. */
  async purge(days = 7, now = new Date()): Promise<number> {
    const r = await this.processed
      .createQueryBuilder()
      .delete()
      .where('received_at < :cutoff', { cutoff: new Date(now.getTime() - days * 86_400_000) })
      .execute();
    return r.affected ?? 0;
  }
}
