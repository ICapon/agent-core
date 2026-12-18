"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";
import type { MemoryCreate, MemoryKind, MemoryPatch } from "./types";

export type MemoryFilters = { restaurantId?: string | null; includeTenant?: boolean; kind?: MemoryKind | null };

export const memoryKeys = {
  all: ["memories"] as const,
  list: (f: MemoryFilters) => [...memoryKeys.all, "list", f.restaurantId ?? null, f.includeTenant ?? true, f.kind ?? null] as const,
};

/** Memorias del negocio con paginacion por cursor. Sin `restaurantId` devuelve todo el tenant. */
export function useMemories(filters: MemoryFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: memoryKeys.list(filters),
    enabled,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      (
        await getApis().memories.listMemories({
          restaurantId: filters.restaurantId ?? undefined,
          includeTenant: filters.restaurantId ? (filters.includeTenant ?? true) : undefined,
          kind: (filters.kind ?? undefined) as never,
          cursor: pageParam,
        })
      ).data,
    getNextPageParam: (last) => last.next_cursor,
  });
}

export function useCreateMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Omit<MemoryCreate, "kind"> & { kind: MemoryKind }) =>
      (await getApis().memories.createMemory({ memoryCreate: body as MemoryCreate })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: memoryKeys.all }),
  });
}

export function useUpdateMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: MemoryPatch }) =>
      (await getApis().memories.updateMemory({ memoryId: id, memoryPatch: patch })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: memoryKeys.all }),
  });
}

export function useDeleteMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await getApis().memories.deleteMemory({ memoryId: id });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: memoryKeys.all }),
  });
}

/** Mensaje claro en espanol para un error del API de memorias. */
export function memoryErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "No se pudo completar la acción. Inténtalo de nuevo.";
  switch (error.status) {
    case 0:
      return "No se pudo conectar con el servidor";
    case 404:
      return "La memoria ya no existe (quizá se borró). Recarga la lista.";
    case 409:
      return error.message || "Ya existe una memoria igual o se alcanzó el límite de memorias";
    case 422:
      return error.message.replace(/^Value error, /, "") || "El contenido no es válido";
    case 503:
      return "La memoria no está disponible por ahora";
    default:
      return "No se pudo completar la acción. Inténtalo de nuevo.";
  }
}
