import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { bigintNumber, timestamptz } from './columns';
import { Organization, User } from './tenancy.entity';

/**
 * One-time token used to link a Telegram account to a platform user (KAN-357). Only the SHA-256 hash is stored;
 * the raw token travels once in the deep link `https://t.me/<bot>?start=<token>`.
 */
@Entity('telegram_link_tokens')
export class TelegramLinkToken {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_telegram_link_tokens_user')
  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_telegram_link_tokens_user' })
  user?: User;

  /** Tenant of the user's active session when the token was created. */
  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_telegram_link_tokens_org' })
  organization?: Organization;

  /** Optional preselected restaurant (validated against the user's memberships at creation). */
  @Column({ type: 'uuid', nullable: true })
  restaurantId!: string | null;

  @Column({ type: 'varchar', length: 64, unique: true })
  tokenHash!: string;

  @Column(timestamptz())
  expiresAt!: Date;

  @Column(timestamptz(true))
  usedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/**
 * Link between a Telegram account (private chat) and a platform user + tenant. At most one active
 * (`revoked_at IS NULL`) link per `telegram_user_id` and per `user_id`.
 */
@Entity('telegram_links')
@Index('UQ_telegram_links_active_tg_user', ['telegramUserId'], { unique: true, where: '"revoked_at" IS NULL' })
@Index('UQ_telegram_links_active_user', ['userId'], { unique: true, where: '"revoked_at" IS NULL' })
export class TelegramLink {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_telegram_links_user' })
  user?: User;

  @Index('IDX_telegram_links_org')
  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_telegram_links_org' })
  organization?: Organization;

  @Column({ type: 'bigint', transformer: bigintNumber })
  telegramUserId!: number;

  @Column({ type: 'bigint', transformer: bigintNumber })
  telegramChatId!: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  telegramUsername!: string | null;

  /** Active restaurant for the chat (sent as `restaurant_id` to the agent). */
  @Column({ type: 'uuid', nullable: true })
  restaurantId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  branchId!: string | null;

  /** Agent conversation bound to this chat (set by the chat bridge). */
  @Column({ type: 'varchar', length: 64, nullable: true })
  conversationId!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column(timestamptz(true))
  revokedAt!: Date | null;
}

/** Webhook idempotency: Telegram retries deliveries, so each `update_id` is processed once. */
@Entity('telegram_processed_updates')
export class TelegramProcessedUpdate {
  @PrimaryColumn({ type: 'bigint', transformer: bigintNumber })
  updateId!: number;

  @Index('IDX_telegram_processed_updates_received')
  @CreateDateColumn({ type: 'timestamptz' })
  receivedAt!: Date;
}
