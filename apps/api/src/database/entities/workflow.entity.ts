import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { jsonbObject, money, timestamptz } from './columns';
import {
  AlertKind,
  AlertStatus,
  ChangeKind,
  Platform,
  ProposalSource,
  ProposalStatus,
} from './enums';
import { Branch, Organization, Restaurant, User } from './tenancy.entity';

/**
 * Nota: `conversations`/`messages` (y su checkpoint) pertenecen al agente (esquema `agent`),
 * por eso `conversationId` es una referencia logica sin FK.
 */

/** Cambio armado por el agente: se revisa (antes/despues) y se aprueba. */
@Entity('change_proposals')
export class ChangeProposal {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'uuid', nullable: true })
  createdBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator?: User | null;

  @Column({ type: 'uuid', nullable: true })
  approvedBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approved_by' })
  approver?: User | null;

  /** Referencia logica a agent.conversations (sin FK entre esquemas). */
  @Column({ type: 'uuid', nullable: true })
  conversationId!: string | null;

  @Column({ type: 'enum', enum: ProposalSource, enumName: 'proposal_source', default: ProposalSource.chat })
  source!: ProposalSource;

  @Index()
  @Column({ type: 'enum', enum: ProposalStatus, enumName: 'proposal_status', default: ProposalStatus.draft })
  status!: ProposalStatus;

  @Column({ type: 'varchar', length: 500 })
  summary!: string;

  @Column(timestamptz(true))
  decidedAt!: Date | null;

  @Column(timestamptz(true))
  appliedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => ChangeItem, (i) => i.proposal, { cascade: true })
  items?: ChangeItem[];
}

@Entity('change_items')
export class ChangeItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  proposalId!: string;

  @ManyToOne(() => ChangeProposal, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'proposal_id' })
  proposal?: ChangeProposal;

  @Column({ type: 'enum', enum: ChangeKind, enumName: 'change_kind' })
  kind!: ChangeKind;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform', nullable: true })
  platform!: Platform | null;

  @Column({ type: 'uuid', nullable: true })
  productId!: string | null;

  @ManyToOne('Product', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'product_id' })
  product?: unknown;

  @Column({ type: 'uuid', nullable: true })
  branchId!: string | null;

  @ManyToOne(() => Branch, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch | null;

  @Column(jsonbObject)
  before!: Record<string, unknown>;

  @Column(jsonbObject)
  after!: Record<string, unknown>;

  /** Respuesta de la plataforma. */
  @Column({ type: 'jsonb', nullable: true })
  result!: Record<string, unknown> | null;
}

/** Bitacora: quien cambio que, cuando y en que plataforma. Append-only. */
@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization?: Organization;

  @Column({ type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'actor_user_id' })
  actor?: User | null;

  /** user | agent | system */
  @Column({ type: 'varchar', length: 20, default: 'user' })
  actorKind!: string;

  @Index()
  @Column({ type: 'varchar', length: 80 })
  action!: string;

  @Column({ type: 'varchar', length: 60 })
  entityType!: string;

  @Column({ type: 'uuid', nullable: true })
  entityId!: string | null;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform', nullable: true })
  platform!: Platform | null;

  @Column(jsonbObject)
  payload!: Record<string, unknown>;

  @Index()
  @CreateDateColumn({ type: 'timestamptz', name: 'at' })
  at!: Date;
}

@Entity('alerts')
export class Alert {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'enum', enum: AlertKind, enumName: 'alert_kind' })
  kind!: AlertKind;

  @Column({ type: 'enum', enum: AlertStatus, enumName: 'alert_status', default: AlertStatus.open })
  status!: AlertStatus;

  @Column({ type: 'text' })
  message!: string;

  @Column(jsonbObject)
  data!: Record<string, unknown>;

  @Column({ type: 'uuid', nullable: true })
  proposalId!: string | null;

  @ManyToOne(() => ChangeProposal, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'proposal_id' })
  proposal?: ChangeProposal | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Memoria del negocio: reglas como 'nunca subas las bebidas'. Embedding pgvector(1536). */
@Entity('business_memories')
export class BusinessMemory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'text' })
  content!: string;

  /** rule | preference | fact */
  @Column({ type: 'varchar', length: 30, default: 'rule' })
  kind!: string;

  @Column({
    type: 'vector' as 'varchar',
    length: 1536,
    nullable: true,
    transformer: {
      to: (v: number[] | null | undefined) => (v == null ? v : `[${v.join(',')}]`),
      from: (v: string | null) => (v == null ? null : (JSON.parse(v) as number[])),
    },
  })
  embedding!: number[] | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Pedidos sincronizados de las plataformas, base de analitica. */
@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Index()
  @Column({ type: 'uuid' })
  branchId!: string;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform' })
  platform!: Platform;

  @Index()
  @Column({ type: 'varchar', length: 128 })
  externalId!: string;

  @Index()
  @Column(timestamptz())
  placedAt!: Date;

  @Column(money)
  gross!: string;

  @Column({ ...money, default: 0 })
  commission!: string;

  @OneToMany(() => OrderItem, (i) => i.order, { cascade: true })
  items?: OrderItem[];
}

@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order?: Order;

  @Column({ type: 'uuid', nullable: true })
  productId!: string | null;

  @ManyToOne('Product', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'product_id' })
  product?: unknown;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'integer', default: 1 })
  quantity!: number;

  @Column(money)
  unitPrice!: string;
}

@Entity('daily_reports')
export class DailyReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column(timestamptz())
  date!: Date;

  @Column({ type: 'text' })
  summary!: string;

  @Column(jsonbObject)
  metrics!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
