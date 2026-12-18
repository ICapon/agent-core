"use client";

import { useEffect, useState } from "react";
import { Download, FileText, Lock, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useActiveOrganization } from "@/lib/organizations/active-organization";
import { documentErrorMessage, isForbidden, useDeleteDocument, useDocumentDownloadUrl, useDocuments } from "@/lib/documents/queries";
import {
  CLASSIFICATION_STATUSES,
  DOCUMENT_CATEGORIES,
  type ClassificationStatus,
  type DocumentCategory,
  type DocumentFilters,
  type DocumentItem,
} from "@/lib/documents/types";
import { DocumentReviewCard } from "./document-review-card";
import { DocumentWizard } from "./document-wizard";
import { CATEGORY_LABELS, STATUS_LABELS } from "./labels";
import { QuotaPanel } from "./quota-panel";

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Biblioteca de documentos de la organización: filtros, búsqueda, descarga (URL presignada), edición, borrado y subida con wizard. */
export function DocumentsLibraryView() {
  const { organization, organizationId: orgId, isLoading } = useActiveOrganization();
  const role = organization?.role;
  const canUpload = role !== "viewer";

  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [status, setStatus] = useState<ClassificationStatus | "">("");
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [wizard, setWizard] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const filters: DocumentFilters = {
    category: category || undefined,
    classificationStatus: status || undefined,
    periodFrom: periodFrom || undefined,
    periodTo: periodTo || undefined,
    q: q || undefined,
    limit: 100,
  };
  const list = useDocuments(orgId, filters);
  const del = useDeleteDocument(orgId ?? "");
  const download = useDocumentDownloadUrl(orgId ?? "");

  if (isLoading) return <div aria-busy className="h-32 animate-pulse rounded-2xl bg-surface" />;
  if (!orgId) return <p role="alert" className="text-sm text-destructive">No se encontró la organización.</p>;

  const editingDoc = list.data?.items.find((d) => d.media_asset_id === editing);

  function remove(d: DocumentItem) {
    if (!window.confirm(`¿Borrar ${d.title ?? d.media.original_filename ?? "el documento"}?`)) return;
    del.mutate(d.media_asset_id, { onSuccess: () => toast.success("Documento borrado"), onError: (e) => toast.error(documentErrorMessage(e)) });
  }

  function open(d: DocumentItem) {
    download.mutate(d.media_asset_id, {
      onSuccess: (r) => window.open(r.url, "_blank", "noopener,noreferrer"),
      onError: (e) => toast.error(documentErrorMessage(e)),
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-start gap-3">
        <div className="flex-1 space-y-1">
          <h1 className="text-xl font-semibold">Documentos</h1>
          <p className="text-sm text-muted">Reportes, contratos y más. La IA los clasifica y los hace consultables desde el chat.</p>
        </div>
        {canUpload && !wizard && (
          <Button type="button" onClick={() => setWizard(true)}>
            <Upload className="size-4" aria-hidden /> Subir documentos
          </Button>
        )}
      </header>

      <QuotaPanel organizationId={orgId} />

      {wizard ? (
        <section aria-label="Subir documentos" className="rounded-2xl border border-line p-4">
          <DocumentWizard organizationId={orgId} onClose={() => setWizard(false)} />
        </section>
      ) : (
        <>
          <section aria-label="Filtros" className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              <span className="block text-muted">Buscar</span>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Título, proveedor o archivo" className="w-56" maxLength={100} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block text-muted">Categoría</span>
              <NativeSelect value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory | "")}>
                <option value="">Todas</option>
                {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-sm">
              <span className="block text-muted">Estado</span>
              <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as ClassificationStatus | "")}>
                <option value="">Todos</option>
                {CLASSIFICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-sm">
              <span className="block text-muted">Periodo desde</span>
              <Input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className="w-40" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block text-muted">Periodo hasta</span>
              <Input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} className="w-40" />
            </label>
          </section>

          {list.isLoading && <div aria-busy className="h-32 animate-pulse rounded-2xl bg-surface" />}
          {list.isError && isForbidden(list.error) && (
            <div role="alert" className="flex items-center gap-2 rounded-2xl border border-line p-4 text-sm">
              <Lock className="size-4 text-muted" aria-hidden /> Tu rol no tiene acceso a los documentos de esta organización. Pide a un propietario o administrador que te dé permisos.
            </div>
          )}
          {list.isError && !isForbidden(list.error) && <p role="alert" className="text-sm text-destructive">{documentErrorMessage(list.error)}</p>}
          {list.data && list.data.items.length === 0 && <p className="text-sm text-muted">{q || category || status || periodFrom || periodTo ? "Ningún documento coincide con los filtros." : "Todavía no hay documentos."}</p>}
          {list.data && list.data.items.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl border border-line" aria-label="Documentos">
              {list.data.items.map((d) => {
                const name = d.title ?? d.media.original_filename ?? "Sin nombre";
                return (
                  <li key={d.media_asset_id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                    <FileText className="size-5 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" title={name}>{name}</p>
                      <p className="truncate text-xs text-muted">
                        {d.category ? (CATEGORY_LABELS[d.category as DocumentCategory] ?? d.category) : "Sin categoría"} · {kb(d.media.size_bytes)}
                        {d.vendor ? ` · ${d.vendor}` : ""}
                        {d.period_from ? ` · ${d.period_from}${d.period_to && d.period_to !== d.period_from ? ` → ${d.period_to}` : ""}` : ""}
                        {d.amount ? ` · ${d.amount} ${d.currency ?? ""}` : ""}
                      </p>
                    </div>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{STATUS_LABELS[d.classification_status as ClassificationStatus]}</span>
                    {d.usage_count > 0 && <span className="text-xs text-muted">En uso ({d.usage_count})</span>}
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Descargar ${name}`} disabled={download.isPending} onClick={() => open(d)}>
                      <Download className="size-4" aria-hidden />
                    </Button>
                    {canUpload && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${name}`} onClick={() => setEditing(d.media_asset_id)}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                    )}
                    {canUpload && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Borrar ${name}`} disabled={d.usage_count > 0} title={d.usage_count > 0 ? "En uso: no se puede borrar" : undefined} onClick={() => remove(d)}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <Dialog open={!!editingDoc} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Editar documento</DialogTitle>
            <DialogDescription>Corrige la clasificación o confírmala.</DialogDescription>
          </DialogHeader>
          {editingDoc && <DocumentReviewCard key={`${editingDoc.media_asset_id}:${editingDoc.updated_at}`} organizationId={orgId} doc={editingDoc} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
