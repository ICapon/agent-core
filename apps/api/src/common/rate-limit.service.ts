import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/configuration';

export interface RateLimitDecision {
  allowed: boolean;
  /** Segundos hasta que se libera la ventana (para `Retry-After`). */
  retryAfter: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Rate limit de ventana fija por (scope, IP), en memoria del proceso.
 * Suficiente para una instancia; con varias replicas habria que moverlo a Redis (REDIS_URL ya existe en compose).
 */
@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();
  private attempts: number;
  private windowSeconds: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.attempts = config.rateLimit.attempts;
    this.windowSeconds = config.rateLimit.windowSeconds;
  }

  /** Ajusta limites en caliente (tests). */
  configure(opts: { attempts?: number; windowSeconds?: number }): void {
    if (opts.attempts !== undefined) this.attempts = opts.attempts;
    if (opts.windowSeconds !== undefined) this.windowSeconds = opts.windowSeconds;
  }

  reset(): void {
    this.buckets.clear();
  }

  hit(scope: string, ip: string, now: number = Date.now()): RateLimitDecision {
    this.prune(now);
    const key = `${scope}:${ip}`;
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + this.windowSeconds * 1000 };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return {
      allowed: bucket.count <= this.attempts,
      retryAfter: Math.max(Math.ceil((bucket.resetAt - now) / 1000), 1),
    };
  }

  private prune(now: number): void {
    if (this.buckets.size < 1000) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
