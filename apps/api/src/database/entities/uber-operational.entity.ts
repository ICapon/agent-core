import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { minor, timestamptz } from './columns';
import { PlatformAccount } from './tenancy.entity';

/**
 * Reportes operativos y de resenas de Uber Eats (KAN-158). Cada tabla lleva tenancy (`restaurant_id`/`branch_id`/cuenta)
 * y una clave de fila (`row_key` = hash de los campos naturales) para ingesta idempotente. Sin texto libre de clientes (PII).
 */
abstract class OperationalBase {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Column({ type: 'uuid' })
  branchId!: string;

  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @Column({ type: 'uuid', nullable: true })
  reportJobId!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  raw!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('uber_store_downtime')
@Unique('UQ_uber_store_downtime_row', ['platformAccountId', 'rowKey'])
@Index('IDX_uber_store_downtime_restaurant_day', ['restaurantId', 'day'])
export class UberStoreDowntime extends OperationalBase {
  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_store_downtime_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'char', length: 64 })
  rowKey!: string;

  @Column(timestamptz(true))
  startedAt!: Date | null;

  @Column(timestamptz(true))
  endedAt!: Date | null;

  /** Dia (`YYYY-MM-DD`) en que empezo el incidente. */
  @Column({ type: 'date' })
  day!: string;

  @Column({ type: 'integer' })
  durationMinutes!: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reason!: string | null;
}

@Entity('uber_order_errors')
@Unique('UQ_uber_order_errors_row', ['platformAccountId', 'rowKey'])
@Index('IDX_uber_order_errors_restaurant_date', ['restaurantId', 'orderDate'])
export class UberOrderError extends OperationalBase {
  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_order_errors_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'char', length: 64 })
  rowKey!: string;

  /** `order` (Orders with Errors) o `item` (Items with Errors). */
  @Column({ type: 'varchar', length: 8 })
  scope!: 'order' | 'item';

  @Column({ type: 'varchar', length: 128 })
  externalOrderId!: string;

  @Column({ type: 'date' })
  orderDate!: string;

  @Column({ type: 'varchar', length: 128 })
  errorType!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  itemName!: string | null;

  /** Importe afectado (ventas perdidas) en unidades menores. SUPUESTO sobre la columna del CSV. */
  @Column(minor())
  lostSalesMinor!: number;

  @Column({ type: 'char', length: 3 })
  currency!: string;
}

@Entity('uber_order_history')
@Unique('UQ_uber_order_history_order', ['platformAccountId', 'externalOrderId'])
@Index('IDX_uber_order_history_restaurant_date', ['restaurantId', 'orderDate'])
export class UberOrderHistory extends OperationalBase {
  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_order_history_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'varchar', length: 128 })
  externalOrderId!: string;

  @Column({ type: 'date' })
  orderDate!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  fulfillment!: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('uber_reviews')
@Unique('UQ_uber_reviews_row', ['platformAccountId', 'rowKey'])
@Index('IDX_uber_reviews_restaurant_date', ['restaurantId', 'reviewDate'])
export class UberReview extends OperationalBase {
  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_reviews_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'char', length: 64 })
  rowKey!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  externalOrderId!: string | null;

  @Column({ type: 'date' })
  reviewDate!: string;

  @Column({ type: 'smallint' })
  rating!: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  reviewType!: string | null;
}

@Entity('uber_item_reviews')
@Unique('UQ_uber_item_reviews_row', ['platformAccountId', 'rowKey'])
@Index('IDX_uber_item_reviews_restaurant_date', ['restaurantId', 'reviewDate'])
export class UberItemReview extends OperationalBase {
  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_item_reviews_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'char', length: 64 })
  rowKey!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  itemExternalId!: string | null;

  @Column({ type: 'varchar', length: 255 })
  itemName!: string;

  @Column({ type: 'date' })
  reviewDate!: string;

  @Column({ type: 'smallint' })
  rating!: number;
}
