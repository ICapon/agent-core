import { Role } from '../database/entities';

/**
 * Matriz de permisos de gestion de miembros (KAN-50). Unica fuente de verdad: funciones puras.
 *
 * Gestionar a un miembro (cambiar rol / expulsar), segun el rol del actor y el rol actual del objetivo:
 *   owner    -> owner, admin, approver, proposer, viewer (todo)
 *   admin    -> approver, proposer, viewer (nunca owners ni otros admins)
 *   resto    -> nada
 *
 * Invitar con un rol:
 *   owner    -> admin, approver, proposer, viewer
 *   admin    -> approver, proposer, viewer
 *   resto    -> nada
 *   Nunca se invita como `owner`.
 *
 * Asignar un rol a un miembro existente (el actor ya puede gestionar al objetivo):
 *   - nadie cambia su propio rol;
 *   - owner puede asignar cualquier rol (incluido `owner`: promocion de un miembro existente);
 *   - admin puede asignar approver, proposer, viewer (no admin ni owner).
 */

const MANAGEABLE: Record<Role, readonly Role[]> = {
  [Role.owner]: [
    Role.owner,
    Role.admin,
    Role.approver,
    Role.proposer,
    Role.viewer,
  ],
  [Role.admin]: [Role.approver, Role.proposer, Role.viewer],
  [Role.approver]: [],
  [Role.proposer]: [],
  [Role.viewer]: [],
};

const INVITABLE: Record<Role, readonly Role[]> = {
  [Role.owner]: [Role.admin, Role.approver, Role.proposer, Role.viewer],
  [Role.admin]: [Role.approver, Role.proposer, Role.viewer],
  [Role.approver]: [],
  [Role.proposer]: [],
  [Role.viewer]: [],
};

/** Puede el actor gestionar (cambiar rol, quitar) a un miembro cuyo rol actual es `targetRole`. */
export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  return MANAGEABLE[actorRole].includes(targetRole);
}

/** Puede el actor crear una invitacion que otorgue `inviteRole`. Nunca `owner`. */
export function canInviteWithRole(actorRole: Role, inviteRole: Role): boolean {
  return INVITABLE[actorRole].includes(inviteRole);
}

/**
 * Puede el actor cambiar a un miembro existente (rol actual `currentRole`) al rol `newRole`.
 * `isSelf`: el objetivo es el propio actor (nadie se cambia su propio rol).
 */
export function canAssignRole(
  actorRole: Role,
  currentRole: Role,
  newRole: Role,
  isSelf = false,
): boolean {
  if (isSelf) return false;
  if (!canManageRole(actorRole, currentRole)) return false;
  if (actorRole === Role.owner) return true; // puede promover a owner a un miembro existente
  return canManageRole(actorRole, newRole);
}
