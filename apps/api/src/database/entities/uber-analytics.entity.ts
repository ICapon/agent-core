import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { minor, timestamptz } from './columns';
import { ExternalOrder } from './uber-webhook.entity';
import { UberReportJob } from './uber-reports.entity';
import { PlatformAccount } from './tenancy.entity';

export type FinancialSource = 'webhook' | 'report';

/**
 * Finanzas de UN pedido de Uber Eats (KAN-155). Importes en unidades menores (enteros) con moneda.
 * `source='webhook'` = provisional (tiempo real); `source='report'` = del reporte de Uber; solo es ASENTADO cuando
 * ademas `settled_at` no es null (pedido con mas de 72 h). Tenancy: `restaurant_id`/`branch_id` + cuenta de plataforma.
 */
@Entity('uber_order_financials')
@Unique('UQ_uber_order_financials_account_order', ['platformAccountId', 'externalOrderId'])
@Index('IDX_uber_order_financials_restaurant_date', ['restaurantId', 'orderDate'])
export class UberOrderFinancial {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Index('IDX_uber_order_financials_branch')
  @Column({ type: 'uuid' })
  branchId!: string;

  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_order_financials_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'varchar', length: 128 })
  externalOrderId!: string;

  /** Enlace con el pedido en tiempo real (`external_orders`), si existe. */
  @Column({ type: 'uuid', nullable: true })
  externalOrderRef!: string | null;

  @ManyToOne(() => ExternalOrder, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'external_order_ref', foreignKeyConstraintName: 'FK_uber_order_financials_external_order' })
  externalOrder?: ExternalOrder | null;

  /** Fecha local del pedido (`YYYY-MM-DD`). */
  @Column({ type: 'date' })
  orderDate!: string;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @Column(minor())
  grossSalesMinor!: number;

  @Column(minor())
  discountsMinor!: number;

  /** Comision de Uber (magnitud). */
  @Column(minor())
  uberFeeMinor!: number;

  @Column(minor())
  taxesMinor!: number;

  @Column(minor())
  tipsMinor!: number;

  @Column(minor())
  refundsMinor!: number;

  @Column(minor(true, null))
  netPayoutMinor!: number | null;

  @Column({ type: 'varchar', length: 16, default: 'report' })
  source!: FinancialSource;

  /** No nulo = dato asentado (>72 h tras el pedido en la ultima lectura del reporte). */
  @Column(timestamptz(true))
  settledAt!: Date | null;

  /** Lo que decia el dato provisional (webhook) antes de que el reporte lo sobrescribiera: para conciliar (KAN-157). */
  @Column(minor(true, null))
  provisionalGrossMinor!: number | null;

  @Column(minor(true, null))
  provisionalNetMinor!: number | null;

  @Column({ type: 'uuid', nullable: true })
  reportJobId!: string | null;

  @ManyToOne(() => UberReportJob, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'report_job_id', foreignKeyConstraintName: 'FK_uber_order_financials_job' })
  reportJob?: UberReportJob | null;

  /** Columnas del CSV sin las que pueden traer PII. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  raw!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('uber_order_item_sales')
@Unique('UQ_uber_order_item_sales_line', ['platformAccountId', 'externalOrderId', 'lineNo'])
@Index('IDX_uber_order_item_sales_restaurant_date', ['restaurantId', 'orderDate'])
export class UberOrderItemSale {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Column({ type: 'uuid' })
  branchId!: string;

  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_order_item_sales_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'varchar', length: 128 })
  externalOrderId!: string;

  @Column({ type: 'date' })
  orderDate!: string;

  @Column({ type: 'integer' })
  lineNo!: number;

  @Column({ type: 'varchar', length: 128, nullable: true })
  itemExternalId!: string | null;

  @Column({ type: 'varchar', length: 255 })
  itemName!: string;

  @Column({ type: 'integer' })
  quantity!: number;

  @Column(minor())
  unitPriceMinor!: number;

  @Column(minor())
  grossMinor!: number;

  @Column(minor())
  discountMinor!: number;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @Column({ type: 'uuid', nullable: true })
  reportJobId!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  raw!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('uber_payouts')
@Unique('UQ_uber_payouts_account_key', ['platformAccountId', 'payoutKey'])
@Index('IDX_uber_payouts_restaurant_period', ['restaurantId', 'periodEnd'])
export class UberPayout {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Column({ type: 'uuid' })
  branchId!: string;

  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_payouts_account' })
  platformAccount?: PlatformAccount;

  /** Id del payout de Uber o `inicio_fin` del periodo. */
  @Column({ type: 'varchar', length: 128 })
  payoutKey!: string;

  @Column({ type: 'date', nullable: true })
  periodStart!: string | null;

  @Column({ type: 'date', nullable: true })
  periodEnd!: string | null;

  @Column({ type: 'date', nullable: true })
  paidAt!: string | null;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @Column(minor())
  grossMinor!: number;

  @Column(minor())
  feesMinor!: number;

  @Column(minor())
  netPayoutMinor!: number;

  @Column({ type: 'uuid', nullable: true })
  reportJobId!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  raw!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

export type DiscrepancyKind = 'payout_vs_details' | 'webhook_vs_report';
export type DiscrepancyStatus = 'open' | 'resolved';

/**
 * Discrepancia detectada por la conciliacion (KAN-157). `payout_vs_details`: el payout neto del Payout Summary no
 * coincide con la suma del payout neto de Payment Details del periodo (tolerancia 0). `webhook_vs_report`: el dato
 * provisional del webhook difiere del asentado del reporte (`period_key` = id del pedido).
 */
@Entity('uber_discrepancies')
@Unique('UQ_uber_discrepancies_key', ['platformAccountId', 'kind', 'periodKey'])
@Index('IDX_uber_discrepancies_restaurant_status', ['restaurantId', 'status'])
export class UberDiscrepancy {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Column({ type: 'uuid' })
  branchId!: string;

  @Column({ type: 'uuid' })
  platformAccountId!: string;

  @ManyToOne(() => PlatformAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'platform_account_id', foreignKeyConstraintName: 'FK_uber_discrepancies_account' })
  platformAccount?: PlatformAccount;

  @Column({ type: 'varchar', length: 24 })
  kind!: DiscrepancyKind;

  /** Clave de payout (`payout_vs_details`) o id de pedido (`webhook_vs_report`). */
  @Column({ type: 'varchar', length: 128 })
  periodKey!: string;

  @Column({ type: 'date', nullable: true })
  periodStart!: string | null;

  @Column({ type: 'date', nullable: true })
  periodEnd!: string | null;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  /** Lo que "deberia" ser (suma de detalles / dato asentado del reporte). */
  @Column(minor())
  expectedMinor!: number;

  /** Lo que se observo (payout de Uber / dato provisional del webhook). */
  @Column(minor())
  actualMinor!: number;

  @Column(minor())
  diffMinor!: number;

  @Column({ type: 'varchar', length: 16, default: 'open' })
  status!: DiscrepancyStatus;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  details!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  detectedAt!: Date;

  @Column(timestamptz(true))
  resolvedAt!: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
