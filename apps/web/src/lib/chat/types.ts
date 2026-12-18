import type {
  ChatDeltaEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatInterruptEvent,
  ChatMetaEvent,
  ChatTitleEvent,
  ChatToolCallEvent,
  ChatToolResultEvent,
  ChatUsageEvent,
  MessageOut,
} from "@agent-core/agent-api-client";

export type { MessageOut };

/** Parte tipada de un mensaje (el generador colapsa la union a `never`, se declara la forma minima). */
export type MessagePart =
  | { type: "text"; text: string }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string | null; ok: boolean; summary: string; ref: string | null }
  | { type: "proposal_ref"; proposal_id: string; kind?: string | null };

export type MessageUsage = { model: string | null; input_tokens: number | null; output_tokens: number | null; latency_ms: number | null };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  /** Texto plano (concatenacion de las partes de texto). */
  text: string;
  status?: string;
  /** Partes en orden de llegada (texto, tool calls/results, propuestas). */
  parts: MessagePart[];
  usage?: MessageUsage;
};

export type StreamEvent =
  | { event: "meta"; data: ChatMetaEvent }
  | { event: "delta"; data: ChatDeltaEvent }
  | { event: "tool_call"; data: ChatToolCallEvent }
  | { event: "tool_result"; data: ChatToolResultEvent }
  | { event: "interrupt"; data: ChatInterruptEvent }
  | { event: "title"; data: ChatTitleEvent }
  | { event: "usage"; data: ChatUsageEvent }
  | { event: "done"; data: ChatDoneEvent }
  | { event: "error"; data: Partial<ChatErrorEvent> };
