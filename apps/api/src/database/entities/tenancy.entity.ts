import {
  Check,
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
import { jsonbArray, jsonbObject, timestamptz } from './columns';
import { ConnectionStatus, OrgType, Platform, Role } from './enums';

/** Tenant. Una agencia puede tener varios restaurantes (multi-marca). */
@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'enum', enum: OrgType, enumName: 'org_type', default: OrgType.restaurant })
  type!: OrgType;

  @Column(jsonbObject)
  settings!: Record<string, unknown>;

  /** Archivado (baja logica): no se borra, se oculta de los listados por defecto. */
  @Column(timestamptz(true))
  archivedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => Restaurant, (r) => r.organization)
  restaurants?: Restaurant[];
}

@Entity('users')
@Check('email_lowercase', 'email = lower(email)')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Siempre normalizado a minusculas (ver check constraint). */
  @Column({ type: 'varchar', length: 320, unique: true })
  email!: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  name!: string;

  @Column({ type: 'varchar', length: 255 })
  passwordHash!: string;

  /** Para WhatsApp. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  phone!: string | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('memberships')
@Unique(['userId', 'organizationId'])
export class Membership {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization?: Organization;

  @Column({ type: 'enum', enum: Role, enumName: 'role', default: Role.viewer })
  role!: Role;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Marca. */
@Entity('restaurants')
export class Restaurant {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, (o) => o.restaurants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization?: Organization;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 3, default: 'MXN' })
  currency!: string;

  @Column({ type: 'varchar', length: 64, default: 'America/Mexico_City' })
  timezone!: string;

  /** Archivado (baja logica). */
  @Column(timestamptz(true))
  archivedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => Branch, (b) => b.restaurant)
  branches?: Branch[];
}

/** Sucursal. */
@Entity('branches')
export class Branch {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, (r) => r.branches, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant?: Restaurant;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  address!: string | null;

  /** Horario semanal. */
  @Column(jsonbObject)
  hours!: Record<string, unknown>;

  @Column(jsonbArray)
  holidayHours!: unknown[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** Cuenta conectada de Uber Eats / Rappi / DiDi para una sucursal. */
@Entity('platform_accounts')
@Unique(['branchId', 'platform'])
@Index('UQ_platform_accounts_platform_store', ['platform', 'externalStoreId'], {
  unique: true,
  where: 'external_store_id IS NOT NULL',
})
export class PlatformAccount {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  branchId!: string;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform' })
  platform!: Platform;

  @Column({ type: 'varchar', length: 128, nullable: true })
  externalStoreId!: string | null;

  @Column({
    type: 'enum',
    enum: ConnectionStatus,
    enumName: 'connection_status',
    default: ConnectionStatus.pending,
  })
  status!: ConnectionStatus;

  /** Cifrado a nivel de aplicacion (Fernet en el modelo original). */
  @Column({ type: 'bytea', nullable: true })
  credentialsEncrypted!: Buffer | null;

  @Column(timestamptz(true))
  lastSyncAt!: Date | null;

  /** Usuario que conecto la cuenta (KAN-66). */
  @Column({ type: 'uuid', nullable: true })
  connectedBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'connected_by' })
  connector?: User | null;

  @Column(timestamptz(true))
  connectedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
