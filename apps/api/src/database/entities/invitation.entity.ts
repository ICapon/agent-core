import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { timestamptz } from './columns';
import { InvitationStatus, Role } from './enums';
import { Organization, User } from './tenancy.entity';

/**
 * Invitacion a una organizacion (KAN-50). El token en claro solo viaja en el enlace; en BD se guarda
 * unicamente su hash SHA-256 (hex). Una invitacion nunca puede otorgar el rol `owner`.
 * Solo puede haber una invitacion `pending` por (organizacion, email).
 */
@Entity('invitations')
@Check('email_lowercase', 'email = lower(email)')
@Check('role_not_owner', "role <> 'owner'")
@Index('UQ_invitations_org_email_pending', ['organizationId', 'email'], {
  unique: true,
  where: "status = 'pending'",
})
export class Invitation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization?: Organization;

  /** Siempre normalizado a minusculas (ver check constraint). */
  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ type: 'enum', enum: Role, enumName: 'role' })
  role!: Role;

  /** SHA-256 hex (64 caracteres) del token de invitacion. */
  @Column({ type: 'varchar', length: 64, unique: true })
  tokenHash!: string;

  @Column({ type: 'uuid' })
  invitedBy!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invited_by' })
  inviter?: User;

  @Column({
    type: 'enum',
    enum: InvitationStatus,
    enumName: 'invitation_status',
    default: InvitationStatus.pending,
  })
  status!: InvitationStatus;

  @Column(timestamptz())
  expiresAt!: Date;

  @Column({ type: 'uuid', nullable: true })
  acceptedBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'accepted_by' })
  acceptor?: User | null;

  @Column(timestamptz(true))
  acceptedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
