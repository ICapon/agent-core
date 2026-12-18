"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";

export const metaKeys = {
  all: ["meta"] as const,
  connection: (organizationId: string) => [...metaKeys.all, "connection", organizationId] as const,
};

/** 503 = la integracion con Meta no esta configurada en el servidor. */
export const isMetaUnavailable = (e: unknown) => e instanceof ApiError && e.status === 503;

/** Estado de la conexion con Meta de la organizacion (incluye los activos a los que dio acceso). */
export function useMetaConnection(organizationId: string | null | undefined) {
  return useQuery({
    queryKey: metaKeys.connection(organizationId ?? ""),
    enabled: Boolean(organizationId),
    queryFn: async () => (await getApis().meta.getMetaConnection({ organizationId: organizationId as string })).data,
  });
}

/** Devuelve `authorize_url`: la pagina debe navegar ahi (Facebook Login for Business). */
export function useStartMetaConnection(organizationId: string | null | undefined) {
  return useMutation({
    mutationFn: async () => (await getApis().meta.startMetaConnection({ organizationId: organizationId as string })).data,
  });
}

export function useSelectMetaAssets(organizationId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (assetIds: string[]) =>
      (await getApis().meta.selectMetaAssets({ organizationId: organizationId as string, selectMetaAssetsDto: { asset_ids: assetIds } })).data,
    onSuccess: (data) => qc.setQueryData(metaKeys.connection(organizationId ?? ""), data),
  });
}

export function useDisconnectMeta(organizationId: string | null | undefined) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: metaKeys.connection(organizationId ?? "") });
  return useMutation({
    mutationFn: async () => {
      await getApis().meta.disconnectMeta({ organizationId: organizationId as string });
    },
    onSuccess: invalidate,
    onError: invalidate,
  });
}
