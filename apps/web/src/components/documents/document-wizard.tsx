"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useRestaurants } from "@/lib/clients/queries";
import { canCreateEntryFromDocument, createEntryBlockedReason } from "@/lib/documents/finance";
import { documentErrorMessage, useConfirmDocument, useDocumentsByIds, useUpdateDocument } from "@/lib/documents/queries";
import { DOCUMENT_KINDS, HIGH_CONFIDENCE, type DocumentItem, type DocumentKind, type DocumentPatch } from "@/lib/documents/types";
import { DocumentReviewCard } from "./document-review-card";
import { CreateEntryFromDocumentDialog } from "./create-entry-dialog";
import { FileUploader } from "./file-uploader";
import { KIND_LABELS } from "./labels";

interface Props {
  organizationId: string;
  restaurantId: string;
  /** Rol del usuario en la organización: decide si se ofrece crear movimientos de finanzas. */
  role?: string;
  onClose: () => void;
}

const STEPS = ["Subir", "Revisar", "Acciones"] as const;

/** Un documento listo para «Confirmar todos»: la IA lo dejó `classified` con confianza alta (nunca se confirma solo). */
export const isHighConfidence = (d: DocumentItem) => d.classification_status === "classified" && (d.classification_confidence ?? 0) >= HIGH_CONFIDENCE;

/** Wizard de 3 pasos: subir -> revisar la clasificación de la IA -> acciones opcionales (restaurante/periodo). */
export function DocumentWizard({ organizationId, restaurantId, role, onClose }: Props) {
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<DocumentKind>("finance_document");
  const [ids, setIds] = useState<string[]>([]);
  const results = useDocumentsByIds(organizationId, ids);
  const docs = results.map((r) => r.data).filter((d): d is DocumentItem => !!d);
  const failedLoads = results.filter((r) => r.isError).length;
  const confirm = useConfirmDocument(organizationId);

  const addId = useCallback((id: string | null) => id && setIds((cur) => (cur.includes(id) ? cur : [...cur, id])), []);
  const onUploaded = useCallback((d: DocumentItem) => addId(d.media_asset_id), [addId]);

  const ready = docs.filter(isHighConfidence);
  const pending = docs.filter((d) => d.classification_status === "pending").length;

  async function confirmAll() {
    const settled = await Promise.allSettled(ready.map((d) => confirm.mutateAsync({ id: d.media_asset_id })));
    const ok = settled.filter((s) => s.status === "fulfilled").length;
    if (ok) toast.success(`${ok} documento${ok === 1 ? "" : "s"} confirmado${ok === 1 ? "" : "s"}`);
    const bad = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    if (bad) toast.error(documentErrorMessage(bad.reason));
  }

  return (
    <div className="space-y-5">
      <ol className="flex gap-2 text-sm" aria-label="Pasos">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined} className={`flex-1 rounded-full border px-3 py-1 text-center ${i === step ? "border-accent text-fg" : "border-line text-muted"}`}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="space-y-4" aria-label="Subir documentos">
          <label className="block space-y-1 text-sm">
            <span className="block text-muted">Tipo de documento</span>
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
              {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
            </NativeSelect>
          </label>
          <FileUploader organizationId={organizationId} kind={kind} restaurantId={restaurantId} onUploaded={onUploaded} onDuplicate={(id) => addId(id)} />
          <div className="flex justify-between">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="button" disabled={ids.length === 0} onClick={() => setStep(1)}>Continuar ({ids.length})</Button>
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-4" aria-label="Revisar clasificación">
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-sm text-muted">
              {pending > 0 ? `Clasificando ${pending} documento${pending === 1 ? "" : "s"}… esta pantalla se actualiza sola.` : "Revisa lo que sugirió la IA; nada se confirma sin tu aprobación."}
            </p>
            <Button type="button" variant="secondary" size="sm" disabled={ready.length === 0 || confirm.isPending} onClick={() => void confirmAll()}>
              Confirmar todos ({ready.length})
            </Button>
          </div>
          {failedLoads > 0 && <p role="alert" className="text-sm text-destructive">{failedLoads} documento(s) no se pudieron cargar. Si la IA los clasificó como sensibles (nómina, estado de cuenta), solo propietarios y administradores pueden verlos: tu rol ya no tiene acceso a ellos.</p>}
          <div className="space-y-3">
            {results.map((r, i) =>
              r.data ? (
                // key incluye el estado: el borrador de la tarjeta se reinicia con la clasificación nueva
                <DocumentReviewCard key={`${r.data.media_asset_id}:${r.data.classification_status}:${r.data.updated_at}`} organizationId={organizationId} doc={r.data} role={role} />
              ) : (
                !r.isError && <div key={ids[i]} aria-busy className="h-24 animate-pulse rounded-2xl bg-surface" />
              ),
            )}
          </div>
          <div className="flex justify-between">
            <Button type="button" variant="ghost" onClick={() => setStep(0)}>Atrás</Button>
            <Button type="button" onClick={() => setStep(2)}>Continuar</Button>
          </div>
        </section>
      )}

      {step === 2 && <ActionsStep organizationId={organizationId} restaurantId={restaurantId} docs={docs} role={role} onBack={() => setStep(1)} onFinish={onClose} />}
    </div>
  );
}

function ActionsStep({ organizationId, restaurantId, docs, role, onBack, onFinish }: { organizationId: string; restaurantId: string; docs: DocumentItem[]; role?: string; onBack: () => void; onFinish: () => void }) {
  const restaurants = useRestaurants();
  const options = (restaurants.data ?? []).filter((r) => r.organization_id === organizationId);
  const [target, setTarget] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const update = useUpdateDocument(organizationId);
  const [entryFor, setEntryFor] = useState<string | null>(null);
  const entryDoc = docs.find((d) => d.media_asset_id === entryFor);

  async function apply() {
    const patch: DocumentPatch = {};
    if (target) patch.restaurant_id = target === "none" ? null : target;
    if (from) patch.period_from = from;
    if (to) patch.period_to = to;
    const settled = await Promise.allSettled(docs.map((d) => update.mutateAsync({ id: d.media_asset_id, patch })));
    const ok = settled.filter((s) => s.status === "fulfilled").length;
    const bad = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    if (bad) toast.error(documentErrorMessage(bad.reason));
    else toast.success(`Se actualizaron ${ok} documento${ok === 1 ? "" : "s"}`);
  }

  const nothing = !target && !from && !to;
  return (
    <section className="space-y-4" aria-label="Acciones opcionales">
      <p className="text-sm text-muted">Opcional: asigna un restaurante o periodo a los {docs.length} documentos de este lote.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-muted">Restaurante</span>
          <NativeSelect value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Sin cambios</option>
            <option value="none">Ninguno (toda la organización)</option>
            {options.map((r) => <option key={r.id} value={r.id}>{r.name}{r.id === restaurantId ? " (actual)" : ""}</option>)}
          </NativeSelect>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-muted">Periodo desde</span>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-muted">Periodo hasta</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </label>
        <Button type="button" variant="secondary" disabled={nothing || update.isPending || docs.length === 0} onClick={() => void apply()}>Aplicar a todos</Button>
      </div>
      <div className="space-y-2" aria-label="Movimientos de finanzas">
        <p className="text-sm font-medium">Crear movimiento de finanzas</p>
        {docs.length === 0 && <p className="text-xs text-muted">No hay documentos en este lote.</p>}
        <ul className="space-y-1">
          {docs.map((d) => {
            const name = d.title ?? d.media.original_filename ?? "Sin nombre";
            const reason = createEntryBlockedReason(d, role);
            return (
              <li key={d.media_asset_id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
                {reason ? (
                  <span className="text-xs text-muted">{reason}</span>
                ) : (
                  <Button type="button" variant="secondary" size="sm" aria-label={`Crear movimiento de finanzas para ${name}`} onClick={() => setEntryFor(d.media_asset_id)}>
                    Crear movimiento de finanzas
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {entryDoc && canCreateEntryFromDocument(entryDoc, role) && (
        <CreateEntryFromDocumentDialog organizationId={organizationId} restaurantId={restaurantId} doc={entryDoc} onClose={() => setEntryFor(null)} />
      )}
      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={onBack}>Atrás</Button>
        <Button type="button" onClick={onFinish}>Finalizar</Button>
      </div>
    </section>
  );
}
