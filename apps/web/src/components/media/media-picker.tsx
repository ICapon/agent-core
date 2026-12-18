"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { mediaErrorMessage, useMediaList } from "@/lib/media/queries";
import type { MediaAsset, MediaKind } from "@/lib/media/types";
import { MediaGrid } from "./media-grid";

interface Props {
  organizationId: string;
  /** Limita la biblioteca a un tipo (p. ej. `marketing_post`). */
  kind?: MediaKind;
  restaurantId?: string;
  /** Se llama al confirmar con la imagen elegida (usa `asset.id` como `media_asset_id`). */
  onSelect: (asset: MediaAsset) => void;
  trigger?: ReactNode;
}

/** Elegir una imagen de la biblioteca. Reutilizable por cualquier modulo (marketing, menú, finanzas). */
export function MediaPicker({ organizationId, kind, restaurantId, onSelect, trigger }: Props) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const list = useMediaList(open ? organizationId : null, { kind, restaurantId, limit: 100 });

  function confirm() {
    if (!selected) return;
    onSelect(selected);
    setOpen(false);
    setSelected(null);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSelected(null); }}>
      <DialogTrigger asChild>{trigger ?? <Button type="button" variant="secondary" size="sm">Elegir de la biblioteca</Button>}</DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Elegir imagen</DialogTitle>
          <DialogDescription>Selecciona una imagen de la biblioteca.</DialogDescription>
        </DialogHeader>
        {list.isLoading && <div aria-busy className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square animate-pulse rounded-2xl bg-surface" />)}</div>}
        {list.isError && <p role="alert" className="text-sm text-destructive">{mediaErrorMessage(list.error)}</p>}
        {list.data && list.data.items.length === 0 && <p className="text-sm text-muted">No hay imágenes en la biblioteca.</p>}
        {list.data && list.data.items.length > 0 && <div className="max-h-[60vh] overflow-y-auto"><MediaGrid items={list.data.items} onSelect={setSelected} selectedId={selected?.id} /></div>}
        <DialogFooter>
          <Button type="button" disabled={!selected} onClick={confirm}>Usar esta imagen</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
