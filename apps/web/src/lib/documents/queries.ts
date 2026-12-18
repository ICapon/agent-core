"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import type { ConfirmDocumentDto, CreateMediaUploadDto, ListDocumentsCategoryEnum, ListDocumentsClassificationStatusEnum, UpdateDocumentDto } from "@agent-core/app-api-client";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";
import {
  DOCUMENT_DOC_MIME,
  DOCUMENT_IMAGE_MAX_BYTES,
  DOCUMENT_IMAGE_MIME,
  DOCUMENT_MIME_BY_EXT,
  DOCUMENTS_MAX_BYTES,
  MS_EXCEL_MIME,
  type DocumentFilters,
  type DocumentItem,
  type DocumentKind,
  type DocumentPatch,
} from "./types";

export const documentsKeys = {
  all: ["documents"] as const,
  org: (orgId: string) => [...documentsKeys.all, orgId] as const,
  list: (orgId: string, filters: DocumentFilters) => [...documentsKeys.org(orgId), "list", filters] as const,
  detail: (orgId: string, id: string) => [...documentsKeys.org(orgId), "detail", id] as const,
};

type OrgId = string | null | undefined;

/** Intervalo de refetch mientras el documento sigue en `pending` (la clasificación corre en el agente). */
export const POLL_INTERVAL_MS = 2500;
const isPending = (d: DocumentItem | undefined) => d?.classification_status === "pending";

export function useDocuments(organizationId: OrgId, filters: DocumentFilters = {}) {
  return useQuery({
    queryKey: documentsKeys.list(organizationId ?? "", filters),
    enabled: !!organizationId,
    // Refresca solo mientras haya algun documento clasificandose.
    refetchInterval: (q) => (q.state.data?.items.some(isPending) ? POLL_INTERVAL_MS : false),
    queryFn: async () =>
      (
        await getApis().documents.listDocuments({
          organizationId: organizationId!,
          category: filters.category as ListDocumentsCategoryEnum | undefined,
          classificationStatus: filters.classificationStatus as ListDocumentsClassificationStatusEnum | undefined,
          restaurantId: filters.restaurantId,
          periodFrom: filters.periodFrom,
          periodTo: filters.periodTo,
          q: filters.q || undefined,
          limit: filters.limit,
          offset: filters.offset,
        })
      ).data,
  });
}

/** Varios documentos por id (paso 2 del wizard); cada uno se refresca solo mientras esté `pending`. */
export function useDocumentsByIds(organizationId: OrgId, ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: documentsKeys.detail(organizationId ?? "", id),
      enabled: !!organizationId,
      refetchInterval: (q: { state: { data?: DocumentItem } }) => (isPending(q.state.data) ? POLL_INTERVAL_MS : false),
      queryFn: async () => (await getApis().documents.getDocument({ organizationId: organizationId!, documentId: id })).data,
    })),
  });
}

/** Un documento por id (detalle con `usages`). */
export function useDocument(organizationId: OrgId, id: string | null | undefined) {
  return useQuery({
    queryKey: documentsKeys.detail(organizationId ?? "", id ?? ""),
    enabled: !!organizationId && !!id,
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
    queryFn: async () => (await getApis().documents.getDocument({ organizationId: organizationId!, documentId: id! })).data,
  });
}

/** Uso y límites de la organización (documentos, bytes, subidas en 24 h). Un fallo no bloquea nada: la API sigue validando. */
export function useDocumentQuota(organizationId: OrgId) {
  return useQuery({
    queryKey: [...documentsKeys.all, organizationId ?? "", "quota"] as const,
    enabled: !!organizationId,
    retry: false,
    staleTime: 15_000,
    queryFn: async () => (await getApis().documents.getDocumentQuota({ organizationId: organizationId! })).data,
  });
}

/** Invalida todo lo de documentos de la organización (también tras subidas hechas con `uploadDocumentFile`). */
export function useInvalidateDocuments(organizationId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: documentsKeys.org(organizationId) });
}

export function useUpdateDocument(organizationId: string) {
  const invalidate = useInvalidateDocuments(organizationId);
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: DocumentPatch }) =>
      (await getApis().documents.updateDocument({ organizationId, documentId: id, updateDocumentDto: patch as UpdateDocumentDto })).data,
    onSettled: invalidate,
  });
}

export function useConfirmDocument(organizationId: string) {
  const invalidate = useInvalidateDocuments(organizationId);
  return useMutation({
    mutationFn: async ({ id, patch = {} }: { id: string; patch?: DocumentPatch }) =>
      (await getApis().documents.confirmDocument({ organizationId, documentId: id, confirmDocumentDto: patch as unknown as ConfirmDocumentDto })).data,
    onSettled: invalidate,
  });
}

export function useReclassifyDocument(organizationId: string) {
  const invalidate = useInvalidateDocuments(organizationId);
  return useMutation({
    mutationFn: async (id: string) => (await getApis().documents.reclassifyDocument({ organizationId, documentId: id })).data,
    onSettled: invalidate,
  });
}

export function useDeleteDocument(organizationId: string) {
  const invalidate = useInvalidateDocuments(organizationId);
  return useMutation({
    mutationFn: async (id: string) => {
      await getApis().documents.deleteDocument({ organizationId, documentId: id });
    },
    onSettled: invalidate,
  });
}

/** URL presignada de descarga (caduca en segundos: se pide al hacer clic, nunca se guarda). */
export function useDocumentDownloadUrl(organizationId: string) {
  return useMutation({
    mutationFn: async (id: string) => (await getApis().documents.getDocumentUrl({ organizationId, documentId: id })).data,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Subida

/** MIME efectivo: el del navegador si es soportado; si viene vacío o genérico (csv suele llegar como excel/vacío) se deduce de la extensión. */
export function resolveContentType(file: File): string {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  const byExt = DOCUMENT_MIME_BY_EXT[ext];
  const known = [...DOCUMENT_DOC_MIME, ...DOCUMENT_IMAGE_MIME] as readonly string[];
  if (file.type === MS_EXCEL_MIME) {
    // MIME ambiguo: csv por extensión (la API lo verifica por contenido) y xls por extensión (la API verifica la firma OLE2)
    return ext === "csv" || ext === "xls" ? byExt! : "application/octet-stream";
  }
  if (known.includes(file.type)) return file.type;
  if (byExt && (!file.type || file.type === "application/octet-stream")) return byExt;
  return file.type;
}

/** Validación previa en el navegador (la API vuelve a validar por magic bytes). Devuelve el mensaje o null. */
export function validateDocumentFile(file: File): string | null {
  const type = resolveContentType(file);
  const isImage = (DOCUMENT_IMAGE_MIME as readonly string[]).includes(type);
  const isDoc = (DOCUMENT_DOC_MIME as readonly string[]).includes(type);
  if (!isImage && !isDoc) return "Formato no permitido. Usa PDF, DOCX, XLSX, XLS, CSV, TXT, JPG, PNG o WebP.";
  if (file.size === 0) return "El archivo está vacío.";
  const max = isImage ? DOCUMENT_IMAGE_MAX_BYTES : DOCUMENTS_MAX_BYTES;
  if (file.size > max) return `El archivo supera ${Math.round(max / 1024 / 1024)} MB.`;
  return null;
}

export interface UploadDocumentInput {
  file: File;
  kind: DocumentKind;
  restaurantId?: string;
}

/** Cuota superada (413/429 con `code: quota_exceeded`, contrato 12.4): `quota` ∈ max_documents | max_bytes | max_uploads_per_day. */
export interface QuotaExceeded {
  quota: string;
  limit: number | null;
  used: number | null;
}

export function quotaExceeded(err: unknown): QuotaExceeded | null {
  if (!(err instanceof ApiError) || (err.status !== 413 && err.status !== 429) || err.code !== "quota_exceeded") return null;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return { quota: typeof err.body?.quota === "string" ? err.body.quota : "", limit: num(err.body?.limit), used: num(err.body?.used) };
}

const fmtBytes = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function quotaMessage(q: QuotaExceeded): string {
  const lim = q.limit;
  if (q.quota === "max_uploads_per_day") return `Llegaste al límite de subidas de las últimas 24 horas${lim != null ? ` (${lim})` : ""}. Inténtalo más tarde.`;
  if (q.quota === "max_documents") return `La organización llegó al máximo de documentos${lim != null ? ` (${lim})` : ""}. Borra documentos que ya no uses para subir más.`;
  if (q.quota === "max_bytes") return `La organización llegó al máximo de almacenamiento${lim != null ? ` (${fmtBytes(lim)})` : ""}. Borra documentos que ya no uses para subir más.`;
  return "Se superó una cuota de documentos de la organización.";
}

/** Extrae el id del 409 de duplicado: «Este documento ya fue subido (id: <uuid>)» (el id no es un campo estructurado, contrato 2.1). */
export function duplicateDocumentId(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  return /\(id:\s*([0-9a-f-]{36})\)/i.exec(err.message)?.[1] ?? null;
}

/**
 * Subida directa a S3 en 4 pasos: `createMediaUpload` -> POST a S3 con progreso -> `completeMediaUpload` -> `getDocument`.
 * El POST a S3 usa axios SIN credenciales. Es una funcion (no un hook) para poder lanzar varios archivos en paralelo.
 */
export async function uploadDocumentFile(organizationId: string, input: UploadDocumentInput, onProgress: (pct: number) => void): Promise<DocumentItem> {
  const { media, documents } = getApis();
  const { file, kind, restaurantId } = input;
  const { asset_id, url, fields } = (
    await media.createMediaUpload({
      organizationId,
      createMediaUploadDto: { kind: kind as unknown as CreateMediaUploadDto["kind"], content_type: resolveContentType(file), size_bytes: file.size, filename: file.name, restaurant_id: restaurantId },
    })
  ).data;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("file", file); // S3 exige `file` como ultimo campo
  try {
    await axios.post(url, form, { withCredentials: false, onUploadProgress: (e) => onProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0) });
  } catch {
    throw new ApiError(0, "No se pudo subir el archivo a S3. Revisa la conexión e inténtalo de nuevo.");
  }
  onProgress(100);
  const completed = (await media.completeMediaUpload({ organizationId, mediaId: asset_id })).data;
  return (await documents.getDocument({ organizationId, documentId: completed.id })).data;
}

export function documentErrorMessage(err: unknown): string {
  const status = err instanceof ApiError ? err.status : -1;
  const detail = err instanceof ApiError && err.message ? err.message : null;
  const quota = quotaExceeded(err);
  if (quota) return quotaMessage(quota);
  if (status === 403) return "Tu rol no tiene acceso a este documento o categoría. Las categorías sensibles (nómina, estado de cuenta) solo las ven propietarios y administradores.";
  if (status === 404) return "El documento no existe o tu rol ya no tiene acceso (los documentos de categoría sensible solo los ven propietarios y administradores).";
  if (status === 429) return "Demasiadas subidas seguidas. Inténtalo más tarde.";
  if (status === 413) return "El archivo es demasiado grande.";
  if (status === 415) return detail ?? "Formato no permitido.";
  if (status === 503) return "El almacenamiento de documentos no está configurado.";
  if (status === 409) return detail ?? "El documento cambió de estado. Actualiza e inténtalo de nuevo.";
  if (status === 0 || status === 422 || status === 400) return detail ?? "No se pudo completar la operación.";
  return "No se pudo completar la operación con el documento. Inténtalo de nuevo.";
}

export const isForbidden = (err: unknown) => err instanceof ApiError && err.status === 403;
