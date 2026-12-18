"use client";

import { AlertTriangle } from "lucide-react";
import { useDocumentQuota } from "@/lib/documents/queries";
import type { DocumentQuota as DocumentQuotaDto } from "@/lib/documents/types";

/** Umbral a partir del cual se avisa que la cuota está por agotarse. */
export const QUOTA_WARN_RATIO = 0.8;

const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export type QuotaKey = keyof DocumentQuotaDto;

export interface QuotaState {
  key: QuotaKey;
  label: string;
  used: number;
  limit: number;
  ratio: number;
  exceeded: boolean;
  warn: boolean;
  text: string;
}

const LABELS: Record<QuotaKey, string> = { documents: "Documentos", bytes: "Almacenamiento", uploads_today: "Subidas en 24 h" };

/** Normaliza la respuesta de `getDocumentQuota` a filas con estado (aviso >= 80 %, superada >= 100 %). */
export function quotaStates(q: DocumentQuotaDto | undefined): QuotaState[] {
  if (!q) return [];
  return (Object.keys(LABELS) as QuotaKey[]).map((key) => {
    const { used, limit } = q[key];
    const ratio = limit > 0 ? used / limit : 0;
    return {
      key,
      label: LABELS[key],
      used,
      limit,
      ratio,
      exceeded: limit > 0 && used >= limit,
      warn: ratio >= QUOTA_WARN_RATIO,
      text: key === "bytes" ? `${gb(used)} de ${gb(limit)}` : `${used} de ${limit}`,
    };
  });
}

/** Mensaje para el cargador: bloquea si alguna cuota está agotada, avisa si alguna está cerca. */
export function quotaUploadNotice(q: DocumentQuotaDto | undefined): { blocked: boolean; message: string | null } {
  const states = quotaStates(q);
  const full = states.filter((s) => s.exceeded);
  if (full.length) return { blocked: true, message: `No se pueden subir más documentos: se alcanzó el límite de ${full.map((s) => s.label.toLowerCase()).join(" y ")} (${full.map((s) => s.text).join("; ")}).` };
  const near = states.filter((s) => s.warn);
  if (near.length) return { blocked: false, message: `Cerca del límite de ${near.map((s) => s.label.toLowerCase()).join(" y ")} (${near.map((s) => s.text).join("; ")}).` };
  return { blocked: false, message: null };
}

/** Uso de la organización frente a sus cuotas de documentos (biblioteca). */
export function QuotaPanel({ organizationId }: { organizationId: string }) {
  const quota = useDocumentQuota(organizationId);
  const states = quotaStates(quota.data);
  if (states.length === 0) return null;
  return (
    <section aria-label="Cuotas de documentos" className="grid gap-3 rounded-2xl border border-line p-3 sm:grid-cols-3">
      {states.map((s) => (
        <div key={s.key} className="space-y-1 text-xs" data-quota={s.key} data-state={s.exceeded ? "exceeded" : s.warn ? "warn" : "ok"}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">{s.label}</span>
            <span className={s.exceeded ? "text-destructive" : s.warn ? "text-amber-500" : ""}>{s.text}</span>
          </div>
          <div role="progressbar" aria-label={`Uso de ${s.label.toLowerCase()}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.ratio * 100))} className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full ${s.exceeded ? "bg-destructive" : s.warn ? "bg-amber-500" : "bg-accent"}`} style={{ width: `${Math.min(100, s.ratio * 100)}%` }} />
          </div>
          {(s.exceeded || s.warn) && (
            <p className={`flex items-center gap-1 ${s.exceeded ? "text-destructive" : "text-amber-500"}`}>
              <AlertTriangle className="size-3" aria-hidden /> {s.exceeded ? "Límite alcanzado" : "Cerca del límite"}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
