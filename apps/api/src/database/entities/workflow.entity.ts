import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { jsonbObject } from './columns';
import { Organization, User } from './tenancy.entity';

/**
 * Nota: `conversations`/`messages` (y su checkpoint) pertenecen al agente (esquema `agent`).
 */

/** Bitacora: quien cambio que y cuando. Append-only. */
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

  @Column(jsonbObject)
  payload!: Record<string, unknown>;

  @Index()
  @CreateDateColumn({ type: 'timestamptz', name: 'at' })
  at!: Date;
}

/** Memoria del negocio: reglas como 'responde siempre en espanol'. Embedding pgvector(1536). */
@Entity('business_memories')
export class BusinessMemory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization?: Organization;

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
