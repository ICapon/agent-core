"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUp, PanelLeft, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ApiError } from "@/lib/http/errors";
import { applyStreamEvent, sendMessage, type ChatMessage } from "@/lib/chat/agent-chat";
import { CopyButton } from "./copy-button";
import { ConversationList } from "./conversation-list";
import { indexTools, isHiddenMessage, MessageParts } from "./message-parts";
import { useActiveRestaurant } from "@/lib/restaurants/active-restaurant";
import { useApplyConversationTitle, useConversationHistory, useInvalidateConversations } from "@/lib/chat/queries";

const NO_MESSAGES: ChatMessage[] = [];
const CONVERSATION_PARAM = "c";
const suggestionsFor = (name: string) => [
  `Se acabó el pastor en ${name}`,
  `Sube 10% las hamburguesas de ${name} excepto en DiDi`,
  `¿Qué vendí más esta semana en ${name}?`,
];

/** Chat minimo con el agente: streaming SSE + historial (la conversacion vive en `?c=<id>`). */
function messageText(m: ChatMessage): string {
  const texts = m.parts.flatMap((p) => (p.type === "text" && p.text ? [p.text] : []));
  return texts.length ? texts.join("\n\n") : m.text;
}

export function ChatView() {
  const { restaurant, restaurantId, isLoading: restaurantLoading } = useActiveRestaurant();
  const [local, setMessages] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conversationId = useRef<string | undefined>(undefined);
  const counter = useRef(0);
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Conversacion de `?c=<id>`: el historial llega por TanStack Query.
  // Solo la conversacion con la que se abre la pagina; el DOM inicial no depende de ella (llega por la query).
  const [initialId, setInitialId] = useState<string | undefined>(() =>
    typeof window === "undefined" ? undefined : (new URLSearchParams(window.location.search).get(CONVERSATION_PARAM) ?? undefined),
  );
  useEffect(() => {
    conversationId.current = initialId;
  }, [initialId]);
  const messagesRef = useRef<ChatMessage[]>(NO_MESSAGES);
  const prevRestaurantId = useRef<string | null>(null);
  const [activeId, setActiveId] = useState<string | undefined>(initialId);
  const [listOpen, setListOpen] = useState(false);

  /** Abre una conversacion existente (`id`) o una nueva (sin `id`), actualizando `?c=`. */
  const openConversation = useCallback((id?: string) => {
    conversationId.current = id;
    setInitialId(id);
    setActiveId(id);
    setMessages(null);
    setError(null);
    setDraft("");
    setListOpen(false);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set(CONVERSATION_PARAM, id);
    else url.searchParams.delete(CONVERSATION_PARAM);
    window.history.replaceState(null, "", url);
  }, []);

  // Cambiar de restaurante con una conversacion abierta inicia una nueva (no en el primer render ni al resolverse el activo).
  useEffect(() => {
    const prev = prevRestaurantId.current;
    prevRestaurantId.current = restaurantId;
    if (prev === null || prev === restaurantId) return;
    if (!conversationId.current && messagesRef.current.length === 0) return;
    openConversation(undefined);
    toast.info("Cambiaste de restaurante: nueva conversación");
  }, [restaurantId, openConversation]);
  const history = useConversationHistory(initialId);
  const invalidateConversations = useInvalidateConversations();
  const applyTitle = useApplyConversationTitle();
  // Historial (si hay `?c=`) hasta que el usuario envia algo; despues manda el estado local.
  const messages = local ?? history.data ?? NO_MESSAGES;
  const historyError = history.error
    ? history.error instanceof ApiError && history.error.status === 404
      ? "Conversación no encontrada"
      : "No se pudo cargar el historial"
    : null;

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Autoajusta la altura del textarea y baja al ultimo mensaje
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [messages, reduce]);

  const onSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const text = draft.trim();
      if (!text || sending || !restaurantId) return;
      const assistantId = `local-${++counter.current}`;
      setDraft("");
      setError(null);
      setSending(true);
      setMessages([
        ...messages,
        { id: `${assistantId}-user`, role: "user", text, parts: [{ type: "text", text }] },
        { id: assistantId, role: "assistant", text: "", status: "streaming", parts: [] },
      ]);
      const patch = (fn: (m: ChatMessage) => ChatMessage) =>
        setMessages((all) => (all ?? []).map((m) => (m.id === assistantId ? fn(m) : m)));
      try {
        for await (const ev of sendMessage(text, { conversationId: conversationId.current, restaurantId })) {
          if (ev.event === "meta") {
            conversationId.current = ev.data.conversation_id;
            setActiveId(ev.data.conversation_id);
            const url = new URL(window.location.href);
            url.searchParams.set(CONVERSATION_PARAM, ev.data.conversation_id);
            window.history.replaceState(null, "", url);
          } else if (ev.event === "title") {
            applyTitle(ev.data.conversation_id, ev.data.title);
          } else if (ev.event === "done") {
            patch((m) => ({ ...m, status: "complete" }));
          } else if (ev.event === "error") {
            throw new Error(ev.data.detail ?? "Error del agente");
          } else {
            // delta, tool_call, tool_result, interrupt, usage
            patch((m) => applyStreamEvent(m, ev));
          }
        }
      } catch (err) {
        patch((m) => ({ ...m, status: "error" }));
        setError(err instanceof Error ? err.message : "Error del agente");
      } finally {
        setSending(false);
        invalidateConversations(conversationId.current);
      }
    },
    [draft, sending, restaurantId, messages, invalidateConversations, applyTitle],
  );

  const toolIndex = useMemo(() => indexTools(messages), [messages]);
  const visibleMessages = messages.filter((m) => !isHiddenMessage(m, toolIndex));
  // Abriendo una conversacion existente: hasta que llega el historial no se muestra la bienvenida de chat nuevo.
  const loadingHistory = !!initialId && local === null && history.isPending;
  const empty = messages.length === 0 && !loadingHistory;
  const blocked = !restaurantLoading && !restaurantId;
  const canSend = !sending && !!restaurantId && draft.trim().length > 0;
  const suggestions = restaurant ? suggestionsFor(restaurant.name) : [];

  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(60%_60%_at_50%_0%,var(--accent-glow),transparent_70%)] opacity-50" />
      <div className="relative flex w-full flex-1 gap-8">
        <aside
          data-testid="conversation-panel"
          className={`${listOpen ? "flex" : "hidden"} absolute inset-x-0 top-10 z-10 max-h-[70dvh] flex-col rounded-2xl border border-line bg-bg p-3 shadow-xl md:sticky md:top-4 md:z-auto md:flex md:max-h-[calc(100dvh-6rem)] md:w-64 md:shrink-0 md:self-start md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
        >
          <ConversationList
            restaurantId={restaurantId}
            activeId={activeId}
            disabled={sending}
            onSelect={openConversation}
            onNew={() => openConversation(undefined)}
            onDeleted={(id) => id === conversationId.current && openConversation(undefined)}
          />
        </aside>
        <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col">
        <button
          type="button"
          data-testid="conversation-toggle"
          aria-expanded={listOpen}
          onClick={() => setListOpen((o) => !o)}
          className="mb-2 flex w-fit cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-muted md:hidden"
        >
          <PanelLeft className="size-4" aria-hidden /> Conversaciones
        </button>
        {empty && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="my-auto pb-10 text-center"
          >
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
              <Sparkles className="size-6" aria-hidden />
            </span>
            {restaurantLoading ? (
              <div data-testid="chat-skeleton" aria-busy className="mx-auto mt-6 space-y-3">
                <div className="mx-auto h-8 w-64 animate-pulse rounded-lg bg-surface" />
                <div className="mx-auto h-4 w-80 max-w-full animate-pulse rounded-lg bg-surface" />
              </div>
            ) : blocked ? (
              <>
                <h1 className="h-section mt-6">Selecciona un restaurante para chatear con el agente</h1>
                <p data-testid="chat-blocked" className="mx-auto mt-3 max-w-[44ch] text-muted">
                  Usa el selector de restaurante de la barra lateral para elegir con cuál trabajar.
                </p>
              </>
            ) : (
              <>
                <h1 className="h-section mt-6">¿Qué quieres hacer hoy?</h1>
                <p className="mx-auto mt-3 max-w-[44ch] text-muted">
                  Cambia precios, pausa productos o pide un reporte. Escríbele a tu agente.
                </p>
              </>
            )}
          </motion.div>
        )}
        {loadingHistory && (
          <div data-testid="history-skeleton" aria-busy className="flex flex-1 flex-col gap-5 pb-6">
            <div className="h-10 w-40 animate-pulse self-end rounded-3xl bg-surface" />
            <div className="h-16 w-3/4 animate-pulse self-start rounded-3xl bg-surface" />
            <div className="h-10 w-52 animate-pulse self-end rounded-3xl bg-surface" />
          </div>
        )}
        <ul data-testid="chat-messages" aria-live="polite" className={`flex flex-col gap-5 ${empty ? "" : "flex-1 pb-6"}`}>
          <AnimatePresence initial={false}>
            {visibleMessages.map((m) => (
              <motion.li
                key={m.id}
                layout="position"
                initial={reduce ? false : { opacity: 0, y: 14, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                data-testid={`chat-message-${m.role}`}
                data-status={m.status}
                className={
                  m.role === "user"
                    ? "group flex max-w-[85%] flex-col items-end gap-1 self-end"
                    : "group relative flex w-full max-w-[85%] flex-col gap-2 self-start"
                }
              >
                {m.role === "user" ? (
                  <>
                    <div className="whitespace-pre-wrap rounded-3xl rounded-br-lg bg-accent px-5 py-3 text-[15px] leading-relaxed text-accent-fg shadow-[0_8px_30px_-12px_var(--accent)]">
                      {m.text}
                    </div>
                    {m.text && <CopyButton text={m.text} />}
                  </>
                ) : (
                  <>
                    <MessageParts message={m.parts.length === 0 && m.text ? { ...m, parts: [{ type: "text", text: m.text }] } : m} index={toolIndex} />
                    {m.status === "streaming" && m.parts.length === 0 && (
                      <span aria-hidden className="inline-flex h-5 items-center gap-1 self-start rounded-3xl border border-line bg-surface px-5 py-3">
                        {[0, 1, 2].map((i) => (
                          <span key={i} className="typing-dot size-1.5 rounded-full bg-muted" style={{ animationDelay: `${i * 0.15}s` }} />
                        ))}
                      </span>
                    )}
                    {m.status !== "streaming" && messageText(m) && <CopyButton text={messageText(m)} className="self-start" />}
                  </>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        {(error ?? historyError) && (
          <p role="alert" data-testid="chat-error" className="mb-3 text-sm text-destructive">
            {error ?? historyError}
          </p>
        )}
        <div ref={endRef} />
        {restaurant && (
          <p data-testid="chat-restaurant-chip" className="mx-auto mb-2 w-fit rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted">
            Trabajando en: <span className="font-medium text-fg">{restaurant.name}</span>
          </p>
        )}
        <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-bg from-70% to-transparent px-5 pb-5 pt-4 sm:-mx-8 sm:px-8">
          <form onSubmit={onSubmit} className="composer card relative flex items-end gap-3 p-3 pl-5">
            <Sparkles className="mb-2.5 size-5 shrink-0 text-accent" aria-hidden />
            <label htmlFor="chat-input" className="sr-only">Mensaje</label>
            <textarea
              id="chat-input"
              ref={inputRef}
              data-testid="chat-input"
              rows={1}
              placeholder={blocked ? "Selecciona un restaurante para chatear" : "Escríbele a tu agente…"}
              disabled={blocked || restaurantLoading}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              className="max-h-40 min-h-6 w-full resize-none bg-transparent py-2 text-base text-fg outline-none placeholder:text-muted md:text-lg"
            />
            <button
              type="submit"
              data-testid="chat-send"
              aria-label="Enviar"
              disabled={!canSend}
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-accent-fg transition-all duration-200 hover:scale-105 active:scale-95 disabled:scale-90 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ArrowUp className="size-5" />
            </button>
          </form>
          {empty && restaurant && (
            <div className="mt-4 flex flex-wrap justify-center gap-2" role="group" aria-label="Ejemplos">
              {suggestions.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setDraft(p);
                    inputRef.current?.focus();
                  }}
                  className="cursor-pointer rounded-full border border-line bg-white/[0.03] px-4 py-2 text-sm text-muted transition-colors hover:bg-white/[0.06] hover:text-fg"
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </div>
        </div>
      </div>
    </>
  );
}
