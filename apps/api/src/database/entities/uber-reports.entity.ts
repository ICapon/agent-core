import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { timestamptz } from './columns';

export type UberReportJobStatus = 'requested' | 'ready' | 'downloaded' | 'ingested' | 'failed';

/** Una solicitud a la Reporting API de Uber (lote de hasta 50 tiendas, un tipo de reporte, un rango de fechas). KAN-154. */
@Entity('uber_report_jobs')
@Index('IDX_uber_report_jobs_type_requested', ['reportType', 'requestedAt'])
export class UberReportJob {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  reportType!: string;

  /** Ids de tienda de Uber del lote (`platform_accounts.external_store_id`). Sirven para atribuir filas al restaurante. */
  @Column({ type: 'text', array: true })
  storeIds!: string[];

  /** `YYYY-MM-DD` locales. */
  @Column({ type: 'date' })
  startDate!: string;

  @Column({ type: 'date' })
  endDate!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  workflowId!: string | null;

  @Index('IDX_uber_report_jobs_status')
  @Column({ type: 'varchar', length: 16, default: 'requested' })
  status!: UberReportJobStatus;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  /** Mensaje saneado (sin PII, sin cuerpo de Uber). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  downloadUrls!: string[];

  @Column(timestamptz())
  requestedAt!: Date;

  @Column(timestamptz(true))
  finishedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** CSV crudo descargado (reprocesable sin volver a pedirlo a Uber). Puede contener PII: retencion limitada, jamas en logs. */
@Entity('uber_report_files')
@Unique('UQ_uber_report_files_job_part', ['jobId', 'part'])
export class UberReportFile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_uber_report_files_job_id')
  @Column({ type: 'uuid' })
  jobId!: string;

  @ManyToOne(() => UberReportJob, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id', foreignKeyConstraintName: 'FK_uber_report_files_job' })
  job?: UberReportJob;

  @Column({ type: 'integer', default: 0 })
  part!: number;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'char', length: 64 })
  sha256!: string;

  @Column({ type: 'integer' })
  byteSize!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Index('IDX_uber_report_files_expires_at')
  @Column(timestamptz())
  expiresAt!: Date;
}
