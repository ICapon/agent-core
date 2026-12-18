import { Document } from './document.entity';
import { TelegramLink, TelegramLinkToken, TelegramProcessedUpdate } from './telegram.entity';
import { Invitation } from './invitation.entity';
import { Job } from './job.entity';
import { MetaAsset, MetaConnection, MetaDataDeletionRequest, MetaOauthState, MetaPost, MetaCommentReply } from './meta.entity';
import { MediaAsset, MediaUsage } from './media.entity';
import { RefreshToken } from './auth.entity';
import { PendingAgentCleanup } from './pending-agent-cleanup.entity';
import { Membership, Organization, User } from './tenancy.entity';
import { AuditLog, BusinessMemory } from './workflow.entity';

export * from './auth.entity';
export * from './document.entity';
export * from './enums';
export * from './invitation.entity';
export * from './job.entity';
export * from './meta.entity';
export * from './media.entity';
export * from './pending-agent-cleanup.entity';
export * from './telegram.entity';
export * from './tenancy.entity';
export * from './workflow.entity';

export const ENTITIES = [
  // tenancy
  Organization,
  User,
  Membership,
  Invitation,
  // auth
  RefreshToken,
  // audit + memory
  AuditLog,
  BusinessMemory,
  // reconciliacion con el agente
  PendingAgentCleanup,
  // Media
  MediaAsset,
  MediaUsage,
  // Documents
  Document,
  // Telegram
  TelegramLinkToken,
  TelegramLink,
  TelegramProcessedUpdate,
  // Generic jobs
  Job,
  // Meta
  MetaDataDeletionRequest,
  MetaConnection,
  MetaAsset,
  MetaOauthState,
  MetaPost,
  MetaCommentReply,
];
