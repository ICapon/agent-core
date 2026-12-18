import type { MemoryCreate, MemoryOut, MemoryPatch } from "@agent-core/agent-api-client";

export type { MemoryCreate, MemoryOut, MemoryPatch };
export type MemoryKind = "rule" | "preference" | "fact";

/** Limite de caracteres que acepta el backend por memoria. */
export const MEMORY_MAX_LENGTH = 500;

export const KIND_LABELS: Record<MemoryKind, string> = {
  rule: "Regla",
  preference: "Preferencia",
  fact: "Dato",
};
export const MEMORY_KINDS = Object.keys(KIND_LABELS) as MemoryKind[];
