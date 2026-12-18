import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { timestamptz } from './columns';
import { Platform } from './enums';
import { PlatformAccount } from './tenancy.entity';

export type UberWebhookEventStatus = 'received' | 'processed' | 'failed' | 'unrouted';
export type ExternalOrderStatus = 'received' | 'accepted' | 'denied' | 'cancelled' | 'failed';

/**
 * Bandeja de entrada de webhooks de Uber Eats (outbox). El endpoint solo valida la firma y guarda aqui;
 * un worker procesa despues. `idempotencyKey` = SHA-256 del cuerpo crudo: Uber reintenta con el mismo cuerpo.
 */
@Entity('uber_webhook_events')
export class UberWebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  idempotencyKey!: string;

  @Column({ type: 'varchar', length: 64 })
  eventType!: string;

  /** `user_id` del evento = store_id de Uber. Null si el evento no lo trae. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  externalStoreId!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  resourceId!: string | null;

  @Column({ type: 'text', nullable: true })
  resourceHref!: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  platformAccountId!: string | null;

  @ManyToOne(() => PlatformAccount, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'platform_account_id' })
  platformAccount?: PlatformAccount;

  @Index()
  @Column({ type: 'varchar', length: 16, default: 'received' })
  status!: UberWebhookEventStatus;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column(timestamptz())
  nextAttemptAt!: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  /** Cuerpo del evento. Puede contener datos de clientes: no se loguea y se purga por retencion. */
  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  receivedAt!: Date;

  @Column(timestamptz(true))
  processedAt!: Date | null;
}

/** Pedido recibido de una plataforma, antes de aceptarlo/denegarlo (fase 2). Distinto de `orders` (analitica). */
@Entity('external_orders')
@Unique('UQ_external_orders_platform_order', ['platform', 'externalOrderId'])
export class ExternalOrder {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform' })
  platform!: Platform;

  @Column({ type: 'varchar', length: 128 })
  externalOrderId!: string;

  @Index()
  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'varchar', length: 16, default: 'received' })
  status!: ExternalOrderStatus;

  @Column({ type: 'text', nullable: true })
  resourceHref!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
