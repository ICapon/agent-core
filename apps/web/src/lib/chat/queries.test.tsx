import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryWrapper } from "@/test/query-wrapper";
import { useConversationHistory, useConversations } from "./queries";

const api = { conversations: { listConversations: vi.fn() }, messages: { listConversationMessages: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

beforeEach(() => vi.clearAllMocks());

describe("hooks de conversaciones", () => {
  it("useConversations filtra por restaurant_id", async () => {
    api.conversations.listConversations.mockResolvedValue({ data: { items: [{ id: "c1" }], next_cursor: "n1" } });
    const { result } = renderHook(() => useConversations("r1"), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data?.pages[0]).toEqual({ items: [{ id: "c1" }], next_cursor: "n1" }));
    expect(api.conversations.listConversations).toHaveBeenCalledWith({ restaurantId: "r1", limit: 20, cursor: undefined });
    expect(result.current.hasNextPage).toBe(true);
  });

  it("useConversations no consulta sin restaurante", () => {
    const { result } = renderHook(() => useConversations(null), { wrapper: queryWrapper() });
    expect(result.current.fetchStatus).toBe("idle");
    expect(api.conversations.listConversations).not.toHaveBeenCalled();
  });

  it("useConversationHistory no consulta sin id y ordena del mas antiguo al mas nuevo", async () => {
    const idle = renderHook(() => useConversationHistory(undefined), { wrapper: queryWrapper() });
    expect(idle.result.current.fetchStatus).toBe("idle");
    expect(api.messages.listConversationMessages).not.toHaveBeenCalled();

    const msg = (id: string, text: string) => ({ id, role: "user", content: [{ type: "text", text }], status: "complete" });
    api.messages.listConversationMessages.mockResolvedValue({ data: { items: [msg("2", "b"), msg("1", "a")] } });
    const { result } = renderHook(() => useConversationHistory("c1"), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data?.map((m) => m.text)).toEqual(["a", "b"]));
  });
});
