export enum Role {
  owner = 'owner',
  admin = 'admin',
  approver = 'approver', // puede aprobar propuestas
  proposer = 'proposer', // solo propone
  viewer = 'viewer',
}

export enum InvitationStatus {
  pending = 'pending',
  accepted = 'accepted',
  revoked = 'revoked',
  expired = 'expired',
}
