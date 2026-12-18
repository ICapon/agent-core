import { DocumentCategory, Role, SENSITIVE_CATEGORIES } from '../database/entities';

/**
 * Permisos de documentos (KAN-318, decision D5). Funciones puras, unica fuente de verdad.
 *   owner, admin        -> todo
 *   approver, proposer  -> documentos con `category` NO sensible y no nula, mas los suyos mientras `category IS NULL`;
 *                          no pueden asignar una categoria sensible (`payroll`, `bank_statement`)
 *   viewer              -> nada
 * Un documento que el rol no puede ver responde 404 (no filtra existencia).
 */
const MANAGE: readonly Role[] = [Role.owner, Role.admin];
const CAPTURE: readonly Role[] = [Role.approver, Role.proposer];

/** Los datos de un documento que importan para decidir permisos. */
export interface DocumentAccessInfo {
  category: DocumentCategory | null;
  /** `media_assets.created_by`. */
  createdBy: string | null;
}

export const isSensitiveCategory = (c: DocumentCategory | null): boolean => c !== null && SENSITIVE_CATEGORIES.includes(c);

/** Subir y listar entran por aqui; el viewer queda fuera. */
export const canAccessDocuments = (role: Role): boolean => MANAGE.includes(role) || CAPTURE.includes(role);

export function canViewDocument(role: Role, userId: string, d: DocumentAccessInfo): boolean {
  if (MANAGE.includes(role)) return true;
  if (!CAPTURE.includes(role)) return false;
  return d.category === null ? d.createdBy === userId : !isSensitiveCategory(d.category);
}

/** Editar, confirmar y reclasificar. */
export function canEditDocument(role: Role, userId: string, d: DocumentAccessInfo): boolean {
  return MANAGE.includes(role) || (canViewDocument(role, userId, d) && !isSensitiveCategory(d.category));
}

/** Asignar `category` (los roles de captura no pueden dejar una categoria sensible). */
export function canAssignCategory(role: Role, category: DocumentCategory | null): boolean {
  return MANAGE.includes(role) || !isSensitiveCategory(category);
}

export function canDeleteDocument(role: Role, userId: string, d: DocumentAccessInfo): boolean {
  if (MANAGE.includes(role)) return true;
  return CAPTURE.includes(role) && d.createdBy === userId && !isSensitiveCategory(d.category);
}

/** Categorias que el rol NO ve (para filtros SQL); `null` = ve todas. */
export const hiddenCategories = (role: Role): readonly DocumentCategory[] | null => (MANAGE.includes(role) ? null : SENSITIVE_CATEGORIES);
export const seesAllDocuments = (role: Role): boolean => MANAGE.includes(role);
