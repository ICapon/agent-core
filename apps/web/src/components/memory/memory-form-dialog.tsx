"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { memoryErrorMessage, useCreateMemory, useUpdateMemory } from "@/lib/memory/queries";
import { KIND_LABELS, MEMORY_KINDS, MEMORY_MAX_LENGTH, type MemoryKind, type MemoryOut, type MemoryPatch } from "@/lib/memory/types";
import { NativeSelect } from "@/components/ui/native-select";


type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Memoria a editar; null = crear. */
  memory: MemoryOut | null;
  /** Restaurante activo (para el alcance al crear). */
  restaurant: { id: string; name: string } | null;
};

export function MemoryFormDialog(props: Props) {
  // key: el estado del formulario se reinicia al abrir con otra memoria
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        {props.open && <MemoryForm key={props.memory?.id ?? "new"} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function MemoryForm({ onOpenChange, memory, restaurant }: Props) {
  const create = useCreateMemory();
  const update = useUpdateMemory();
  const [content, setContent] = useState(memory?.content ?? "");
  const [kind, setKind] = useState<MemoryKind>(memory?.kind ?? "rule");
  const [scope, setScope] = useState<"tenant" | "restaurant">(restaurant ? "restaurant" : "tenant");
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const trimmed = content.trim();
  const tooLong = content.length > MEMORY_MAX_LENGTH;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed || tooLong) return;
    setError(null);
    try {
      if (memory) {
        await update.mutateAsync({ id: memory.id, patch: { content: trimmed, kind: kind as MemoryPatch["kind"] } });
        toast.success("Memoria actualizada");
      } else {
        await create.mutateAsync({ content: trimmed, kind, restaurant_id: scope === "restaurant" && restaurant ? restaurant.id : null });
        toast.success("Memoria guardada");
      }
      onOpenChange(false);
    } catch (err) {
      setError(memoryErrorMessage(err));
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{memory ? "Editar memoria" : "Nueva memoria"}</DialogTitle>
        <DialogDescription>
          El agente usará esto como una regla de tu negocio. No incluyas correos ni teléfonos de clientes.
        </DialogDescription>
      </DialogHeader>
      <label className="grid gap-1.5 text-sm font-medium">
        Contenido
        <Textarea
          aria-label="Contenido"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Ej.: Nunca subir precios en DiDi Food sin avisarme"
          aria-invalid={tooLong}
          rows={4}
        />
        <span className={`text-xs ${tooLong ? "text-destructive" : "text-muted"}`} role={tooLong ? "alert" : undefined}>
          {content.length}/{MEMORY_MAX_LENGTH} caracteres
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          Tipo
          <NativeSelect wrapperClassName="w-full" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
            {MEMORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
        </label>
        {!memory && (
          <label className="grid gap-1.5 text-sm font-medium">
            Alcance
            <NativeSelect wrapperClassName="w-full" value={scope} onChange={(e) => setScope(e.target.value as "tenant" | "restaurant")}>
              <option value="tenant">Todo el negocio</option>
              {restaurant && <option value="restaurant">Solo {restaurant.name}</option>}
            </NativeSelect>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!trimmed || tooLong || pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
      </DialogFooter>
    </form>
  );
}
