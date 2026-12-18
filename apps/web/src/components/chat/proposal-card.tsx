"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";
import { MetaPostPreview } from "./post-preview";
import { proposalErrorMessage, useApproveProposal, useProposal, useRejectProposal } from "@/lib/proposals/queries";
import { KIND_LABEL, STATUS_LABEL, type ProposalKind, type ProposalOut, type ProposalStatus } from "@/lib/proposals/types";

const fmtValue = (v: unknown) => (v !== null && typeof v === "object" ? JSON.stringify(v) : String(v ?? "—"));

type Change = { name?: string; before?: unknown; after?: unknown; price?: unknown; currency?: string; branch?: string };

const isChange = (v: unknown): v is Change => v !== null && typeof v === "object" && !Array.isArray(v);
const toChanges = (d: Record<string, unknown>): Change[] => (Array.isArray(d.changes) ? d.changes.filter(isChange) : []);
const num = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/** Precio como moneda (MXN por defecto); si no es numerico, el valor tal cual. */
function money(v: unknown, currency = "MXN") {
  const n = num(v);
  if (n === null) return "—";
  try {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

/** Tabla producto / antes / despues para cambios masivos de precio (`changes[]`). */
function ChangesTable({ before, after }: { before: Record<string, unknown>; after: Record<string, unknown> }) {
  const afterRows = toChanges(after);
  const beforeRows = toChanges(before);
  const rows = (afterRows.length ? afterRows : beforeRows).map((c, i) => {
    const prev = num(c.before ?? c.price ?? beforeRows[i]?.price);
    const next = num(c.after ?? afterRows[i]?.after);
    const pct = prev && next !== null ? ((next - prev) / prev) * 100 : null;
    return { c, prev, next, pct };
  });
  return (
    <div data-testid="proposal-changes" className="mt-3 overflow-x-auto rounded-xl bg-bg">
      <table className="w-full text-left text-xs">
        <thead className="text-muted">
          <tr className="border-b border-line">
            <th className="px-3 py-2 font-medium">Producto</th>
            <th className="px-3 py-2 text-right font-medium">Antes</th>
            <th className="px-3 py-2 text-right font-medium">Después</th>
            <th className="px-3 py-2 text-right font-medium">Cambio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ c, prev, next, pct }, i) => (
            <tr key={i} className="border-b border-line/50 last:border-0">
              <td className="px-3 py-2 font-medium">
                {c.name ?? "—"}
                {c.branch && <span className="block font-normal text-muted">{c.branch}</span>}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-muted">{money(prev, c.currency)}</td>
              <td className="px-3 py-2 text-right font-medium tabular-nums">{money(next, c.currency)}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${pct === null ? "text-muted" : pct > 0 ? "text-accent" : "text-destructive"}`}>
                {pct === null ? "—" : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const APPLIED_KINDS: Record<string, true> = { price_change: true, pause: true };

function Fields({ title, data }: { title: string; data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <div className="min-w-0 flex-1 rounded-xl bg-bg p-3">
      <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{title}</h4>
      {entries.length === 0 ? (
        <p className="text-xs text-muted">Sin datos</p>
      ) : (
        <dl className="space-y-0.5 text-xs">
          {entries.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="text-muted">{k}:</dt>
              <dd className="break-words font-medium">{fmtValue(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Estado efectivo: una propuesta pendiente cuya expiracion ya paso se muestra como expirada. */
export function effectiveStatus(p: Pick<ProposalOut, "status" | "expires_at">, now = Date.now()): ProposalStatus {
  return p.status === "pending" && new Date(p.expires_at).getTime() <= now ? "expired" : (p.status as ProposalStatus);
}

/** Vista de una propuesta ya cargada. Aprobar NO publica nada: queda aprobada y pendiente de aplicar. */
export function ProposalView({ proposal, readOnly: readOnlyProp = false }: { proposal: ProposalOut; readOnly?: boolean }) {
  // `readOnly` (la plataforma no soporta el cambio) solo aplica a precio/pausa; horarios y cierres se deciden siempre.
  const readOnly = readOnlyProp && proposal.kind in APPLIED_KINDS;
  const approve = useApproveProposal();
  const reject = useRejectProposal();
  const [decided, setDecided] = useState<ProposalStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = decided ?? effectiveStatus(proposal);
  const busy = approve.isPending || reject.isPending;
  const canDecide = status === "pending" && !decided && !readOnly;
  // Aplicar en la plataforma puede fallar (error) o quedar sin confirmar: se reintenta aprobando de nuevo (idempotente).
  const canRetry = (status === "error" || (status === "approved" && (proposal.kind in APPLIED_KINDS || proposal.kind === "meta_post" || proposal.kind === "meta_comment_reply"))) && !readOnly;
  const kind = KIND_LABEL[proposal.kind as ProposalKind] ?? proposal.kind;

  const decide = (action: "approve" | "reject") => {
    setError(null);
    (action === "approve" ? approve : reject).mutate(
      { id: proposal.id },
      {
        onSuccess: (out) => setDecided(out.status as ProposalStatus), // estado real: aprobar puede dejarla applied o error,
        onError: (err) => setError(proposalErrorMessage(err)),
      },
    );
  };

  return (
    <section data-testid="proposal-card" data-status={status} aria-label={`Propuesta: ${proposal.summary}`} className="rounded-2xl border border-line bg-surface px-4 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">{kind}</span>
        <span data-testid="proposal-status" className="text-xs text-muted">{STATUS_LABEL[status]}</span>
      </div>
      <p className="mt-2 font-medium">{proposal.summary}</p>
      {proposal.kind === "meta_post" ? (
        <MetaPostPreview proposal={proposal} />
      ) : proposal.kind === "meta_comment_reply" ? (
        <MetaReplyPreview proposal={proposal} />
      ) : [...toChanges(proposal.after), ...toChanges(proposal.before)].some((c) => num(c.after ?? c.before ?? c.price) !== null) ? (
        <ChangesTable before={proposal.before} after={proposal.after} />
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Fields title="Antes" data={proposal.before} />
          <Fields title="Después" data={proposal.after} />
        </div>
      )}
      {canDecide && (
        <p className="mt-2 text-xs text-muted">
          Expira el <time dateTime={proposal.expires_at}>{new Date(proposal.expires_at).toLocaleString("es-MX")}</time>
        </p>
      )}
      {canDecide ? (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={() => decide("approve")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm text-accent-fg disabled:cursor-not-allowed disabled:opacity-50">
            <Check className="size-4" aria-hidden /> Aprobar
          </button>
          <button type="button" disabled={busy} onClick={() => decide("reject")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50">
            <X className="size-4" aria-hidden /> Rechazar
          </button>
        </div>
      ) : (
        <>
        <p data-testid="proposal-outcome" role="status" className="mt-3 text-xs text-muted">
          {status === "approved" && "Aprobada. Queda pendiente de aplicar: aún no se publicó ningún cambio."}
          {status === "rejected" && "Rechazada. No se hizo ningún cambio."}
          {status === "applied" && "El cambio ya se aplicó."}
          {status === "error" && "No se pudo aplicar el cambio en la plataforma. No se marcó como aplicado."}
          {status === "pending" && readOnly && "Pendiente. La plataforma conectada no permite aprobar este tipo de cambio."}
          {status === "expired" && "La propuesta expiró sin decisión. No se hizo ningún cambio."}
        </p>
        {canRetry && (
          <button type="button" disabled={busy} onClick={() => decide("approve")} className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50">
            Reintentar aplicación
          </button>
        )}
        </>
      )}
      {error && (
        <p role="alert" data-testid="proposal-error" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

/** Tarjeta de propuesta por id (referencia `proposal_ref` / evento `interrupt`). */
export function ProposalCard({ proposalId }: { proposalId: string }) {
  const q = useProposal(proposalId);
  if (q.isLoading) return <div data-testid="proposal-loading" aria-busy className="h-24 animate-pulse rounded-2xl bg-surface" />;
  if (q.error || !q.data)
    return (
      <p role="alert" className="rounded-2xl border border-line px-4 py-3 text-sm text-destructive">
        No se pudo cargar la propuesta.
      </p>
    );
  return <ProposalView proposal={q.data} />;
}

/** Respuesta a un comentario: el comentario original (de Meta) y el texto exacto que se publicará al aprobar. */
function MetaReplyPreview({ proposal }: { proposal: ProposalOut }) {
  const after = proposal.after as { page_name?: unknown; comment_author?: unknown; comment_text?: unknown; message?: unknown };
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return (
    <div data-testid="reply-preview" className="mt-3 flex flex-col gap-2">
      <blockquote className="rounded-xl border border-line bg-bg px-3 py-2 text-xs">
        <span className="font-medium">{str(after.comment_author) || "Comentario"}</span>
        <p className="mt-0.5 whitespace-pre-wrap text-muted">{str(after.comment_text)}</p>
      </blockquote>
      <div className="rounded-xl border border-line px-3 py-2">
        <span className="text-xs font-medium">{str(after.page_name) || "Tu Página"} responde</span>
        <p className="mt-0.5 whitespace-pre-wrap">{str(after.message)}</p>
      </div>
    </div>
  );
}
