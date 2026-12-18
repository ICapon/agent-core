export enum Role {
  owner = 'owner',
  admin = 'admin',
  approver = 'approver', // puede publicar cambios
  proposer = 'proposer', // solo propone
  viewer = 'viewer',
}

export enum OrgType {
  restaurant = 'restaurant',
  agency = 'agency', // opera varios restaurantes
}

export enum Platform {
  uber_eats = 'uber_eats',
  rappi = 'rappi',
  didi_food = 'didi_food',
}

export enum ConnectionStatus {
  pending = 'pending',
  connected = 'connected',
  error = 'error',
  disconnected = 'disconnected',
}

export enum ListingStatus {
  active = 'active',
  paused = 'paused',
}

export enum ProposalStatus {
  draft = 'draft',
  pending_approval = 'pending_approval',
  approved = 'approved',
  rejected = 'rejected',
  applied = 'applied',
  failed = 'failed',
  rolled_back = 'rolled_back',
}

export enum ProposalSource {
  chat = 'chat',
  agent_alert = 'agent_alert', // el agente lo propuso solo
  schedule = 'schedule',
  api = 'api',
}

export enum ChangeKind {
  price = 'price',
  pause_product = 'pause_product',
  resume_product = 'resume_product',
  pause_store = 'pause_store',
  resume_store = 'resume_store',
  store_hours = 'store_hours',
  create_product = 'create_product',
  update_product = 'update_product',
}

export enum AlertKind {
  paused_by_mistake = 'paused_by_mistake',
  price_inconsistency = 'price_inconsistency',
  connection_error = 'connection_error',
  sales_anomaly = 'sales_anomaly',
  reconciliation_discrepancy = 'reconciliation_discrepancy', // KAN-157: payout/webhook no cuadran con el reporte
}

export enum AlertStatus {
  open = 'open',
  resolved = 'resolved',
  dismissed = 'dismissed',
}

export enum ImportStatus {
  uploaded = 'uploaded',
  processing = 'processing',
  review = 'review',
  completed = 'completed',
  failed = 'failed',
}

export enum InvitationStatus {
  pending = 'pending',
  accepted = 'accepted',
  revoked = 'revoked',
  expired = 'expired',
}
