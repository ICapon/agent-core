"use client";

import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useConversations, useDeleteConversation, useRenameConversation } from "@/lib/chat/queries";

const UNTITLED = "Nueva conversación";

type Conv = { id: string; title?: string | null; updated_at: string };

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d} d`;
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

type Props = {
  restaurantId: string | null | undefined;
  activeId: string | undefined;
  /** Bloquea el cambio de conversacion (p. ej. mientras hay un turno en curso). */
  disabled?: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
};

/** Panel lateral con las conversaciones del restaurante activo: abrir, crear, renombrar y borrar (con modal). */
export function ConversationList({ restaurantId, activeId, disabled, onSelect, onNew, onDeleted }: Props) {
  const list = useConversations(restaurantId);
  const rename = useRenameConversation();
  const remove = useDeleteConversation();
  const [toRename, setToRename] = useState<Conv | null>(null);
  const [toDelete, setToDelete] = useState<Conv | null>(null);
  const [draft, setDraft] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const openRename = (c: Conv) => {
    setDraft(c.title ?? "");
    setActionError(null);
    setToRename(c);
  };
  const openDelete = (c: Conv) => {
    setActionError(null);
    setToDelete(c);
  };

  const submitRename = (e: FormEvent) => {
    e.preventDefault();
    if (!toRename) return;
    const title = draft.trim();
    if (!title) return;
    if (title === toRename.title) return setToRename(null);
    rename.mutate(
      { id: toRename.id, title },
      { onSuccess: () => setToRename(null), onError: () => setActionError("No se pudo renombrar la conversación.") },
    );
  };

  const confirmDelete = () => {
    if (!toDelete) return;
    const id = toDelete.id;
    remove.mutate(id, {
      onSuccess: () => {
        setToDelete(null);
        onDeleted(id);
        toast.success("Conversación borrada");
      },
      onError: () => setActionError("No se pudo borrar la conversación."),
    });
  };

  return (
    <nav aria-label="Conversaciones" data-testid="conversation-list" className="flex min-h-0 flex-col gap-2">
      <button
        type="button"
        data-testid="conversation-new"
        disabled={disabled}
        onClick={onNew}
        className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium text-fg transition-colors hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="size-4" aria-hidden /> Nuevo chat
      </button>

      {!restaurantId ? null : list.isLoading ? (
        <div data-testid="conversation-skeleton" aria-busy className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : list.isError ? (
        <p role="alert" data-testid="conversation-error" className="px-1 text-sm text-destructive">
          No se pudieron cargar las conversaciones.{" "}
          <button type="button" onClick={() => list.refetch()} className="cursor-pointer underline">
            Reintentar
          </button>
        </p>
      ) : items.length === 0 ? (
        <p data-testid="conversation-empty" className="px-1 py-2 text-sm text-muted">
          Aún no hay conversaciones.
        </p>
      ) : (
        <ul className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1">
          {items.map((c) => {
            const active = c.id === activeId;
            return (
              <li key={c.id} data-testid="conversation-item" data-active={active || undefined} className="group relative">
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={active ? "true" : undefined}
                  onClick={() => onSelect(c.id)}
                  className={`flex w-full cursor-pointer flex-col items-start rounded-lg px-3 py-2 pr-9 text-left transition-colors disabled:cursor-not-allowed ${
                    active ? "bg-accent-soft text-fg" : "text-muted hover:bg-surface hover:text-fg"
                  }`}
                >
                  <span className="w-full truncate text-sm font-medium">{c.title || UNTITLED}</span>
                  <span className="text-xs opacity-70">{relativeTime(c.updated_at)}</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Opciones de ${c.title || UNTITLED}`}
                      className="absolute right-1.5 top-2 grid size-7 cursor-pointer place-items-center rounded-md text-muted opacity-0 transition-opacity hover:bg-surface hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => openRename(c)}>
                      <Pencil /> Renombrar
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => openDelete(c)}>
                      <Trash2 /> Borrar
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}

      {list.hasNextPage && (
        <button
          type="button"
          data-testid="conversation-more"
          disabled={list.isFetchingNextPage}
          onClick={() => list.fetchNextPage()}
          className="cursor-pointer rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:text-fg disabled:opacity-50"
        >
          {list.isFetchingNextPage ? "Cargando…" : "Cargar más"}
        </button>
      )}

      <Dialog open={!!toRename} onOpenChange={(o) => !o && setToRename(null)}>
        <DialogContent>
          <form onSubmit={submitRename} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Renombrar conversación</DialogTitle>
              <DialogDescription>El nuevo título ya no se sobrescribirá automáticamente.</DialogDescription>
            </DialogHeader>
            <input
              autoFocus
              aria-label="Título"
              maxLength={200}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
            {actionError && (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setToRename(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={rename.isPending || !draft.trim()}>
                {rename.isPending ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Borrar esta conversación?</DialogTitle>
            <DialogDescription>Se perderán sus mensajes y las propuestas pendientes. Esta acción no se puede deshacer.</DialogDescription>
          </DialogHeader>
          {toDelete && <p className="rounded-md bg-white/[0.04] p-3 text-sm">{toDelete.title || UNTITLED}</p>}
          {actionError && (
            <p role="alert" className="text-sm text-destructive">
              {actionError}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={confirmDelete}>
              {remove.isPending ? "Borrando…" : "Borrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
