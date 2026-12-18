import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestQueryClient, queryWrapper } from "@/test/query-wrapper";
import { telegramKeys, useCreateTelegramLinkToken, useDeleteTelegramLink, useTelegramLink } from "./queries";

const api = { integrations: { getTelegramLink: vi.fn(), createTelegramLinkToken: vi.fn(), deleteTelegramLink: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

beforeEach(() => vi.clearAllMocks());

describe("hooks de Telegram", () => {
  it("useTelegramLink lee el vinculo", async () => {
    api.integrations.getTelegramLink.mockResolvedValue({ data: { linked: false } });
    const { result } = renderHook(() => useTelegramLink(), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data).toEqual({ linked: false }));
  });

  it("con polling vuelve a consultar hasta que queda vinculado", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.integrations.getTelegramLink
      .mockResolvedValueOnce({ data: { linked: false } })
      .mockResolvedValue({ data: { linked: true } });
    const { result } = renderHook(() => useTelegramLink(true), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data?.linked).toBe(false));
    await act(() => vi.advanceTimersByTimeAsync(3100));
    await waitFor(() => expect(result.current.data?.linked).toBe(true));
    vi.useRealTimers();
  });

  it("crear token envia restaurant_id opcional e invalida el vinculo", async () => {
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    api.integrations.createTelegramLinkToken.mockResolvedValue({ data: { deep_link: "https://t.me/b?start=x", expires_at: "2030-01-01T00:00:00Z" } });
    const { result } = renderHook(() => useCreateTelegramLinkToken(), { wrapper: queryWrapper(client) });
    await act(() => result.current.mutateAsync("r1"));
    expect(api.integrations.createTelegramLinkToken).toHaveBeenCalledWith({ createTelegramLinkTokenDto: { restaurant_id: "r1" } });
    await act(() => result.current.mutateAsync(undefined));
    expect(api.integrations.createTelegramLinkToken).toHaveBeenLastCalledWith({ createTelegramLinkTokenDto: undefined });
    expect(spy).toHaveBeenCalledWith({ queryKey: telegramKeys.link() });
  });

  it("desvincular llama a la API e invalida", async () => {
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    api.integrations.deleteTelegramLink.mockResolvedValue({});
    const { result } = renderHook(() => useDeleteTelegramLink(), { wrapper: queryWrapper(client) });
    await act(() => result.current.mutateAsync());
    expect(api.integrations.deleteTelegramLink).toHaveBeenCalled();
    expect(spy).toHaveBeenCalledWith({ queryKey: telegramKeys.link() });
  });
});
