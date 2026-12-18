import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { organizationKeys } from "@/lib/organizations/queries";
import { createTestQueryClient, queryWrapper } from "@/test/query-wrapper";
import { teamKeys, useAcceptInvitation, useChangeMemberRole, useInvitations, useMembers } from "./queries";

const api = vi.hoisted(() => ({
  members: { listMembers: vi.fn(), changeMemberRole: vi.fn() },
  invitations: { listInvitations: vi.fn(), acceptInvitation: vi.fn() },
}));
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

beforeEach(() => vi.clearAllMocks());

describe("hooks de equipo", () => {
  it("useMembers / useInvitations leen de las *Api (invitaciones: data.items) y respetan enabled", async () => {
    api.members.listMembers.mockResolvedValue({ data: [{ user_id: "u1" }] });
    api.invitations.listInvitations.mockResolvedValue({ data: { items: [{ id: "i1" }] } });
    const wrapper = queryWrapper();
    const m = renderHook(() => useMembers("o1"), { wrapper });
    const i = renderHook(() => useInvitations("o1"), { wrapper });
    renderHook(() => useInvitations("o2", false), { wrapper });
    await waitFor(() => expect(m.result.current.data).toEqual([{ user_id: "u1" }]));
    await waitFor(() => expect(i.result.current.data).toEqual([{ id: "i1" }]));
    expect(api.invitations.listInvitations).toHaveBeenCalledTimes(1);
    expect(api.invitations.listInvitations).toHaveBeenCalledWith({ organizationId: "o1" });
  });

  it("cambiar rol invalida los miembros de esa organizacion", async () => {
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    api.members.changeMemberRole.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useChangeMemberRole("o1"), { wrapper: queryWrapper(client) });
    await act(() => result.current.mutateAsync({ userId: "u1", role: "admin" }));
    expect(api.members.changeMemberRole).toHaveBeenCalledWith({ organizationId: "o1", userId: "u1", updateMemberRoleDto: { role: "admin" } });
    expect(spy).toHaveBeenCalledWith({ queryKey: teamKeys.members("o1") });
  });

  it("aceptar una invitacion invalida clientes y equipo", async () => {
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    api.invitations.acceptInvitation.mockResolvedValue({ data: { id: "o9" } });
    const { result } = renderHook(() => useAcceptInvitation(), { wrapper: queryWrapper(client) });
    await act(() => result.current.mutateAsync("tok"));
    expect(api.invitations.acceptInvitation).toHaveBeenCalledWith({ token: "tok" });
    expect(spy).toHaveBeenCalledWith({ queryKey: organizationKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: teamKeys.all });
  });
});
