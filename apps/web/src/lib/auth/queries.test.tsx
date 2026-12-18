import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createFakeBackend } from "@/test/fake-backend";
import { createTestQueryClient, queryWrapper } from "@/test/query-wrapper";
import { authKeys, useLoginMutation, useLogoutMutation } from "./queries";

describe("hooks de auth", () => {
  it("login fija la sesion en cache y logout la limpia junto con el resto del cache", async () => {
    const backend = createFakeBackend();
    backend.users.set("a@b.c", { password: "pw", user: { id: "1", name: "Ana", email: "a@b.c", is_active: true, created_at: "" } });
    const client = createTestQueryClient();
    client.setQueryData(["clients", "organizations"], [{ id: "viejo" }]);
    const wrapper = queryWrapper(client);

    const login = renderHook(() => useLoginMutation(), { wrapper });
    await act(() => login.result.current.mutateAsync({ email: "a@b.c", password: "pw" }));
    expect(client.getQueryData(authKeys.me())).toMatchObject({ email: "a@b.c" });
    expect(client.getQueryData(["clients", "organizations"])).toBeUndefined();

    const logout = renderHook(() => useLogoutMutation(), { wrapper });
    await act(() => logout.result.current.mutateAsync());
    await waitFor(() => expect(client.getQueryData(authKeys.me())).toBeNull());
  });

  it("login con credenciales invalidas rechaza con ApiError 401", async () => {
    createFakeBackend();
    const { result } = renderHook(() => useLoginMutation(), { wrapper: queryWrapper() });
    await expect(act(() => result.current.mutateAsync({ email: "x@y.z", password: "no" }))).rejects.toMatchObject({
      status: 401,
      message: "Credenciales inválidas",
    });
  });
});
