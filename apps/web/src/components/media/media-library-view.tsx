"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useRestaurant } from "@/lib/clients/queries";
import { mediaErrorMessage, useDeleteMedia, useMediaList } from "@/lib/media/queries";
import { MEDIA_KINDS, type MediaAsset, type MediaKind } from "@/lib/media/types";
import { NativeSelect } from "@/components/ui/native-select";
import { ImageUploader } from "./image-uploader";
import { KIND_LABELS } from "./kind-labels";
import { MediaGrid } from "./media-grid";


/** Biblioteca de imágenes del cliente: filtro por tipo, subida directa a S3 y borrado (bloqueado si la imagen está en uso). */
export function MediaLibraryView({ restaurantId }: { restaurantId: string }) {
  const restaurant = useRestaurant(restaurantId);
  const orgId = restaurant.data?.organization_id;
  const [filter, setFilter] = useState<MediaKind | "all">("all");
  const [uploadKind, setUploadKind] = useState<MediaKind>("marketing_post");
  const list = useMediaList(orgId, { kind: filter === "all" ? undefined : filter, limit: 200 });
  const del = useDeleteMedia(orgId ?? "");

  if (restaurant.isLoading) return <div aria-busy className="h-32 animate-pulse rounded-2xl bg-surface" />;
  if (restaurant.isError || !orgId) return <p role="alert" className="text-sm text-destructive">No se encontró el restaurante.</p>;

  function remove(asset: MediaAsset) {
    if (!window.confirm(`¿Borrar ${asset.original_filename ?? "la imagen"}?`)) return;
    del.mutate(asset.id, { onSuccess: () => toast.success("Imagen borrada"), onError: (e) => toast.error(mediaErrorMessage(e)) });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Imágenes · {restaurant.data?.name}</h1>
        <p className="text-sm text-muted">Biblioteca de imágenes del cliente para publicaciones, menú y comprobantes.</p>
      </header>

      <section aria-label="Subir" className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-muted">Tipo al subir</span>
          <NativeSelect value={uploadKind} onChange={(e) => setUploadKind(e.target.value as MediaKind)}>
            {MEDIA_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </NativeSelect>
        </label>
        <div className="w-56"><ImageUploader organizationId={orgId} kind={uploadKind} restaurantId={restaurantId} onUploaded={() => undefined} /></div>
        <label className="ml-auto space-y-1 text-sm">
          <span className="block text-muted">Filtrar</span>
          <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value as MediaKind | "all")}>
            <option value="all">Todas</option>
            {MEDIA_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </NativeSelect>
        </label>
      </section>

      {list.isLoading && <div aria-busy className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square animate-pulse rounded-2xl bg-surface" />)}</div>}
      {list.isError && <p role="alert" className="text-sm text-destructive">{mediaErrorMessage(list.error)}</p>}
      {list.data && list.data.items.length === 0 && <p className="text-sm text-muted">Todavía no hay imágenes{filter === "all" ? "" : " de este tipo"}.</p>}
      {list.data && list.data.items.length > 0 && <MediaGrid items={list.data.items} onDelete={remove} />}
    </div>
  );
}
