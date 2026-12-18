import type { DocumentDto, DocumentListDto, DocumentQuotaDto, UpdateDocumentDto } from "@agent-core/app-api-client";

export type DocumentItem = DocumentDto;
export type DocumentList = DocumentListDto;
export type DocumentQuota = DocumentQuotaDto;
export type DocumentPatch = UpdateDocumentDto;

/** Uniones de string propias: los enums generados son nominales; se castean en `queries.ts` al llamar a la API. */
export const DOCUMENT_KINDS = ["finance_document", "report", "document_other"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_CATEGORIES = [
  "expense_receipt",
  "supplier_invoice",
  "sales_report",
  "bank_statement",
  "payroll",
  "tax_document",
  "inventory_sheet",
  "contract",
  "menu_or_price_list",
  "other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
/** Solo owner/admin ven y editan estas categorías (contrato 2.3). */
export const SENSITIVE_CATEGORIES: readonly DocumentCategory[] = ["payroll", "bank_statement"];

export const CLASSIFICATION_STATUSES = ["pending", "classified", "needs_review", "confirmed", "failed"] as const;
export type ClassificationStatus = (typeof CLASSIFICATION_STATUSES)[number];

export interface DocumentFilters {
  category?: DocumentCategory;
  classificationStatus?: ClassificationStatus;
  restaurantId?: string;
  periodFrom?: string;
  periodTo?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

/** Mismos valores por defecto que la API (DOCUMENTS_MAX_BYTES / DOCUMENTS_ALLOWED_MIME / MEDIA_*); la API es la fuente de verdad. */
export const DOCUMENTS_MAX_BYTES = 25 * 1024 * 1024;
export const DOCUMENT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
export const DOCUMENT_DOC_MIME = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "text/plain",
] as const;
/** Windows reporta `.csv` (y a veces `.xls`) con este MIME: se desambigua por extensión en `resolveContentType`. */
export const MS_EXCEL_MIME = "application/vnd.ms-excel";
export const DOCUMENT_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export const DOCUMENTS_ACCEPT = [...DOCUMENT_DOC_MIME, ...DOCUMENT_IMAGE_MIME] as const;

/** Con confianza >= este umbral la IA deja el documento en `classified` (contrato P9); «Confirmar todos» solo toca esos. */
export const HIGH_CONFIDENCE = 0.85;
