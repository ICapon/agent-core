import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Tarea de reconciliacion: el borrado en Nest ya se hizo pero el agente no confirmo el borrado de sus datos
 * (conversaciones/mensajes). Sin FK a organizations: la organizacion ya no existe. Un job la reintenta.
 */
@Entity('pending_agent_cleanups')
export class PendingAgentCleanup {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_pending_agent_cleanups_tenant')
  @Column({ type: 'uuid' })
  tenantId!: string;

  /** Opcional: limita el borrado a los datos de un usuario del tenant. */
  @Column({ type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ type: 'text', nullable: true })
  lastError!: string | null;

  @Index('IDX_pending_agent_cleanups_next_attempt')
  @Column({ type: 'timestamptz', default: () => 'now()' })
  nextAttemptAt!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
