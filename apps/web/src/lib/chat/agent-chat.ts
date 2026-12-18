/**
 * Chat SSE con el agente (FastAPI, /api/agent/v1/chat). Va por `fetch` manual (axios no hace streaming en el
 * navegador); el historial/lista de conversaciones pasa por los hooks de `./queries` (`ConversationsApi`).
 */
import { getAgentBaseUrl } from "@/lib/http/client";
import type { ChatMessage, MessageOut, MessagePart, StreamEvent } from "./types";

export type { ChatMessage, MessagePart, StreamEvent } from "./types";

/** Partes tipadas de un mensaje persistido; descarta las desconocidas (p. ej. attachment) sin romper. */
export function partsOf(m: Pick<MessageOut, "content">): MessagePart[] {
  // El generador tipa la union de partes con enums que colapsan a `never`; se lee como forma minima.
  const known = new Set(["text", "tool_call", "tool_result", "proposal_ref"]);
  return (m.content as { type?: string }[]).filter((p) => p && known.has(p.type ?? "")) as unknown as MessagePart[];
}

export function textOf(m: Pick<MessageOut, "content">): string {
  return partsOf(m)
    .map((p) => (p.type === "text" && typeof p.text === "string" ? p.text : ""))
    .join("");
}

/** MessageOut -> ChatMessage; la API devuelve del mas nuevo al mas antiguo. */
export function toChatMessages(items: MessageOut[]): ChatMessage[] {
  return [...items].reverse().map((m) => ({ id: m.id, role: m.role, text: textOf(m), status: m.status, parts: partsOf(m) }));
}

/** Aplica un evento del stream al mensaje del asistente en curso (puro). meta/title/done/error los maneja la vista. */
export function applyStreamEvent(m: ChatMessage, ev: StreamEvent): ChatMessage {
  switch (ev.event) {
    case "delta": {
      const last = m.parts[m.parts.length - 1];
      const parts: MessagePart[] =
        last?.type === "text"
          ? [...m.parts.slice(0, -1), { type: "text", text: last.text + ev.data.text }]
          : [...m.parts, { type: "text", text: ev.data.text }];
      return { ...m, text: m.text + ev.data.text, parts };
    }
    case "tool_call":
      return { ...m, parts: [...m.parts, { type: "tool_call", id: ev.data.id, name: ev.data.name, args: ev.data.args }] };
    case "tool_result":
      return {
        ...m,
        parts: [
          ...m.parts,
          { type: "tool_result", id: ev.data.id, name: ev.data.name, ok: ev.data.ok, summary: ev.data.summary, ref: ev.data.ref },
        ],
      };
    case "interrupt":
      return { ...m, parts: [...m.parts, { type: "proposal_ref", proposal_id: ev.data.proposal_id, kind: ev.data.kind }] };
    case "usage":
      return { ...m, usage: ev.data };
    default:
      return m;
  }
}

/** Parsea frames SSE (`event: x\ndata: {json}\n\n`) de un ReadableStream. */
export async function* parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (block: string): StreamEvent | null => {
    let event = "";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    return event && data ? ({ event, data: JSON.parse(data) } as StreamEvent) : null;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const ev = parse(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
        if (ev) yield ev;
      }
      if (done) break;
    }
    const tail = buffer.trim() ? parse(buffer) : null;
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}

/** Mensajes claros por status HTTP del chat (404/409/502/503 salen del backend con restaurant_id). */
export function chatErrorMessage(status: number, detail?: string): string {
  switch (status) {
    case 401:
      return "Sesión expirada";
    case 404:
      return "El restaurante o la conversación no existe o no te pertenece";
    case 409:
      // 409 tiene dos causas: turno en curso (conversation_busy) o conversacion de otro restaurante; se distinguen por el detail.
      if (detail && /turno en curso/i.test(detail)) return "Hay un turno en curso en esta conversación, espera a que termine.";
      return "Esta conversación pertenece a otro restaurante. Inicia una conversación nueva para el restaurante activo.";
    case 502:
      return "No se pudo verificar el restaurante: el servicio de negocio no responde. Inténtalo de nuevo en unos minutos.";
    case 503:
      return "El servicio de negocio no está disponible por ahora. Inténtalo más tarde.";
    default:
      return "El agente no respondió";
  }
}

/** `detail` del cuerpo de error del backend (ErrorOut), o undefined si no hay cuerpo JSON legible. */
async function errorDetail(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    return typeof body.detail === "string" ? body.detail : undefined;
  } catch {
    return undefined;
  }
}

export type SendOptions = { conversationId?: string; restaurantId?: string | null };

/** Envia un mensaje y emite los eventos SSE del turno. */
export async function* sendMessage(message: string, { conversationId, restaurantId }: SendOptions = {}): AsyncGenerator<StreamEvent> {
  const response = await fetch(`${getAgentBaseUrl()}/api/agent/v1/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ message, conversation_id: conversationId ?? null, restaurant_id: restaurantId ?? null }),
  });
  if (!response.ok || !response.body) throw new Error(chatErrorMessage(response.status, await errorDetail(response)));
  yield* parseSse(response.body);
}
