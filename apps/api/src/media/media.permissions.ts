import { isDocumentKind, MediaKind, Role } from '../database/entities';

/**
 * Media permissions (KAN-240, decision D5). Pure functions.
 *   owner, admin             -> every kind
 *   approver, proposer       -> `finance_receipt` and every document kind (they capture finance entries / documents)
 *   viewer                   -> nothing
 */
const ALL: readonly Role[] = [Role.owner, Role.admin];
const RECEIPT_ONLY: readonly Role[] = [Role.approver, Role.proposer];

export function canManageMedia(role: Role, kind: MediaKind): boolean {
  return ALL.includes(role) || ((kind === 'finance_receipt' || isDocumentKind(kind)) && RECEIPT_ONLY.includes(role));
}

/** Image kinds a role may see in `/media` listings; `null` = all. Document kinds never come out of `/media` (they are read through `/documents`). */
export function visibleKinds(role: Role): MediaKind[] | null {
  if (ALL.includes(role)) return null;
  return RECEIPT_ONLY.includes(role) ? ['finance_receipt'] : [];
}
