import { describe, expect, it } from "vitest";
import { applyStreamEvent, toChatMessages, type StreamEvent } from "./agent-chat";

describe("applyStreamEvent / partes tipadas", () => {
  const base = { id: "a", role: "assistant" as const, text: "", status: "streaming", parts: [] };
  it("acumula texto, tool_call, tool_result, interrupt y usage en orden", () => {
    const evs: StreamEvent[] = [
      { event: "delta", data: { text: "Voy " } },
      { event: "delta", data: { text: "a revisar." } },
      { event: "tool_call", data: { type: "tool_call", id: "t1", name: "list_rules", args: { a: 1 } } as never },
      { event: "tool_result", data: { type: "tool_result", id: "t1", name: "list_rules", ok: true, summary: "12 reglas", ref: null } as never },
      { event: "interrupt", data: { proposal_id: "p1", kind: "price_change" } },
      { event: "usage", data: { model: "m", input_tokens: 1, output_tokens: 2, latency_ms: 3 } },
      { event: "title", data: { conversation_id: "c", title: "T" } },
    ];
    const m = evs.reduce(applyStreamEvent, base);
    expect(m.text).toBe("Voy a revisar.");
    expect(m.parts.map((p) => p.type)).toEqual(["text", "tool_call", "tool_result", "proposal_ref"]);
    expect(m.parts[0]).toEqual({ type: "text", text: "Voy a revisar." });
    expect(m.usage?.output_tokens).toBe(2);
  });

  it("toChatMessages conserva partes conocidas y descarta las demas", () => {
    const items = [
      {
        id: "1",
        role: "assistant",
        status: "complete",
        content: [{ type: "text", text: "x" }, { type: "tool_call", id: "t", name: "n", args: {} }, { type: "attachment" }, { type: "proposal_ref", proposal_id: "p" }],
      },
    ];
    expect(toChatMessages(items as never)[0].parts.map((p) => p.type)).toEqual(["text", "tool_call", "proposal_ref"]);
  });
});
