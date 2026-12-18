"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chatKeys } from "@/lib/chat/queries";
import { ApiError } from "@/lib/http/errors";
import { getProposalsApi } from "./api";
import type { ProposalFilters } from "./types";

export const proposalKeys = {
  all: ["proposals"] as const,
  list: (f: ProposalFilters) => [...proposalKeys.all, "list", f.status ?? null, f.restaurantId ?? null, f.conversationId ?? null] as const,
  detail: (id: string) => [...proposalKeys.all, "detail", id] as const,
};

/** Propuestas por restaurante y/o conversacion (y estado). Requiere al menos un filtro de alcance. */
export function useProposals(filters: ProposalFilters) {
  return useQuery({
    queryKey: proposalKeys.list(filters),
    enabled: !!(filters.restaurantId || filters.conversationId),
    queryFn: async () =>
      (
        await getProposalsApi().listProposals({
          status: filters.status as never,
          restaurantId: filters.restaurantId ?? undefined,
          conversationId: filters.conversationId ?? undefined,
        })
      ).data,
  });
}

export function useProposal(id: string | undefined) {
  return useQuery({
    queryKey: proposalKeys.detail(id ?? ""),
    enabled: !!id,
    queryFn: async () => (await getProposalsApi().getProposal({ proposalId: id! })).data,
  });
}

function useDecision(kind: "approve" | "reject") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, note }: { id: string; note?: string | null }) => {
      const api = getProposalsApi();
      const req = { proposalId: id, proposalDecisionIn: note ? { note } : undefined };
      return (await (kind === "approve" ? api.approveProposal(req) : api.rejectProposal(req))).data;
    },
    onSuccess: (out) => {
      qc.setQueryData(proposalKeys.detail(out.id), out);
      qc.invalidateQueries({ queryKey: proposalKeys.all });
      // Al reanudar el grafo el agente agrega mensajes a la conversacion.
      qc.invalidateQueries({ queryKey: chatKeys.all });
    },
    onError: () => qc.invalidateQueries({ queryKey: proposalKeys.all }),
  });
}

export const useApproveProposal = () => useDecision("approve");
export const useRejectProposal = () => useDecision("reject");

/** Mensaje claro para el usuario ante un fallo al decidir (404 no existe, 409 ya decidida/expirada). */
export function proposalErrorMessage(err: unknown): string {
  const status = err instanceof ApiError ? err.status : -1;
  if (status === 404) return "La propuesta no existe o no te pertenece.";
  if (status === 409) return "La propuesta ya fue decidida o expiró. Actualizamos su estado.";
  if (status === 401) return "Tu sesión expiró. Vuelve a iniciar sesión.";
  if (status === 0) return "No se pudo conectar con el servidor.";
  return "No se pudo registrar la decisión. Inténtalo de nuevo.";
}
