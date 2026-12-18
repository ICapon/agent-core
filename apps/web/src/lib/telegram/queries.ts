"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";

export const TELEGRAM_POLL_MS = 3000;

export const telegramKeys = {
  all: ["telegram"] as const,
  link: () => [...telegramKeys.all, "link"] as const,
};

/** 503 = la integracion no esta configurada en el servidor (sin bot/token). */
export const isTelegramUnavailable = (e: unknown) => e instanceof ApiError && e.status === 503;

/**
 * Estado del vinculo de Telegram del usuario. Con `polling` (hay un enlace pendiente) consulta cada pocos
 * segundos hasta que `linked` sea true, para pasar a "conectado" cuando el usuario toca /start en el bot.
 */
export function useTelegramLink(polling = false) {
  return useQuery({
    queryKey: telegramKeys.link(),
    queryFn: async () => (await getApis().integrations.getTelegramLink()).data,
    retry: (count, error) => !isTelegramUnavailable(error) && count < 2,
    refetchInterval: (query) => (polling && !query.state.data?.linked && !query.state.error ? TELEGRAM_POLL_MS : false),
  });
}

/** Genera el deep link de un solo uso (`deep_link`, `expires_at`). */
export function useCreateTelegramLinkToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (restaurantId?: string) =>
      (await getApis().integrations.createTelegramLinkToken({
        createTelegramLinkTokenDto: restaurantId ? { restaurant_id: restaurantId } : undefined,
      })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: telegramKeys.link() }),
  });
}

export function useDeleteTelegramLink() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: telegramKeys.link() });
  return useMutation({
    mutationFn: async () => {
      await getApis().integrations.deleteTelegramLink();
    },
    onSuccess: invalidate,
    onError: invalidate,
  });
}
