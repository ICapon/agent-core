import type { ProposalDecisionOut, ProposalOut } from "@agent-core/agent-api-client";

export type { ProposalDecisionOut, ProposalOut };
export type ProposalStatus = "pending" | "approved" | "rejected" | "applied" | "expired" | "error";
export type ProposalKind = "meta_post" | "meta_comment_reply";
export type ProposalFilters = { status?: ProposalStatus; conversationId?: string | null };

export const KIND_LABEL: Record<ProposalKind, string> = {
  meta_post: "Post de Facebook",
  meta_comment_reply: "Respuesta en Facebook",
};

export const STATUS_LABEL: Record<ProposalStatus, string> = {
  pending: "Pendiente",
  approved: "Aprobada, pendiente de aplicar",
  rejected: "Rechazada",
  applied: "Aplicada",
  expired: "Expirada",
  error: "Error al aplicar",
};
