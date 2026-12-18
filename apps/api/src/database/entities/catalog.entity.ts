import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { money } from './columns';
import { ImportStatus, ListingStatus, Platform } from './enums';
import { Branch, Restaurant } from './tenancy.entity';
import { ChangeProposal } from './workflow.entity';

@Entity('categories')
export class Category {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'integer', default: 0 })
  position!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Catalogo unico: fuente de verdad. */
@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'uuid', nullable: true })
  categoryId!: string | null;

  @ManyToOne(() => Category, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'category_id' })
  category?: Category | null;

  @Index()
  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column(money)
  basePrice!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  imageUrl!: string | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => ProductListing, (l) => l.product, { cascade: true })
  listings?: ProductListing[];
}

/** Producto en una plataforma: precio y estado por plataforma. */
@Entity('product_listings')
@Unique(['productId', 'platform'])
export class ProductListing {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  productId!: string;

  @ManyToOne(() => Product, (p) => p.listings, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product?: Product;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform' })
  platform!: Platform;

  @Column(money)
  price!: string;

  @Column({ type: 'enum', enum: ListingStatus, enumName: 'listing_status', default: ListingStatus.active })
  status!: ListingStatus;

  @Column({ type: 'varchar', length: 128, nullable: true })
  externalId!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Snapshot del menu para versiones y rollback. */
@Entity('menu_versions')
@Index('UQ_menu_versions_branch_platform_number', ['branchId', 'platform', 'number'], { unique: true, where: 'branch_id IS NOT NULL' })
export class MenuVersion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  /** Sucursal y plataforma de origen del snapshot (KAN-133). `null` en versiones antiguas sin origen. */
  @Index('IDX_menu_versions_branch_id')
  @Column({ type: 'uuid', nullable: true })
  branchId!: string | null;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform', nullable: true })
  platform!: Platform | null;

  /** Numero de version dentro de (restaurante, sucursal, plataforma). */
  @Column({ type: 'integer' })
  number!: number;

  /** Menu en el modelo canonico (`{categories, items}`). */
  @Column({ type: 'jsonb' })
  snapshot!: Record<string, unknown>;

  /** Payload original de la plataforma, sin perder campos propios. */
  @Column({ type: 'jsonb', nullable: true, select: false }) // pesado y nunca se lee: no viaja en los find()
  raw!: unknown;

  /** sha256 del snapshot canonico: una lectura identica no crea version. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  contentHash!: string | null;

  /** Cambios respecto a la version anterior (`{added, removed, changed}`). */
  @Column({ type: 'jsonb', nullable: true })
  diff!: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  syncedAt!: Date | null;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch | null;

  @Column({ type: 'uuid', nullable: true })
  proposalId!: string | null;

  @ManyToOne(() => ChangeProposal, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'proposal_id' })
  proposal?: ChangeProposal | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Importar menu desde foto/PDF (vision). */
@Entity('menu_imports')
export class MenuImport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'varchar', length: 500 })
  fileUrl!: string;

  @Column({ type: 'enum', enum: ImportStatus, enumName: 'import_status', default: ImportStatus.uploaded })
  status!: ImportStatus;

  @Column({ type: 'jsonb', nullable: true })
  extracted!: Record<string, unknown> | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
