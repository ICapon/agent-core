"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useCallback, useState } from "react";
import type { CreateMediaUploadDto, ListMediaKindEnum } from "@agent-core/app-api-client";
import { getApis } from "@/lib/http/client";
import { ApiError } from "@/lib/http/errors";
import { MEDIA_ACCEPT, MEDIA_MAX_BYTES, type MediaAsset, type MediaFilters, type MediaKind, type MediaVisibility } from "./types";

export const mediaKeys = {
  all: ["media"] as const,
  org: (orgId: string) => [...mediaKeys.all, orgId] as const,
  list: (orgId: string, filters: MediaFilters) => [...mediaKeys.org(orgId), "list", filters] as const,
  detail: (orgId: string, mediaId: string) => [...mediaKeys.org(orgId), "detail", mediaId] as const,
};

type OrgId = string | null | undefined;

export function useMediaList(organizationId: OrgId, filters: MediaFilters = {}) {
  return useQuery({
    queryKey: mediaKeys.list(organizationId ?? "", filters),
    enabled: !!organizationId,
    queryFn: async () =>
      (await getApis().media.listMedia({ organizationId: organizationId!, kind: filters.kind as ListMediaKindEnum | undefined, restaurantId: filters.restaurantId, limit: filters.limit, offset: filters.offset })).data,
  });
}

/** Una imagen con su URL vigente (las URLs presignadas caducan: `staleTime` corto para no mostrar una vencida). */
export function useMedia(organizationId: OrgId, mediaId: string | null | undefined) {
  return useQuery({
    queryKey: mediaKeys.detail(organizationId ?? "", mediaId ?? ""),
    enabled: !!organizationId && !!mediaId,
    staleTime: 60_000,
    queryFn: async () => (await getApis().media.getMedia({ organizationId: organizationId!, mediaId: mediaId! })).data,
  });
}

export function useDeleteMedia(organizationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (mediaId: string) => {
      await getApis().media.deleteMedia({ organizationId, mediaId });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: mediaKeys.org(organizationId) }),
  });
}

export interface UploadMediaInput {
  file: File;
  kind: MediaKind;
  restaurantId?: string;
  visibility?: MediaVisibility;
}

/** Validacion previa en el navegador (la API vuelve a validar por magic bytes). Devuelve el mensaje o null. */
export function validateImageFile(file: File): string | null {
  if (!(MEDIA_ACCEPT as readonly string[]).includes(file.type)) return "Formato no permitido. Usa JPG, PNG o WebP.";
  if (file.size > MEDIA_MAX_BYTES) return `La imagen supera ${Math.round(MEDIA_MAX_BYTES / 1024 / 1024)} MB.`;
  if (file.size === 0) return "El archivo está vacío.";
  return null;
}

/**
 * Subida directa a S3 en 3 pasos: `createMediaUpload` (presigned POST) -> POST a S3 con progreso -> `completeMediaUpload`.
 * El POST a S3 usa axios SIN credenciales (no se mandan las cookies de sesion a otro origen).
 */
export function useUploadMedia(organizationId: string) {
  const qc = useQueryClient();
  const [progress, setProgress] = useState(0);
  const mutation = useMutation({
    mutationFn: async ({ file, kind, restaurantId, visibility }: UploadMediaInput): Promise<MediaAsset> => {
      setProgress(0);
      const apis = getApis().media;
      const { asset_id, url, fields } = (
        await apis.createMediaUpload({
          organizationId,
          createMediaUploadDto: {
            kind: kind as unknown as CreateMediaUploadDto["kind"],
            content_type: file.type,
            size_bytes: file.size,
            filename: file.name,
            restaurant_id: restaurantId,
            visibility: visibility as unknown as CreateMediaUploadDto["visibility"],
          },
        })
      ).data;
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append("file", file); // S3 exige `file` como ultimo campo
      try {
        await axios.post(url, form, { withCredentials: false, onUploadProgress: (e) => setProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0) });
      } catch {
        throw new ApiError(0, "No se pudo subir la imagen a S3. Revisa la conexión e inténtalo de nuevo.");
      }
      setProgress(100);
      return (await apis.completeMediaUpload({ organizationId, mediaId: asset_id })).data;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: mediaKeys.org(organizationId) }),
  });
  const reset = useCallback(() => {
    setProgress(0);
    mutation.reset();
  }, [mutation]);
  return { ...mutation, progress, reset };
}

export function mediaErrorMessage(err: unknown): string {
  const status = err instanceof ApiError ? err.status : -1;
  if (status === 403) return "Tu rol no puede gestionar este tipo de imagen.";
  if (status === 404) return "La imagen ya no existe.";
  if (status === 413) return "La imagen es demasiado grande.";
  if (status === 415) return "Formato no permitido. Usa JPG, PNG o WebP.";
  if (status === 503) return "El almacenamiento de imágenes no está configurado.";
  if (status === 0 || status === 409 || status === 422 || status === 400) return err instanceof ApiError && err.message ? err.message : "No se pudo subir la imagen.";
  return "No se pudo completar la operación con la imagen. Inténtalo de nuevo.";
}
