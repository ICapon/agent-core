import { Document } from './document.entity';
import { TelegramLink, TelegramLinkToken, TelegramProcessedUpdate } from './telegram.entity';
import { Invitation } from './invitation.entity';
import { Job } from './job.entity';
import { MetaAsset, MetaConnection, MetaDataDeletionRequest, MetaOauthState, MetaPost, MetaCommentReply } from './meta.entity';
import { MediaAsset, MediaUsage } from './media.entity';
import { OauthState } from './oauth-state.entity';
import { RefreshToken } from './auth.entity';
import { PendingAgentCleanup } from './pending-agent-cleanup.entity';
import { ExternalOrder, UberWebhookEvent } from './uber-webhook.entity';
import { UberReportFile, UberReportJob } from './uber-reports.entity';
import { UberDiscrepancy, UberOrderFinancial, UberOrderItemSale, UberPayout } from './uber-analytics.entity';
import { UberItemReview, UberOrderError, UberOrderHistory, UberReview, UberStoreDowntime } from './uber-operational.entity';
import {
  FinanceAuditLog,
  FinanceCategory,
  FinanceCounterparty,
  FinanceEntry,
  FinanceEntryDraft,
  FinancePaymentMethod,
  FinanceSettings,
} from './finance.entity';
import { Category, MenuImport, MenuVersion, Product, ProductListing } from './catalog.entity';
import { Branch, Membership, Organization, PlatformAccount, Restaurant, User } from './tenancy.entity';
import {
  Alert,
  AuditLog,
  BusinessMemory,
  ChangeItem,
  ChangeProposal,
  DailyReport,
  Order,
  OrderItem,
} from './workflow.entity';

export * from './auth.entity';
export * from './catalog.entity';
export * from './document.entity';
export * from './enums';
export * from './finance.entity';
export * from './invitation.entity';
export * from './job.entity';
export * from './meta.entity';
export * from './media.entity';
export * from './oauth-state.entity';
export * from './pending-agent-cleanup.entity';
export * from './telegram.entity';
export * from './tenancy.entity';
export * from './uber-analytics.entity';
export * from './uber-operational.entity';
export * from './uber-reports.entity';
export * from './uber-webhook.entity';
export * from './workflow.entity';

export const ENTITIES = [
  // tenancy
  Organization,
  User,
  Membership,
  Restaurant,
  Branch,
  PlatformAccount,
  Invitation,
  OauthState,
  // auth
  RefreshToken,
  // catalog
  Category,
  Product,
  ProductListing,
  MenuVersion,
  MenuImport,
  // workflow
  ChangeProposal,
  ChangeItem,
  AuditLog,
  Alert,
  BusinessMemory,
  Order,
  OrderItem,
  DailyReport,
  // reconciliacion con el agente
  PendingAgentCleanup,
  // webhooks de plataformas
  UberWebhookEvent,
  ExternalOrder,
  // Reporting API de Uber (KAN-154)
  UberReportJob,
  UberReportFile,
  // Analiticas de Uber (KAN-155)
  UberOrderFinancial,
  UberOrderItemSale,
  UberPayout,
  UberDiscrepancy,
  // Reportes operativos y resenas (KAN-158)
  UberStoreDowntime,
  UberOrderError,
  UberOrderHistory,
  UberReview,
  UberItemReview,
  // Operational accounting (KAN-176)
  FinanceCategory,
  FinancePaymentMethod,
  FinanceCounterparty,
  FinanceEntry,
  FinanceEntryDraft,
  FinanceAuditLog,
  FinanceSettings,
  // Media (KAN-240)
  MediaAsset,
  MediaUsage,
  // Documents (KAN-318)
  Document,
  // Telegram (KAN-357)
  TelegramLinkToken,
  TelegramLink,
  TelegramProcessedUpdate,
  // Generic jobs (KAN-278)
  Job,
  // Meta (KAN-244)
  MetaDataDeletionRequest,
  MetaConnection,
  MetaAsset,
  MetaOauthState,
  MetaPost,
  MetaCommentReply,
];
