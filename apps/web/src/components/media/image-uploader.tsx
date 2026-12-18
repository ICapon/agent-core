"use client";

import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { mediaErrorMessage, useUploadMedia, validateImageFile } from "@/lib/media/queries";
import { MEDIA_ACCEPT, type MediaAsset, type MediaKind, type MediaVisibility } from "@/lib/media/types";

interface Props {
  organizationId: string;
  kind: MediaKind;
  restaurantId?: string;
  visibility?: MediaVisibility;
  /** Se llama con el asset `ready` (usa `asset.id` como `media_asset_id` en el modulo consumidor). */
  onUploaded: (asset: MediaAsset) => void;
  label?: string;
}

/** Sube una imagen directo a S3 (presigned POST) con barra de progreso. Reutilizable por cualquier modulo. */
export function ImageUploader({ organizationId, kind, restaurantId, visibility, onUploaded, label = "Subir imagen" }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = useUploadMedia(organizationId);

  function onFile(file: File | undefined) {
    if (!file) return;
    const invalid = validateImageFile(file);
    setError(invalid);
    if (invalid) return;
    upload.mutate(
      { file, kind, restaurantId, visibility },
      {
        onSuccess: (asset) => {
          toast.success("Imagen subida");
          onUploaded(asset);
        },
        onError: (e) => setError(mediaErrorMessage(e)),
        onSettled: () => {
          if (input.current) input.current.value = "";
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept={MEDIA_ACCEPT.join(",")}
        className="sr-only"
        aria-label={label}
        data-testid="image-input"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <Button type="button" variant="secondary" size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
        <ImagePlus className="size-4" aria-hidden /> {upload.isPending ? "Subiendo…" : label}
      </Button>
      {upload.isPending && (
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.progress} className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-accent transition-all" style={{ width: `${upload.progress}%` }} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
