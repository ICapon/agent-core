import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSse, sendMessage, toChatMessages, type StreamEvent } from "./agent-chat";

const enc = new TextEncoder();
const streamOf = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((s) => c.enqueue(enc.encode(s)));
      c.close();
    },
  });
const collect = async (it: AsyncGenerator<StreamEvent>) => {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
};

afterEach(() => vi.unstubAllGlobals());

describe("parseSse", () => {
  it("reensambla frames partidos entre chunks", async () => {
    const events = await collect(
      parseSse(streamOf(['event: delta\ndata: {"te', 'xt": "Hola"}\n\nevent: done\n', 'data: {"message_id": "m", "seq": 2, "conversation_id": "c"}\n\n'])),
    );
    expect(events.map((e) => e.event)).toEqual(["delta", "done"]);
    expect(events[0]).toEqual({ event: "delta", data: { text: "Hola" } });
  });
});

describe("sendMessage / toChatMessages", () => {
  it("POST /api/agent/v1/chat y emite los eventos del stream", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(streamOf(['event: meta\ndata: {"conversation_id": "c1", "user_message_id": "u", "user_seq": 1}\n\n', 'event: delta\ndata: {"text": "ok"}\n\n']), {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const events = await collect(sendMessage("hola", { conversationId: "c1", restaurantId: "r1" }));
    expect(events.map((e) => e.event)).toEqual(["meta", "delta"]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/api/agent/v1/chat");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({ message: "hola", conversation_id: "c1", restaurant_id: "r1" });
  });

  it("falla con mensaje claro ante 401", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "No autenticado" }), { status: 401, headers: { "content-type": "application/json" } })));
    await expect(collect(sendMessage("hola"))).rejects.toThrow("Sesión expirada");
  });

  it.each([
    [404, "no existe o no te pertenece"],
    [409, "otro restaurante"],
    [502, "no responde"],
    [503, "no está disponible"],
    [500, "El agente no respondió"],
  ])("mapea el status %i a un mensaje claro", async (status, text) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
    await expect(collect(sendMessage("hola", { restaurantId: "r1" }))).rejects.toThrow(text);
  });

  it("409 por turno en curso (conversation_busy) no dice que sea de otro restaurante", async () => {
    const detail = "La conversacion tiene un turno en curso; espera a que termine e intenta de nuevo";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { status: 409, headers: { "content-type": "application/json" } })));
    await expect(collect(sendMessage("hola", { conversationId: "c1" }))).rejects.toThrow("Hay un turno en curso en esta conversación, espera a que termine.");
  });

  it("409 de otro restaurante conserva su mensaje", async () => {
    const detail = "La conversacion pertenece a otro restaurante; inicia una conversacion nueva";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { status: 409, headers: { "content-type": "application/json" } })));
    await expect(collect(sendMessage("hola", { conversationId: "c1", restaurantId: "r1" }))).rejects.toThrow("otro restaurante");
  });

  it("toChatMessages devuelve del mas antiguo al mas nuevo", () => {
    const items = [
      { id: "2", seq: 2, role: "assistant", content: [{ type: "text", text: "b" }], status: "complete", created_at: "" },
      { id: "1", seq: 1, role: "user", content: [{ type: "text", text: "a" }], status: "complete", created_at: "" },
    ];
    expect(toChatMessages(items as never).map((m) => m.text)).toEqual(["a", "b"]);
  });
});
