"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";

export const metaKeys = {
  all: ["meta"] as const,
  connection: (restaurantId: string) => [...metaKeys.all, "connection", restaurantId] as const,
};

/** 503 = la integracion con Meta no esta configurada en el servidor. */
export const isMetaUnavailable = (e: unknown) => e instanceof ApiError && e.status === 503;

/** Estado de la conexion con Meta del restaurante (incluye los activos a los que dio acceso). */
export function useMetaConnection(restaurantId: string | null | undefined) {
  return useQuery({
    queryKey: metaKeys.connection(restaurantId ?? ""),
    enabled: Boolean(restaurantId),
    queryFn: async () => (await getApis().meta.getMetaConnection({ restaurantId: restaurantId as string })).data,
  });
}

/** Devuelve `authorize_url`: la pagina debe navegar ahi (Facebook Login for Business). */
export function useStartMetaConnection(restaurantId: string | null | undefined) {
  return useMutation({
    mutationFn: async () => (await getApis().meta.startMetaConnection({ restaurantId: restaurantId as string })).data,
  });
}

export function useSelectMetaAssets(restaurantId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (assetIds: string[]) =>
      (await getApis().meta.selectMetaAssets({ restaurantId: restaurantId as string, selectMetaAssetsDto: { asset_ids: assetIds } })).data,
    onSuccess: (data) => qc.setQueryData(metaKeys.connection(restaurantId ?? ""), data),
  });
}

export function useDisconnectMeta(restaurantId: string | null | undefined) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: metaKeys.connection(restaurantId ?? "") });
  return useMutation({
    mutationFn: async () => {
      await getApis().meta.disconnectMeta({ restaurantId: restaurantId as string });
    },
    onSuccess: invalidate,
    onError: invalidate,
  });
}
