import type { ClassificationStatus, DocumentCategory, DocumentKind } from "@/lib/documents/types";

export const KIND_LABELS: Record<DocumentKind, string> = {
  finance_document: "Documento financiero",
  report: "Reporte",
  document_other: "Otro documento",
};

export const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  expense_receipt: "Ticket de gasto",
  supplier_invoice: "Factura de proveedor",
  sales_report: "Reporte de ventas",
  bank_statement: "Estado de cuenta",
  payroll: "Nómina",
  tax_document: "Documento fiscal",
  inventory_sheet: "Inventario",
  contract: "Contrato",
  menu_or_price_list: "Menú o lista de precios",
  other: "Otro",
};

export const STATUS_LABELS: Record<ClassificationStatus, string> = {
  pending: "Clasificando…",
  classified: "Clasificado",
  needs_review: "Requiere revisión",
  confirmed: "Confirmado",
  failed: "Falló",
};

export const ERROR_LABELS: Record<string, string> = {
  unsupported_format: "Formato no soportado",
  corrupt_file: "El archivo está dañado o protegido con contraseña",
  too_large: "El archivo es demasiado grande",
  needs_ocr: "No se pudo leer el texto (documento escaneado)",
  extraction_failed: "No se pudo extraer el contenido",
  classification_failed: "No se pudo clasificar",
  llm_unavailable: "El servicio de IA no está disponible por ahora",
  indexing_failed: "No se pudo indexar para el chat",
  max_attempts: "Se agotaron los intentos de clasificación",
  timeout: "La clasificación tardó demasiado",
  quota_exceeded: "Se alcanzó el límite diario de documentos; se reintentará automáticamente",
};
