"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MediaAsset } from "@/lib/media/types";
import { KIND_LABELS } from "./kind-labels";

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface Props {
  items: MediaAsset[];
  /** Si se pasa, cada tarjeta muestra el boton de borrar. */
  onDelete?: (asset: MediaAsset) => void;
  /** Si se pasa, la tarjeta es seleccionable (MediaPicker). */
  onSelect?: (asset: MediaAsset) => void;
  selectedId?: string | null;
}

/** Cuadricula de miniaturas (la URL viene calculada por la API). */
export function MediaGrid({ items, onDelete, onSelect, selectedId }: Props) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
      {items.map((m) => (
        <li key={m.id} className={`min-w-0 overflow-hidden rounded-2xl border bg-surface ${selectedId === m.id ? "border-white/40" : "border-line"}`}>
          <button
            type="button"
            disabled={!onSelect}
            onClick={() => onSelect?.(m)}
            aria-pressed={onSelect ? selectedId === m.id : undefined}
            aria-label={m.original_filename ?? m.id}
            className="relative block aspect-square w-full overflow-hidden bg-black/20 disabled:cursor-default"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- URL presignada/CDN con vigencia corta: no pasa por next/image */}
            <img src={m.variants?.thumb?.url ?? m.url} alt={m.original_filename ?? "Imagen"} loading="lazy" className="absolute inset-0 size-full object-cover" />
          </button>
          <div className="space-y-1 p-2 text-xs">
            <p className="truncate font-medium" title={m.original_filename ?? undefined}>{m.original_filename ?? "Sin nombre"}</p>
            <p className="text-muted">
              {(KIND_LABELS as Record<string, string>)[m.kind] ?? m.kind} · {kb(m.size_bytes)}
              {m.width && m.height ? ` · ${m.width}×${m.height}` : ""}
            </p>
            <div className="flex items-center justify-between">
              <span className="text-muted">{m.usage_count > 0 ? `En uso (${m.usage_count})` : "Sin usar"}</span>
              {onDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Borrar ${m.original_filename ?? m.id}`}
                  disabled={m.usage_count > 0}
                  title={m.usage_count > 0 ? "En uso: quítala de donde se usa antes de borrarla" : "Borrar"}
                  onClick={() => onDelete(m)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
