import type { ChatMessage, MessagePart } from "@/lib/chat/agent-chat";
import { Markdown } from "./markdown";
import { ProposalCard } from "./proposal-card";
import { ToolCard, type ToolResult } from "./tool-card";

export type ToolIndex = { results: Map<string, ToolResult>; calls: Set<string> };

/** Indexa resultados y calls de toda la conversacion (el result puede vivir en otro mensaje `tool`). */
export function indexTools(messages: ChatMessage[]): ToolIndex {
  const results = new Map<string, ToolResult>();
  const calls = new Set<string>();
  for (const m of messages)
    for (const p of m.parts) {
      if (p.type === "tool_result") results.set(p.id, p);
      else if (p.type === "tool_call") calls.add(p.id);
    }
  return { results, calls };
}

/** Un mensaje `tool` cuyos resultados ya se muestran junto a su call no se pinta aparte. */
export function isHiddenMessage(m: ChatMessage, index: ToolIndex): boolean {
  return m.role === "tool" && m.parts.length > 0 && m.parts.every((p) => p.type === "tool_result" && index.calls.has(p.id));
}

const bubble = "rounded-3xl rounded-bl-lg border border-line bg-surface px-5 py-3 text-[15px] leading-relaxed";

/** Partes tipadas de un mensaje del asistente: texto, tarjetas de tool y propuestas. */
export function MessageParts({ message, index }: { message: ChatMessage; index: ToolIndex }) {
  const streaming = message.status === "streaming";
  return (
    <>
      {message.parts.map((p: MessagePart, i) => {
        switch (p.type) {
          case "text":
            return p.text ? (
              <div key={i} className={bubble}>
                <Markdown>{p.text}</Markdown>
                {streaming && i === message.parts.length - 1 && (
                  <span aria-hidden className="caret ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[3px] bg-accent" />
                )}
              </div>
            ) : null;
          case "tool_call":
            return <ToolCard key={`${p.id}-${i}`} call={p} result={index.results.get(p.id)} running={streaming} />;
          case "tool_result":
            return index.calls.has(p.id) ? null : <ToolCard key={`${p.id}-${i}`} result={p} />;
          case "proposal_ref":
            return <ProposalCard key={`${p.proposal_id}-${i}`} proposalId={p.proposal_id} />;
        }
      })}
    </>
  );
}
