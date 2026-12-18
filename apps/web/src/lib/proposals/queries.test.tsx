import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { createTestQueryClient, queryWrapper } from "@/test/query-wrapper";
import { proposalErrorMessage, proposalKeys, useApproveProposal, useProposals, useRejectProposal } from "./queries";

const api = { listProposals: vi.fn(), getProposal: vi.fn(), approveProposal: vi.fn(), rejectProposal: vi.fn() };
vi.mock("./api", () => ({ getProposalsApi: () => api }));

beforeEach(() => vi.clearAllMocks());

describe("hooks de propuestas", () => {
  it("useProposals filtra por conversacion/restaurante y no consulta sin alcance", async () => {
    const idle = renderHook(() => useProposals({ status: "pending" }), { wrapper: queryWrapper() });
    expect(idle.result.current.fetchStatus).toBe("idle");
    api.listProposals.mockResolvedValue({ data: { items: [{ id: "p1" }], next_cursor: null } });
    const { result } = renderHook(() => useProposals({ conversationId: "c1", status: "pending" }), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1));
    expect(api.listProposals).toHaveBeenCalledWith({ status: "pending", restaurantId: undefined, conversationId: "c1" });
  });

  it("approve llama al endpoint e invalida propuestas y conversaciones", async () => {
    api.approveProposal.mockResolvedValue({ data: { id: "p1", status: "approved" } });
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useApproveProposal(), { wrapper: queryWrapper(client) });
    await act(() => result.current.mutateAsync({ id: "p1" }));
    expect(api.approveProposal).toHaveBeenCalledWith({ proposalId: "p1", proposalDecisionIn: undefined });
    expect(spy).toHaveBeenCalledWith({ queryKey: proposalKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  });

  it("reject envia la nota", async () => {
    api.rejectProposal.mockResolvedValue({ data: { id: "p1", status: "rejected" } });
    const { result } = renderHook(() => useRejectProposal(), { wrapper: queryWrapper() });
    await act(() => result.current.mutateAsync({ id: "p1", note: "no" }));
    expect(api.rejectProposal).toHaveBeenCalledWith({ proposalId: "p1", proposalDecisionIn: { note: "no" } });
  });

  it("proposalErrorMessage distingue 404 y 409", () => {
    expect(proposalErrorMessage(new ApiError(404, "x"))).toMatch(/no existe/);
    expect(proposalErrorMessage(new ApiError(409, "x"))).toMatch(/ya fue decidida/);
    expect(proposalErrorMessage(new Error("x"))).toMatch(/Inténtalo/);
  });
});
