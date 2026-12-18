import { InitialSchema1795643158450 } from './1795643158450-initial-schema';
import { PendingAgentCleanups1795700000000 } from './1795700000000-pending-agent-cleanups';
import { ArchiveOrgsAndRestaurants1795800000000 } from './1795800000000-archive-orgs-and-restaurants';
import { Invitations1795900000000 } from './1795900000000-invitations';
import { PlatformConnections1796000000000 } from './1796000000000-platform-connections';
import { UberWebhooks1796100000000 } from './1796100000000-uber-webhooks';
import { MenuSnapshots1796200000000 } from './1796200000000-menu-snapshots';
import { UberReportJobs1796300000000 } from './1796300000000-uber-report-jobs';
import { UberFinancials1796400000000 } from './1796400000000-uber-financials';
import { UberReconciliation1796500000000 } from './1796500000000-uber-reconciliation';
import { UberOperational1796600000000 } from './1796600000000-uber-operational';
import { FinanceLedger1796700000000 } from './1796700000000-finance-ledger';
import { MediaAssets1796800000000 } from './1796800000000-media-assets';
import { MediaUsages1796900000000 } from './1796900000000-media-usages';
import { FinanceEntryReceipt1797000000000 } from './1797000000000-finance-entry-receipt';
import { MediaDocumentKinds1797100000000 } from './1797100000000-media-document-kinds';
import { Documents1797200000000 } from './1797200000000-documents';
import { Telegram1797300000000 } from './1797300000000-telegram';
import { Jobs1797400000000 } from './1797400000000-jobs';
import { MetaDataDeletion1797500000000 } from './1797500000000-meta-data-deletion';
import { MetaConnections1797600000000 } from './1797600000000-meta-connections';
import { MetaOauthStateBinding1797700000000 } from './1797700000000-meta-oauth-state-binding';
import { MetaPosts1797800000000 } from './1797800000000-meta-posts';
import { MetaPostsMedia1797900000000 } from './1797900000000-meta-posts-media';
import { MetaCommentReplies1798000000000 } from './1798000000000-meta-comment-replies';

/** Registrar aqui cada migracion nueva (lista explicita: funciona igual bajo tsc y swc). */
export const MIGRATIONS = [
  InitialSchema1795643158450,
  PendingAgentCleanups1795700000000,
  ArchiveOrgsAndRestaurants1795800000000,
  Invitations1795900000000,
  PlatformConnections1796000000000,
  UberWebhooks1796100000000,
  MenuSnapshots1796200000000,
  UberReportJobs1796300000000,
  UberFinancials1796400000000,
  UberReconciliation1796500000000,
  UberOperational1796600000000,
  FinanceLedger1796700000000,
  MediaAssets1796800000000,
  MediaUsages1796900000000,
  FinanceEntryReceipt1797000000000,
  MediaDocumentKinds1797100000000,
  Documents1797200000000,
  Telegram1797300000000,
  Jobs1797400000000,
  MetaDataDeletion1797500000000,
  MetaConnections1797600000000,
  MetaOauthStateBinding1797700000000,
  MetaPosts1797800000000,
  MetaPostsMedia1797900000000,
  MetaCommentReplies1798000000000,
];
