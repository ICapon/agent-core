"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { documentErrorMessage, useConfirmDocument, useReclassifyDocument } from "@/lib/documents/queries";
import { DOCUMENT_CATEGORIES, SENSITIVE_CATEGORIES, type DocumentCategory, type DocumentItem, type DocumentPatch } from "@/lib/documents/types";
import { CATEGORY_LABELS, ERROR_LABELS, STATUS_LABELS } from "./labels";

interface Props {
  organizationId: string;
  doc: DocumentItem;
  /** Rol del usuario: approver/proposer no pueden ver ni asignar categorías sensibles (contrato 2.3). */
  role?: string;
  /** En la biblioteca se permite guardar cambios sin cambiar el estado; en el wizard solo confirmar. */
  onDone?: () => void;
}

interface Draft {
  title: string;
  category: string;
  doc_type: string;
  vendor: string;
  amount: string;
  currency: string;
  period_from: string;
  period_to: string;
}

const draftOf = (d: DocumentItem): Draft => ({
  title: d.title ?? "",
  category: d.category ?? "",
  doc_type: d.doc_type ?? "",
  vendor: d.vendor ?? "",
  amount: d.amount ?? "",
  currency: d.currency ?? "",
  period_from: d.period_from ?? "",
  period_to: d.period_to ?? "",
});

/** Solo los campos que cambiaron respecto al documento (vacío = borrar). `null` borra el valor en la API. */
export function buildPatch(doc: DocumentItem, draft: Draft): DocumentPatch {
  const base = draftOf(doc);
  const patch: Record<string, string | null> = {};
  for (const k of Object.keys(draft) as (keyof Draft)[]) {
    if (draft[k] !== base[k]) patch[k] = draft[k].trim() === "" ? null : k === "currency" ? draft[k].trim().toUpperCase() : draft[k].trim();
  }
  return patch as DocumentPatch;
}

const pct = (c: number | null) => (c == null ? null : `${Math.round(c * 100)}%`);

/** Tarjeta de revisión de un documento: estado, clasificación sugerida, campos editables y acciones (confirmar / reclasificar). */
export function DocumentReviewCard({ organizationId, doc, role, onDone }: Props) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(doc));
  const confirm = useConfirmDocument(organizationId);
  const reclassify = useReclassifyDocument(organizationId);
  const status = doc.classification_status;
  const busy = confirm.isPending || reclassify.isPending;
  const patch = buildPatch(doc, draft);
  const reasons = Array.isArray(doc.extracted_meta?.reasons) ? doc.extracted_meta.reasons : [];
  const warnings = Array.isArray(doc.extracted_meta?.quality_warnings) ? doc.extracted_meta.quality_warnings : [];
  const sensitive = !!draft.category && (SENSITIVE_CATEGORIES as readonly string[]).includes(draft.category);
  const limitedRole = role === "approver" || role === "proposer";
  const failedNeedsCategory = status === "failed" && !draft.category;
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  function onConfirm() {
    confirm.mutate(
      { id: doc.media_asset_id, patch },
      {
        onSuccess: () => {
          toast.success("Documento confirmado");
          onDone?.();
        },
        onError: (e) => toast.error(sensitive && (e as { status?: number }).status === 403 ? "Tu rol no puede asignar una categoría sensible (nómina, estado de cuenta): solo propietarios y administradores." : documentErrorMessage(e)),
      },
    );
  }

  function onReclassify() {
    reclassify.mutate(doc.media_asset_id, {
      onSuccess: () => toast.success("Reclasificando…"),
      onError: (e) => toast.error(documentErrorMessage(e)),
    });
  }

  const filename = doc.media.original_filename ?? "Sin nombre";

  return (
    <article className="space-y-3 rounded-2xl border border-line p-4" aria-label={`Revisión de ${filename}`} data-status={status}>
      <header className="flex flex-wrap items-center gap-2">
        <FileText className="size-4 text-muted" aria-hidden />
        <h3 className="flex-1 truncate text-sm font-medium" title={filename}>{filename}</h3>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${status === "failed" ? "bg-destructive/20 text-destructive" : status === "needs_review" ? "bg-amber-500/20 text-amber-500" : status === "confirmed" ? "bg-green-500/20 text-green-500" : "bg-white/10"}`}>
          {status === "pending" && <Loader2 className="size-3 animate-spin" aria-hidden />}
          {status === "confirmed" && <CheckCircle2 className="size-3" aria-hidden />}
          {STATUS_LABELS[status]}
        </span>
        {pct(doc.classification_confidence) && status !== "pending" && (
          <span className="text-xs text-muted" title="Confianza de la clasificación sugerida por la IA">Confianza {pct(doc.classification_confidence)}</span>
        )}
      </header>

      {status === "pending" && <p className="text-sm text-muted">La IA está leyendo y clasificando este documento. Puede tardar unos segundos.</p>}

      {status === "failed" && (
        <div role="alert" className="space-y-2 rounded-xl bg-destructive/10 p-3 text-sm">
          <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="size-4" aria-hidden /> {(doc.error_code && ERROR_LABELS[doc.error_code]) ?? "No se pudo clasificar el documento."}</p>
          <p className="text-xs text-muted">Puedes reintentar o elegir la categoría tú mismo y confirmar.</p>
        </div>
      )}

      {status !== "pending" && (
        <>
          {(reasons.length > 0 || warnings.length > 0) && (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
              {reasons.map((r) => <li key={String(r)}>{String(r)}</li>)}
              {warnings.map((w) => <li key={String(w)} className="text-amber-500">Aviso: {String(w)}</li>)}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Título</span>
              <Input value={draft.title} onChange={set("title")} maxLength={200} placeholder={filename} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Categoría</span>
              <NativeSelect wrapperClassName="w-full" value={draft.category} onChange={set("category")}>
                <option value="">Sin categoría</option>
                {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c as DocumentCategory]}</option>)}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Tipo</span>
              <Input value={draft.doc_type} onChange={set("doc_type")} maxLength={80} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Proveedor</span>
              <Input value={draft.vendor} onChange={set("vendor")} maxLength={200} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Periodo desde</span>
              <Input type="date" value={draft.period_from} onChange={set("period_from")} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Periodo hasta</span>
              <Input type="date" value={draft.period_to} onChange={set("period_to")} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Monto</span>
              <Input inputMode="decimal" value={draft.amount} onChange={set("amount")} placeholder="0.00" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted">Moneda</span>
              <Input value={draft.currency} onChange={set("currency")} maxLength={3} placeholder="MXN" />
            </label>
          </div>
          {sensitive && !limitedRole && <p className="text-xs text-amber-500">Categoría sensible: solo propietarios y administradores podrán ver este documento. Aprobadores y proponentes dejarán de verlo.</p>}
          {sensitive && limitedRole && <p role="alert" className="text-xs text-destructive">Tu rol no puede asignar una categoría sensible (nómina, estado de cuenta): solo propietarios y administradores. Pídeles que lo clasifiquen; si la IA lo clasifica así, dejarás de ver este documento.</p>}
        </>
      )}

      <footer className="flex flex-wrap justify-end gap-2">
        {(status === "failed" || status === "needs_review" || status === "classified" || status === "confirmed") && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onReclassify}>
            <RefreshCw className="size-4" aria-hidden /> {status === "failed" ? "Reintentar" : "Reclasificar"}
          </Button>
        )}
        {status !== "pending" && status !== "confirmed" && (
          <Button type="button" size="sm" disabled={busy || failedNeedsCategory || (sensitive && limitedRole)} onClick={onConfirm} title={failedNeedsCategory ? "Elige una categoría para confirmar" : undefined}>
            Confirmar
          </Button>
        )}
        {status === "confirmed" && Object.keys(patch).length > 0 && (
          <Button type="button" size="sm" disabled={busy} onClick={onConfirm}>Guardar cambios</Button>
        )}
      </footer>
    </article>
  );
}
