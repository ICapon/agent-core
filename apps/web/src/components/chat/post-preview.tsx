"use client";

import { useMedia } from "@/lib/media/queries";
import { useRestaurants } from "@/lib/clients/queries";
import type { ProposalOut } from "@/lib/proposals/types";

export const POST_MAX_CHARS = 2000;

type PreviewProps = {
  pageName: string | null;
  message: string;
  /** URL de la imagen, si el post lleva foto. `undefined` = sin foto; `null` = foto que aún no carga o no disponible. */
  imageUrl?: string | null;
  imageName?: string | null;
  /** La foto está en la propuesta pero su URL no se pudo resolver. */
  imageUnavailable?: boolean;
};

/**
 * Vista previa de una publicación: nombre de la página, texto y foto, como se vería en un feed. Es genérica (no copia
 * el diseño de ninguna red) y solo sirve para revisar antes de aprobar: el aspecto final lo decide la plataforma.
 */
export function PostPreview({ pageName, message, imageUrl, imageName, imageUnavailable = false }: PreviewProps) {
  const name = pageName ?? "Tu página";
  const hasImage = imageUrl !== undefined || imageUnavailable;
  return (
    <figure data-testid="post-preview" aria-label={`Vista previa de la publicación de ${name}`} className="mt-3 max-w-md overflow-hidden rounded-2xl border border-line bg-bg">
      <figcaption className="flex items-center gap-3 px-4 pt-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
          {name.trim().charAt(0).toUpperCase() || "P"}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{name}</span>
          <span className="block text-xs text-muted">Vista previa · Ahora · Público</span>
        </span>
      </figcaption>
      <p data-testid="post-preview-text" className="whitespace-pre-wrap break-words px-4 py-3 text-sm">{message}</p>
      {hasImage &&
        (imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL presignada/CDN con vigencia corta: no pasa por next/image
          <img src={imageUrl} alt={imageName ?? "Imagen de la publicación"} className="max-h-96 w-full bg-black/20 object-cover" />
        ) : (
          <div data-testid="post-preview-image-missing" className="flex h-40 items-center justify-center bg-black/20 px-4 text-center text-xs text-muted">
            {imageUnavailable ? `No se pudo cargar la imagen${imageName ? ` «${imageName}»` : ""}.` : "Cargando imagen…"}
          </div>
        ))}
      <p className="flex justify-between gap-2 border-t border-line px-4 py-2 text-xs text-muted">
        <span>Así se vería la publicación. El aspecto final lo decide Facebook.</span>
        <span aria-label="Longitud del texto">{message.length}/{POST_MAX_CHARS}</span>
      </p>
    </figure>
  );
}

/** Vista previa de una propuesta `meta_post`: el texto y la imagen salen de lo guardado en la propuesta (lo que se aprueba). */
export function MetaPostPreview({ proposal }: { proposal: ProposalOut }) {
  const after = proposal.after as { message?: unknown; media_asset_id?: unknown; image?: unknown; page_name?: unknown };
  const mediaId = typeof after.media_asset_id === "string" ? after.media_asset_id : null;
  const restaurants = useRestaurants();
  const orgId = restaurants.data?.find((r) => r.id === proposal.restaurant_id)?.organization_id ?? null;
  const media = useMedia(orgId, mediaId);
  const imageName = typeof after.image === "string" ? after.image : null;
  const url = media.data ? (media.data.variants?.w1080?.url ?? media.data.url) : null;
  return (
    <PostPreview
      pageName={typeof after.page_name === "string" ? after.page_name : null}
      message={typeof after.message === "string" ? after.message : ""}
      imageUrl={mediaId ? url : undefined}
      imageName={imageName}
      imageUnavailable={mediaId !== null && (media.isError || (restaurants.isSuccess && orgId === null))}
    />
  );
}
