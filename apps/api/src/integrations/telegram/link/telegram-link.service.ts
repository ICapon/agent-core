import { createHash, randomBytes } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../../../config/configuration';
import { Membership, Restaurant, TelegramLink, TelegramLinkToken } from '../../../database/entities';

export const hashLinkToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export type ConsumeLinkResult =
  | { status: 'linked'; link: TelegramLink }
  | { status: 'invalid' | 'expired' | 'used' | 'telegram_already_linked' };

export interface ConsumeLinkParams {
  token: string;
  telegramUserId: number;
  telegramChatId: number;
  telegramUsername?: string | null;
}

@Injectable()
export class TelegramLinkService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectRepository(TelegramLinkToken) private readonly tokens: Repository<TelegramLinkToken>,
    @InjectRepository(TelegramLink) private readonly links: Repository<TelegramLink>,
    @InjectRepository(Membership) private readonly memberships: Repository<Membership>,
    @InjectRepository(Restaurant) private readonly restaurants: Repository<Restaurant>,
    private readonly ds: DataSource,
  ) {}

  /** Creates a one-time token (stored hashed) and returns the deep link. Older unused tokens of the user are discarded. */
  async createToken(userId: string, tenantId: string, restaurantId?: string): Promise<{ deepLink: string; expiresAt: Date }> {
    const tg = this.config.telegram;
    if (!tg.enabled || !tg.botUsername) throw new ServiceUnavailableException('La integracion con Telegram no esta configurada');
    if (!(await this.memberships.exist({ where: { userId, organizationId: tenantId } }))) {
      throw new ForbiddenException('No eres miembro de esta organizacion');
    }
    if (restaurantId) {
      const r = await this.restaurants.findOne({ where: { id: restaurantId, organizationId: tenantId, archivedAt: IsNull() } });
      if (!r) throw new NotFoundException('Restaurante no encontrado');
    }
    const token = randomBytes(32).toString('base64url'); // 43 chars, within the 64 allowed by deep links
    const expiresAt = new Date(Date.now() + tg.linkTokenTtlMinutes * 60_000);
    await this.tokens.delete({ userId, usedAt: IsNull() });
    await this.tokens.save({ userId, organizationId: tenantId, restaurantId: restaurantId ?? null, tokenHash: hashLinkToken(token), expiresAt, usedAt: null });
    return { deepLink: `https://t.me/${tg.botUsername}?start=${token}`, expiresAt };
  }

  findActiveByUser(userId: string): Promise<TelegramLink | null> {
    return this.links.findOne({ where: { userId, revokedAt: IsNull() } });
  }

  findActiveByTelegramUser(telegramUserId: number): Promise<TelegramLink | null> {
    return this.links.findOne({ where: { telegramUserId, revokedAt: IsNull() } });
  }

  /** Revokes the active link of a platform user. Returns the revoked link (null if there was none). */
  async revokeByUser(userId: string): Promise<TelegramLink | null> {
    const link = await this.findActiveByUser(userId);
    if (!link) return null;
    await this.links.update({ id: link.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    return link;
  }

  async revokeByTelegramUser(telegramUserId: number): Promise<TelegramLink | null> {
    const link = await this.findActiveByTelegramUser(telegramUserId);
    if (!link) return null;
    await this.links.update({ id: link.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    return link;
  }

  /** Consumes a token exactly once and creates the link. All-or-nothing: a rejected attempt leaves the token usable. */
  async consume(p: ConsumeLinkParams): Promise<ConsumeLinkResult> {
    const hash = hashLinkToken(p.token);
    return this.ds.transaction(async (m): Promise<ConsumeLinkResult> => {
      const tokens = m.getRepository(TelegramLinkToken);
      const links = m.getRepository(TelegramLink);
      const row = await tokens.findOne({ where: { tokenHash: hash } });
      if (!row) return { status: 'invalid' };
      if (row.usedAt) return { status: 'used' };
      if (row.expiresAt.getTime() <= Date.now()) return { status: 'expired' };

      const existing = await links.findOne({ where: { telegramUserId: p.telegramUserId, revokedAt: IsNull() } });
      if (existing && existing.userId !== row.userId) return { status: 'telegram_already_linked' };

      // Atomic claim: only one concurrent /start wins.
      const claimed = await tokens
        .createQueryBuilder()
        .update()
        .set({ usedAt: new Date() })
        .where('id = :id AND used_at IS NULL AND expires_at > now()', { id: row.id })
        .returning('id')
        .execute();
      if (!claimed.raw.length) return { status: 'used' };

      await links.update({ userId: row.userId, revokedAt: IsNull() }, { revokedAt: new Date() });
      const restaurantId =
        row.restaurantId ??
        (await m.getRepository(Restaurant).findOne({ where: { organizationId: row.organizationId, archivedAt: IsNull() }, order: { createdAt: 'ASC' } }))?.id ??
        null;
      const link = await links.save(
        links.create({
          userId: row.userId,
          organizationId: row.organizationId,
          telegramUserId: p.telegramUserId,
          telegramChatId: p.telegramChatId,
          telegramUsername: p.telegramUsername ?? null,
          restaurantId,
          branchId: null,
          conversationId: null,
          revokedAt: null,
        }),
      );
      return { status: 'linked', link };
    });
  }

  /** Deletes expired/used tokens older than a day (housekeeping, callable from a job). */
  async purgeTokens(now = new Date()): Promise<number> {
    const r = await this.tokens
      .createQueryBuilder()
      .delete()
      .where('expires_at < :cutoff', { cutoff: new Date(now.getTime() - 24 * 3600_000) })
      .execute();
    return r.affected ?? 0;
  }
}
