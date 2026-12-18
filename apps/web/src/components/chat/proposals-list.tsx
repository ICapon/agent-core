"use client";

import { useProposals } from "@/lib/proposals/queries";
import type { ProposalFilters } from "@/lib/proposals/types";
import { ProposalView } from "./proposal-card";

/** Lista de propuestas de una conversacion o de un restaurante (con filtro opcional de estado). */
export function ProposalsList({ filters, title = "Propuestas de cambio", readOnly = false }: { filters: ProposalFilters; title?: string; readOnly?: boolean }) {
  const q = useProposals(filters);
  const items = q.data?.items ?? [];
  return (
    <section aria-label={title} data-testid="proposals-list" className="space-y-3">
      <h2 className="text-sm font-medium">{title}</h2>
      {q.isLoading && <div aria-busy className="h-20 animate-pulse rounded-2xl bg-surface" />}
      {q.error && (
        <p role="alert" className="text-sm text-destructive">
          No se pudieron cargar las propuestas.
        </p>
      )}
      {!q.isLoading && !q.error && items.length === 0 && <p className="text-sm text-muted">No hay propuestas.</p>}
      <ul className="space-y-3">
        {items.map((p) => (
          <li key={p.id}>
            <ProposalView proposal={p} readOnly={readOnly} />
          </li>
        ))}
      </ul>
    </section>
  );
}
