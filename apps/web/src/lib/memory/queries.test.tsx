import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { queryWrapper } from "@/test/query-wrapper";
import { memoryErrorMessage, useCreateMemory, useDeleteMemory, useMemories, useUpdateMemory } from "./queries";

const api = { memories: { listMemories: vi.fn(), createMemory: vi.fn(), updateMemory: vi.fn(), deleteMemory: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

beforeEach(() => vi.clearAllMocks());

describe("hooks de memoria", () => {
  it("useMemories pasa filtros y pagina por cursor", async () => {
    api.memories.listMemories
      .mockResolvedValueOnce({ data: { items: [{ id: "m1" }], next_cursor: "c2" } })
      .mockResolvedValueOnce({ data: { items: [{ id: "m2" }], next_cursor: null } });
    const { result } = renderHook(() => useMemories({ restaurantId: "r1", kind: "rule" }), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));
    expect(api.memories.listMemories).toHaveBeenCalledWith({ restaurantId: "r1", includeTenant: true, kind: "rule", cursor: null });
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(api.memories.listMemories).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "c2" }));
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
  });

  it("useMemories sin restaurante no envia includeTenant y puede deshabilitarse", async () => {
    api.memories.listMemories.mockResolvedValue({ data: { items: [], next_cursor: null } });
    const { result } = renderHook(() => useMemories({}), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.memories.listMemories).toHaveBeenCalledWith({ restaurantId: undefined, includeTenant: undefined, kind: undefined, cursor: null });
    const off = renderHook(() => useMemories({}, false), { wrapper: queryWrapper() });
    expect(off.result.current.fetchStatus).toBe("idle");
  });

  it("create, update y delete llaman al API", async () => {
    api.memories.createMemory.mockResolvedValue({ data: { id: "m1" } });
    api.memories.updateMemory.mockResolvedValue({ data: { id: "m1" } });
    api.memories.deleteMemory.mockResolvedValue({});
    const w = queryWrapper();
    const c = renderHook(() => useCreateMemory(), { wrapper: w });
    await act(async () => void (await c.result.current.mutateAsync({ content: "a", kind: "rule", restaurant_id: null })));
    expect(api.memories.createMemory).toHaveBeenCalledWith({ memoryCreate: { content: "a", kind: "rule", restaurant_id: null } });
    const u = renderHook(() => useUpdateMemory(), { wrapper: w });
    await act(async () => void (await u.result.current.mutateAsync({ id: "m1", patch: { content: "b" } })));
    expect(api.memories.updateMemory).toHaveBeenCalledWith({ memoryId: "m1", memoryPatch: { content: "b" } });
    const d = renderHook(() => useDeleteMemory(), { wrapper: w });
    await act(async () => void (await d.result.current.mutateAsync("m1")));
    expect(api.memories.deleteMemory).toHaveBeenCalledWith({ memoryId: "m1" });
  });

  it("memoryErrorMessage traduce los errores del API", () => {
    expect(memoryErrorMessage(new ApiError(404, "x"))).toMatch(/ya no existe/);
    expect(memoryErrorMessage(new ApiError(409, "Ya existe una memoria con ese contenido en este alcance"))).toMatch(/Ya existe/);
    expect(memoryErrorMessage(new ApiError(422, "Value error, La memoria no debe contener datos personales"))).toBe("La memoria no debe contener datos personales");
    expect(memoryErrorMessage(new Error("x"))).toMatch(/Inténtalo/);
  });
});
