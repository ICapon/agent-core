"use client";

import { Check, ChevronRight, Loader2, TriangleAlert, Wrench } from "lucide-react";
import { useId, useState } from "react";
import type { MessagePart } from "@/lib/chat/agent-chat";

type Call = Extract<MessagePart, { type: "tool_call" }>;
export type ToolResult = Extract<MessagePart, { type: "tool_result" }>;

const TOOL_LABELS: Record<string, string> = {
  explain_capabilities: "Revisando qué puedo hacer",
  forget_rule: "Olvidando una memoria",
  get_branch: "Consultando la sucursal",
  get_current_context: "Leyendo el contexto actual",
  get_menu: "Consultando el menú",
  get_restaurant: "Consultando el restaurante",
  list_clients: "Listando clientes",
  list_platform_connections: "Revisando conexiones con plataformas",
  list_restaurants: "Listando restaurantes",
  list_rules: "Revisando memorias guardadas",
  recall_rules: "Buscando en memorias",
  propose_closure: "Preparando un cierre temporal",
  propose_holiday_hours: "Preparando un horario especial",
  propose_facebook_post: "Preparando un post de Facebook",
};

function friendlyName(name: string): string {
  return TOOL_LABELS[name] ?? name.replace(/_/g, " ");
}

/** Tool call del agente: una línea compacta; el resultado completo y los argumentos van colapsados. */
export function ToolCard({ call, result, running = false }: { call?: Call; result?: ToolResult; running?: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const name = call?.name ?? result?.name ?? "herramienta";
  const state = result ? (result.ok ? "ok" : "error") : running ? "running" : "pending";
  const label = { ok: "Completada", error: "Falló", running: "Ejecutando…", pending: "Sin resultado" }[state];
  const hasArgs = !!call && Object.keys(call.args).length > 0;
  const hasDetails = !!result || hasArgs;
  const isError = state === "error";
  return (
    <div data-testid="tool-card" data-state={state} role="group" aria-label={`Herramienta ${name}: ${label}`} className="max-w-full rounded-xl border border-line bg-surface/40 text-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Ocultar detalles" : "Ver detalles"}
        disabled={!hasDetails}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left disabled:cursor-default"
      >
        <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${isError ? "bg-destructive/15 text-destructive" : "bg-accent/15 text-accent"}`}>
          {state === "ok" && <Check className="size-3" aria-hidden />}
          {isError && <TriangleAlert className="size-3" aria-hidden />}
          {state === "running" && <Loader2 className="size-3 animate-spin" aria-hidden />}
          {state === "pending" && <Wrench className="size-3" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{friendlyName(name)}</span>
          {state === "running" && <span className="ml-2 text-xs text-muted">{label}</span>}
          {isError && <span className="ml-2 text-xs text-destructive">{label}</span>}
        </span>
        {hasDetails && <ChevronRight className={`size-4 shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />}
      </button>
      {isError && result && (
        <p data-testid="tool-result-summary-error" role="alert" className="px-3 pb-2 text-xs text-destructive">
          {result.summary}
        </p>
      )}
      <div id={panelId} hidden={!open} className="space-y-2 border-t border-line px-3 py-2">
        {result && (
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">Resultado</p>
            <p data-testid="tool-result-summary" className="line-clamp-6 whitespace-pre-wrap break-words text-xs text-muted">
              {result.summary}
            </p>
          </div>
        )}
        {hasArgs && (
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">Argumentos</p>
            <pre data-testid="tool-args" className="max-h-40 overflow-auto rounded-lg bg-bg p-2 text-xs">
              {JSON.stringify(call!.args, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
