"use client";

import { useCallback, useRef, useState, type DragEvent } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, FileUp, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { documentErrorMessage, duplicateDocumentId, uploadDocumentFile, useDocumentQuota, useInvalidateDocuments, validateDocumentFile } from "@/lib/documents/queries";
import { quotaUploadNotice } from "./quota-panel";
import { DOCUMENTS_ACCEPT, type DocumentItem, type DocumentKind } from "@/lib/documents/types";

export type UploadStatus = "uploading" | "done" | "duplicate" | "error";

export interface UploadEntry {
  localId: string;
  file: File;
  status: UploadStatus;
  progress: number;
  error?: string;
  /** Id del documento existente cuando la API responde 409 (duplicado). */
  duplicateOf?: string;
}

interface Props {
  organizationId: string;
  kind: DocumentKind;
  restaurantId?: string;
  /** Se llama por cada archivo subido (documento recién creado, normalmente `pending`). */
  onUploaded: (doc: DocumentItem) => void;
  /** Se llama cuando un archivo ya existía (409); `documentId` puede ser null si no se pudo extraer del mensaje. */
  onDuplicate?: (documentId: string | null, file: File) => void;
  /** Subidas simultáneas (el resto espera). */
  concurrency?: number;
  maxFiles?: number;
}

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
let seq = 0;

/** Zona de arrastrar y soltar con subida directa a S3 (presignada) de varios documentos, con progreso por archivo. */
export function FileUploader({ organizationId, kind, restaurantId, onUploaded, onDuplicate, concurrency = 3, maxFiles = 20 }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<UploadEntry[]>([]);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const invalidate = useInvalidateDocuments(organizationId);
  const quota = useDocumentQuota(organizationId);
  const quotaNotice = quotaUploadNotice(quota.data);
  const blocked = quotaNotice.blocked;
  /** Cuántas subidas caben todavía (documentos y subidas de 24 h); sin datos de cuota no se limita (la API valida). */
  const room = quota.data ? Math.max(0, Math.min(quota.data.documents.limit - quota.data.documents.used, quota.data.uploads_today.limit - quota.data.uploads_today.used)) : Infinity;

  const patch = useCallback((localId: string, p: Partial<UploadEntry>) => setEntries((es) => es.map((e) => (e.localId === localId ? { ...e, ...p } : e))), []);

  const run = useCallback(
    async (localId: string, file: File) => {
      patch(localId, { status: "uploading", progress: 0, error: undefined });
      try {
        const doc = await uploadDocumentFile(organizationId, { file, kind, restaurantId }, (pct) => patch(localId, { progress: pct }));
        patch(localId, { status: "done", progress: 100 });
        onUploaded(doc);
      } catch (e) {
        const dup = duplicateDocumentId(e);
        if (dup || (e as { status?: number }).status === 409) {
          patch(localId, { status: "duplicate", duplicateOf: dup ?? undefined, error: documentErrorMessage(e) });
          onDuplicate?.(dup, file);
        } else {
          patch(localId, { status: "error", error: documentErrorMessage(e) });
        }
      } finally {
        invalidate();
      }
    },
    [organizationId, kind, restaurantId, onUploaded, onDuplicate, patch, invalidate],
  );

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (files.length === 0) return;
    setNotice(null);
    if (blocked) return;
    const slots = Math.min(maxFiles - entries.length, room);
    const accepted = files.slice(0, Math.max(0, slots));
    if (files.length > accepted.length) {
      setNotice(room < maxFiles - entries.length ? `Solo caben ${accepted.length} archivo${accepted.length === 1 ? "" : "s"} más dentro de la cuota de documentos; se ignoraron ${files.length - accepted.length}.` : `Máximo ${maxFiles} archivos por lote; se ignoraron ${files.length - accepted.length}.`);
    }
    const queued: { localId: string; file: File }[] = [];
    const initial: UploadEntry[] = accepted.map((file) => {
      const localId = `u${++seq}`;
      const invalid = validateDocumentFile(file);
      if (!invalid) queued.push({ localId, file });
      return { localId, file, status: invalid ? "error" : "uploading", progress: 0, error: invalid ?? undefined };
    });
    setEntries((es) => [...es, ...initial]);
    // Pool simple: `concurrency` workers consumen la cola.
    const pending = [...queued];
    const worker = async () => {
      for (let next = pending.shift(); next; next = pending.shift()) await run(next.localId, next.file);
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (blocked) return;
    void addFiles(e.dataTransfer.files);
  }

  return (
    <div className="space-y-3">
      {quotaNotice.message && (
        <p role={blocked ? "alert" : "status"} data-testid="quota-notice" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${blocked ? "border-destructive/40 text-destructive" : "border-amber-500/40 text-amber-500"}`}>
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {quotaNotice.message}
        </p>
      )}
      <div
        data-testid="dropzone"
        aria-disabled={blocked || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn("flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line p-8 text-center transition-colors", dragging && !blocked && "border-accent bg-accent/10", blocked && "opacity-60")}
      >
        <FileUp className="size-8 text-muted" aria-hidden />
        <p className="text-sm">Arrastra tus documentos aquí o</p>
        <input
          ref={input}
          type="file"
          multiple
          accept={DOCUMENTS_ACCEPT.join(",") + ",.csv,.txt,.docx,.xlsx,.xls,.pdf"}
          className="sr-only"
          aria-label="Seleccionar documentos"
          disabled={blocked}
          data-testid="document-input"
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Button type="button" variant="secondary" size="sm" disabled={blocked} onClick={() => input.current?.click()}>
          Elegir archivos
        </Button>
        <p className="text-xs text-muted">PDF, DOCX, XLSX, XLS, CSV, TXT (hasta 25 MB) o imágenes JPG, PNG, WebP (hasta 10 MB).</p>
      </div>
      {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
      {entries.length > 0 && (
        <ul className="space-y-2" aria-label="Archivos en subida">
          {entries.map((e) => (
            <li key={e.localId} className="rounded-xl border border-line p-3 text-sm" data-status={e.status}>
              <div className="flex items-center gap-2">
                {e.status === "uploading" && <Loader2 className="size-4 animate-spin text-muted" aria-hidden />}
                {e.status === "done" && <CheckCircle2 className="size-4 text-green-500" aria-hidden />}
                {e.status === "duplicate" && <Copy className="size-4 text-amber-500" aria-hidden />}
                {e.status === "error" && <AlertCircle className="size-4 text-destructive" aria-hidden />}
                <span className="flex-1 truncate" title={e.file.name}>{e.file.name}</span>
                <span className="text-xs text-muted">{kb(e.file.size)}</span>
                {e.status === "error" && !validateDocumentFile(e.file) && (
                  <Button type="button" variant="ghost" size="sm" aria-label={`Reintentar ${e.file.name}`} onClick={() => void run(e.localId, e.file)}>
                    <RotateCcw className="size-4" aria-hidden /> Reintentar
                  </Button>
                )}
              </div>
              {e.status === "uploading" && (
                <div role="progressbar" aria-label={`Progreso de ${e.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={e.progress} className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-accent transition-all" style={{ width: `${e.progress}%` }} />
                </div>
              )}
              {e.status === "duplicate" && <p className="mt-1 text-xs text-amber-500">Este documento ya estaba subido; se usará el existente.</p>}
              {e.status === "error" && e.error && <p role="alert" className="mt-1 text-xs text-destructive">{e.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
