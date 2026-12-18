import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { timestamptz } from './columns';
import { MediaAsset } from './media.entity';
import { Organization, Restaurant } from './tenancy.entity';

/**
 * Operational accounting ledger (KAN-176). Catalogs are per organization; entries are per restaurant.
 * Amounts are `numeric(14,2)` and travel as strings (never floats). Balances are computed, never stored.
 */
export type FinanceEntryType = 'income' | 'expense';
export type FinanceEntryStatus = 'paid' | 'pending';
export type FinanceEntrySource = 'chat' | 'manual' | 'uber_eats' | 'import';
export type FinanceDraftStatus = 'proposed' | 'confirmed' | 'discarded';
export type FinanceCounterpartyType = 'supplier' | 'employee' | 'platform' | 'other';
export type FinanceAccount = 'cash' | 'bank';

const amount = { type: 'numeric', precision: 14, scale: 2 } as const;

@Entity('finance_categories')
@Check('CK_finance_categories_type', `"type" IN ('income','expense')`)
@Index('IDX_finance_categories_org', ['organizationId'])
@Unique('UQ_finance_categories_org_type_name', ['organizationId', 'type', 'name'])
export class FinanceCategory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_finance_categories_org' })
  organization?: Organization;

  @Column({ type: 'uuid', nullable: true })
  parentId!: string | null;

  @ManyToOne(() => FinanceCategory, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'parent_id', foreignKeyConstraintName: 'FK_finance_categories_parent' })
  parent?: FinanceCategory | null;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 8 })
  type!: FinanceEntryType;

  /** Group used by the summary report (e.g. `cost_of_sales`, `payroll`, `fixed`, `financial`). */
  @Column({ type: 'varchar', length: 64 })
  summaryGroup!: string;

  @Column({ type: 'integer', default: 0 })
  sortOrder!: number;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('finance_payment_methods')
@Check('CK_finance_payment_methods_account', `"account" IN ('cash','bank')`)
@Unique('UQ_finance_payment_methods_org_name', ['organizationId', 'name'])
export class FinancePaymentMethod {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_finance_payment_methods_org' })
  organization?: Organization;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'boolean', default: false })
  isCash!: boolean;

  @Column({ type: 'varchar', length: 8, default: 'bank' })
  account!: FinanceAccount;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('finance_counterparties')
@Check('CK_finance_counterparties_type', `"type" IN ('supplier','employee','platform','other')`)
@Unique('UQ_finance_counterparties_org_name', ['organizationId', 'name'])
export class FinanceCounterparty {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_finance_counterparties_org' })
  organization?: Organization;

  @Column({ type: 'varchar', length: 160 })
  name!: string;

  /** Variants the chat agent should resolve to this counterparty (lowercased on write). */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  aliases!: string[];

  @Column({ type: 'varchar', length: 16, default: 'supplier' })
  type!: FinanceCounterpartyType;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Index('IDX_finance_entries_receipt_media', ['receiptMediaId'], { where: '"receipt_media_id" IS NOT NULL' })
@Entity('finance_entries')
@Check('CK_finance_entries_type', `"type" IN ('income','expense')`)
@Check('CK_finance_entries_status', `"status" IN ('paid','pending')`)
@Check('CK_finance_entries_source', `"source" IN ('chat','manual','uber_eats','import')`)
@Check('CK_finance_entries_amount', `"amount" > 0`)
@Index('IDX_finance_entries_restaurant_date', ['restaurantId', 'date'])
@Index('IDX_finance_entries_org_status', ['organizationId', 'status'])
@Index('UQ_finance_entries_idempotency', ['organizationId', 'idempotencyKey'], { unique: true, where: '"idempotency_key" IS NOT NULL' })
export class FinanceEntry {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_finance_entries_restaurant' })
  restaurant?: Restaurant;

  /** Business day (`YYYY-MM-DD`). */
  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'varchar', length: 8 })
  type!: FinanceEntryType;

  @Column(amount)
  amount!: string;

  @Column({ type: 'uuid' })
  categoryId!: string;

  @ManyToOne(() => FinanceCategory, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id', foreignKeyConstraintName: 'FK_finance_entries_category' })
  category?: FinanceCategory;

  @Column({ type: 'uuid' })
  paymentMethodId!: string;

  @ManyToOne(() => FinancePaymentMethod, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_method_id', foreignKeyConstraintName: 'FK_finance_entries_payment_method' })
  paymentMethod?: FinancePaymentMethod;

  @Column({ type: 'uuid', nullable: true })
  counterpartyId!: string | null;

  @ManyToOne(() => FinanceCounterparty, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'counterparty_id', foreignKeyConstraintName: 'FK_finance_entries_counterparty' })
  counterparty?: FinanceCounterparty | null;

  @Column({ type: 'varchar', length: 500, default: '' })
  description!: string;

  @Column({ type: 'varchar', length: 8, default: 'paid' })
  status!: FinanceEntryStatus;

  @Column({ type: 'date', nullable: true })
  paidAt!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'manual' })
  source!: FinanceEntrySource;

  @Column({ type: 'varchar', length: 128, nullable: true })
  externalRef!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  idempotencyKey!: string | null;

  /** Receipt photo (`media_assets`, kind `finance_receipt`, always private). Tracked in `media_usages` while the entry is alive. */
  @Column({ type: 'uuid', nullable: true })
  receiptMediaId!: string | null;

  @ManyToOne(() => MediaAsset, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'receipt_media_id', foreignKeyConstraintName: 'FK_finance_entries_receipt_media' })
  receiptMedia?: MediaAsset | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy!: string | null;

  @Column(timestamptz(true))
  voidedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('finance_entry_drafts')
@Check('CK_finance_entry_drafts_status', `"status" IN ('proposed','confirmed','discarded')`)
@Index('IDX_finance_entry_drafts_org_status', ['organizationId', 'status'])
export class FinanceEntryDraft {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @Column({ type: 'uuid' })
  createdBy!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  conversationId!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  messageId!: string | null;

  /** Proposed entries exactly as the user will see them; becomes real entries only on confirmation. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  payload!: Record<string, unknown>[];

  @Column({ type: 'varchar', length: 12, default: 'proposed' })
  status!: FinanceDraftStatus;

  @Column(timestamptz())
  expiresAt!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('finance_audit_log')
@Index('IDX_finance_audit_log_entry', ['entryId'])
export class FinanceAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid', nullable: true })
  entryId!: string | null;

  @Column({ type: 'varchar', length: 16 })
  action!: 'create' | 'update' | 'void';

  @Column({ type: 'jsonb', nullable: true })
  oldValue!: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  newValue!: Record<string, unknown> | null;

  @Column({ type: 'uuid', nullable: true })
  actor!: string | null;

  @Column({ type: 'varchar', length: 16 })
  channel!: 'chat' | 'web' | 'import' | 'system';

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('finance_settings')
@Check('CK_finance_settings_week_start', `"week_start" BETWEEN 1 AND 7`)
export class FinanceSettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', unique: true })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_finance_settings_org' })
  organization?: Organization;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: () => '16.00' })
  vatPct!: string;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: () => '0.00' })
  taxDepositPct!: string;

  @Column({ type: 'jsonb', default: () => "'[1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5]'" })
  denominations!: number[];

  /** ISO weekday the reporting week starts on (1 = Monday). */
  @Column({ type: 'smallint', default: 1 })
  weekStart!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
