"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveRestaurant } from "@/lib/restaurants/active-restaurant";
import { memoryErrorMessage, useDeleteMemory, useMemories } from "@/lib/memory/queries";
import { KIND_LABELS, MEMORY_KINDS, type MemoryKind, type MemoryOut } from "@/lib/memory/types";
import { MemoryFormDialog } from "./memory-form-dialog";
import { NativeSelect } from "@/components/ui/native-select";


/** Panel de memoria: reglas, preferencias y datos que el agente recuerda del negocio (y por restaurante). */
export function MemoryPanel() {
  const { restaurant, restaurantId, isLoading: restaurantLoading } = useActiveRestaurant();
  const [scope, setScope] = useState<"restaurant" | "all">("restaurant");
  const [kind, setKind] = useState<MemoryKind | "">("");
  const [editing, setEditing] = useState<MemoryOut | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [toDelete, setToDelete] = useState<MemoryOut | null>(null);
  const del = useDeleteMemory();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const byRestaurant = scope === "restaurant" && !!restaurantId;
  const query = useMemories({ restaurantId: byRestaurant ? restaurantId : null, kind: kind || null }, !restaurantLoading);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const activeRestaurant = restaurant ? { id: restaurant.id, name: restaurant.name } : null;

  function openForm(memory: MemoryOut | null) {
    setEditing(memory);
    setFormOpen(true);
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleteError(null);
    try {
      await del.mutateAsync(toDelete.id);
      toast.success("Memoria borrada");
      setToDelete(null);
    } catch (err) {
      setDeleteError(memoryErrorMessage(err));
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Memoria del agente</h1>
          <p className="mt-1 text-sm text-muted">
            Lo que el agente recuerda de tu negocio. Tú decides qué se guarda: puedes agregar, editar o borrar cualquier memoria.
          </p>
        </div>
        <Button size="sm" onClick={() => openForm(null)}>
          <Plus className="size-4" /> Nueva memoria
        </Button>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm">
          Alcance
          <NativeSelect aria-label="Alcance" value={scope} onChange={(e) => setScope(e.target.value as "restaurant" | "all")}>
            <option value="restaurant">{restaurant ? `${restaurant.name} y generales` : "Todo el negocio"}</option>
            <option value="all">Todo el negocio</option>
          </NativeSelect>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Tipo
          <NativeSelect aria-label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind | "")}>
            <option value="">Todos</option>
            {MEMORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      <div className="mt-6" aria-live="polite">
        {query.isPending ? (
          <div className="grid gap-3" aria-label="Cargando memorias">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : query.isError ? (
          <div role="alert" className="rounded-lg border border-line p-4 text-sm">
            <p>No se pudieron cargar las memorias.</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => query.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
            <p>Aún no hay memorias.</p>
            <p className="mt-1">Dile al agente &ldquo;recuerda que…&rdquo; en el chat o agrega una aquí.</p>
          </div>
        ) : (
          <ul className="grid gap-3">
            {items.map((m) => (
              <li key={m.id} className="rounded-lg border border-line p-4">
                <p className="whitespace-pre-wrap break-words text-sm">{m.content}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <Badge variant="outline">{KIND_LABELS[m.kind]}</Badge>
                    <Badge variant="outline">{m.scope === "tenant" ? "Todo el negocio" : "Restaurante"}</Badge>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label="Editar memoria" onClick={() => openForm(m)}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Borrar memoria" onClick={() => { setDeleteError(null); setToDelete(m); }}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {query.hasNextPage && (
          <div className="mt-4 text-center">
            <Button variant="secondary" size="sm" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
              {query.isFetchingNextPage ? "Cargando…" : "Cargar más"}
            </Button>
          </div>
        )}
      </div>

      <MemoryFormDialog open={formOpen} onOpenChange={setFormOpen} memory={editing} restaurant={activeRestaurant} />

      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Borrar esta memoria?</DialogTitle>
            <DialogDescription>El agente dejará de usarla. Esta acción no se puede deshacer.</DialogDescription>
          </DialogHeader>
          {toDelete && <p className="rounded-md bg-white/[0.04] p-3 text-sm">{toDelete.content}</p>}
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={del.isPending} onClick={confirmDelete}>
              {del.isPending ? "Borrando…" : "Borrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
