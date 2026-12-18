import type { DocumentItem } from "./types";

/** Roles de captura de finanzas (mismo conjunto que `finance.permissions` de la API). */
export const FINANCE_CAPTURE_ROLES = ["owner", "admin", "approver", "proposer"] as const;
/** Categorías de documento que pueden respaldar un movimiento (contrato 12.2); las sensibles quedan fuera. */
export const FINANCE_RECEIPT_CATEGORIES = ["expense_receipt", "supplier_invoice"] as const;

export const canCaptureFinance = (role: string | null | undefined) => !!role && (FINANCE_CAPTURE_ROLES as readonly string[]).includes(role);

/** ¿Se puede ofrecer «Crear movimiento de finanzas» para este documento? (la API vuelve a validar). */
export function canCreateEntryFromDocument(doc: DocumentItem, role: string | null | undefined): boolean {
  return createEntryBlockedReason(doc, role) === null;
}

/** Por qué no se ofrece la acción (para mostrarlo en vez de ocultarla en silencio). */
export function createEntryBlockedReason(doc: DocumentItem, role: string | null | undefined): string | null {
  if (!canCaptureFinance(role)) return "Tu rol no puede registrar movimientos de finanzas.";
  if (doc.classification_status !== "classified" && doc.classification_status !== "confirmed") return "Primero espera la clasificación y revisa el documento.";
  if (!doc.category || !(FINANCE_RECEIPT_CATEGORIES as readonly string[]).includes(doc.category)) return "Solo los tickets de gasto y las facturas de proveedor pueden respaldar un movimiento.";
  if (doc.usage_count > 0) return "Este documento ya está en uso como comprobante.";
  return null;
}

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export interface EntryPrefill {
  amount: string;
  currency: string | null;
  date: string;
  vendor: string;
  description: string;
  restaurantId: string | null;
}

/** Valores iniciales del alta: fecha = fin del periodo (o inicio, o hoy), descripción = título del documento. */
export function entryPrefillFromDocument(doc: DocumentItem, fallbackRestaurantId?: string): EntryPrefill {
  return {
    amount: doc.amount ?? "",
    currency: doc.currency ?? null,
    date: doc.period_to ?? doc.period_from ?? isoToday(),
    vendor: doc.vendor ?? "",
    description: (doc.title ?? doc.vendor ?? doc.media.original_filename ?? "").slice(0, 500),
    restaurantId: doc.restaurant_id ?? fallbackRestaurantId ?? null,
  };
}

/** Mensaje claro para los errores del alta con comprobante-documento (422 categoría, 409 ya usado). */
export function createEntryErrorMessage(err: unknown, fallback: string): string {
  const status = (err as { status?: number })?.status;
  if (status === 409) return "Este documento ya respalda otro movimiento. Anula ese movimiento primero o usa otro documento.";
  if (status === 422) return (err as Error).message || "El documento debe estar clasificado como ticket de gasto o factura de proveedor.";
  if (status === 403) return "Tu rol no puede registrar movimientos de finanzas.";
  if (status === 404) return "El documento ya no existe o tu rol ya no tiene acceso.";
  return fallback;
}
