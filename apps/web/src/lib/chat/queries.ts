"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import type { ConversationPage } from "@agent-core/agent-api-client";
import { getApis } from "@/lib/http/client";
import { toChatMessages } from "./agent-chat";

export const chatKeys = {
  all: ["conversations"] as const,
  list: (restaurantId?: string | null) => [...chatKeys.all, "list", restaurantId ?? null] as const,
  lists: () => [...chatKeys.all, "list"] as const,
  messages: (id: string) => [...chatKeys.all, id, "messages"] as const,
};

const PAGE_SIZE = 20;

/** Conversaciones del restaurante activo (paginacion keyset por cursor); sin restaurante no consulta. */
export function useConversations(restaurantId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: chatKeys.list(restaurantId),
    enabled: !!restaurantId,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      (await getApis().conversations.listConversations({ restaurantId, limit: PAGE_SIZE, cursor: pageParam })).data,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** Historial de una conversacion, del mas antiguo al mas nuevo. */
export function useConversationHistory(conversationId: string | undefined) {
  return useQuery({
    queryKey: chatKeys.messages(conversationId ?? ""),
    enabled: !!conversationId,
    queryFn: async () =>
      toChatMessages((await getApis().messages.listConversationMessages({ conversationId: conversationId!, limit: 200 })).data.items),
  });
}

export function useRenameConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) =>
      (await getApis().conversations.renameConversation({ conversationId: id, conversationPatch: { title } })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.lists() }),
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await getApis().conversations.deleteConversation({ conversationId: id });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.all }),
  });
}

/** Aplica en cache el titulo del evento SSE `title` (sin esperar al refetch de la lista). */
export function useApplyConversationTitle() {
  const qc = useQueryClient();
  return (conversationId: string, title: string) => {
    qc.setQueriesData<InfiniteData<ConversationPage>>({ queryKey: chatKeys.lists() }, (data) =>
      data?.pages
        ? { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((c) => (c.id === conversationId ? { ...c, title } : c)) })) }
        : data,
    );
  };
}

/** Invalida lista e historial tras un turno de chat (el stream SSE no es una mutacion de axios). */
export function useInvalidateConversations() {
  const qc = useQueryClient();
  return (conversationId?: string) => {
    qc.invalidateQueries({ queryKey: chatKeys.lists() });
    if (conversationId) qc.invalidateQueries({ queryKey: chatKeys.messages(conversationId) });
  };
}
