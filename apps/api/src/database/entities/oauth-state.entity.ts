import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { timestamptz } from './columns';
import { Platform } from './enums';
import { Branch, User } from './tenancy.entity';

/**
 * `state` del flujo OAuth authorization_code (KAN-66). Solo se guarda el hash SHA-256 (hex) del state;
 * es de un solo uso (`usedAt`), esta ligado al usuario y a la sucursal y vence a los pocos minutos.
 */
@Entity('oauth_states')
export class OauthState {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  stateHash!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'uuid' })
  branchId!: string;

  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch?: Branch;

  @Column({ type: 'enum', enum: Platform, enumName: 'platform' })
  platform!: Platform;

  @Column(timestamptz())
  expiresAt!: Date;

  @Column(timestamptz(true))
  usedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
