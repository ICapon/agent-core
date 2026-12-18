/**
 * Espejo en UI de la matriz del backend (apps/api/src/organizations/role-permissions.ts).
 * Solo decide que controles mostrar; la autoridad es siempre el servidor (403/409).
 */
import type { MemberDtoRoleEnum } from "@agent-core/app-api-client";

/** Valores literales de los enums de rol generados (los DTO usan enums distintos por modelo; los literales son compatibles). */
export type Role = `${MemberDtoRoleEnum}`;

export const ROLES: readonly Role[] = ["owner", "admin", "approver", "proposer", "viewer"];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Propietario",
  admin: "Administrador",
  approver: "Aprobador",
  proposer: "Proponente",
  viewer: "Solo lectura",
};

const MANAGEABLE: Record<Role, readonly Role[]> = {
  owner: ["owner", "admin", "approver", "proposer", "viewer"],
  admin: ["approver", "proposer", "viewer"],
  approver: [],
  proposer: [],
  viewer: [],
};

const INVITABLE: Record<Role, readonly Role[]> = {
  owner: ["admin", "approver", "proposer", "viewer"],
  admin: ["approver", "proposer", "viewer"],
  approver: [],
  proposer: [],
  viewer: [],
};

/** Puede gestionar (cambiar rol / quitar) a un miembro con rol `target`. */
export const canManageRole = (actor: Role, target: Role) => MANAGEABLE[actor].includes(target);

/** Roles con los que `actor` puede invitar (nunca `owner`). */
export const invitableRoles = (actor: Role): readonly Role[] => INVITABLE[actor];

export const canInvite = (actor: Role | undefined) => !!actor && INVITABLE[actor].length > 0;

/** Roles a los que `actor` puede cambiar a un miembro existente; vacio si no puede o es el mismo usuario. */
export function assignableRoles(actor: Role, current: Role, isSelf: boolean): readonly Role[] {
  if (isSelf || !canManageRole(actor, current)) return [];
  return actor === "owner" ? ROLES : MANAGEABLE[actor];
}
