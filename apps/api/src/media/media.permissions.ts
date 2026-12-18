import { isDocumentKind, MediaKind, Role } from '../database/entities';

/**
 * Media permissions. Pure functions.
 *   owner, admin             -> every kind
 *   approver, proposer       -> `other` images and every document kind
 *   viewer                   -> nothing
 */
const ALL: readonly Role[] = [Role.owner, Role.admin];
const CONTRIBUTORS: readonly Role[] = [Role.approver, Role.proposer];

export function canManageMedia(role: Role, kind: MediaKind): boolean {
  return ALL.includes(role) || ((kind === 'other' || isDocumentKind(kind)) && CONTRIBUTORS.includes(role));
}

/** Image kinds a role may see in `/media` listings; `null` = all. Document kinds never come out of `/media` (they are read through `/documents`). */
export function visibleKinds(role: Role): MediaKind[] | null {
  if (ALL.includes(role)) return null;
  return CONTRIBUTORS.includes(role) ? ['other'] : [];
}
