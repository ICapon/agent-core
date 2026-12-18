import { renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { getApis } from "@/lib/http/client";
import { createFakeBackend } from "@/test/fake-backend";
import { queryWrapper, renderWithClient } from "@/test/query-wrapper";
import { AuthProvider, useAuth } from "./auth-context";

function Probe() {
  const { status, user, register, logout } = useAuth();
  return (
    <div>
      <p data-testid="status">{status}</p>
      <p data-testid="user">{user?.email ?? "-"}</p>
      <button onClick={() => register({ name: "Ana", email: "ana@test.com", password: "secret123" })}>register</button>
      <button onClick={() => logout().catch(() => {})}>logout</button>
    </div>
  );
}

// cada montaje usa un QueryClient nuevo: simula una recarga de pagina
const mount = () =>
  renderWithClient(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );

describe("AuthProvider", () => {
  it("useAuth lanza fuera del provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useAuth(), { wrapper: queryWrapper() })).toThrow(/AuthProvider/);
  });

  it("hidrata: loading -> unauthenticated sin sesion", async () => {
    const backend = createFakeBackend();
    mount();
    expect(screen.getByTestId("status")).toHaveTextContent("loading");
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));
    // 401 en /me -> un unico refresh (tambien 401) -> sin reintentos adicionales
    expect(backend.state.calls).toEqual(["GET /auth/me", "POST /auth/refresh"]);
  });

  it("401 en /me con refresh valido: refresca y reintenta una vez", async () => {
    const backend = createFakeBackend();
    backend.users.set("ana@test.com", {
      password: "x",
      user: { id: "1", name: "Ana", email: "ana@test.com", is_active: true, created_at: "" },
    });
    // el access token expiro pero el refresh sigue vigente
    await getApis().auth.login({ loginDto: { email: "ana@test.com", password: "x" } });
    backend.state.access = false;
    backend.state.calls.length = 0;

    mount();
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByTestId("user")).toHaveTextContent("ana@test.com");
    expect(backend.state.calls).toEqual(["GET /auth/me", "POST /auth/refresh", "GET /auth/me"]);
  });

  it("flujo: registro -> sesion activa -> recarga mantiene sesion -> logout limpia estado", async () => {
    const backend = createFakeBackend();
    const user = userEvent.setup();

    const first = mount();
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));

    await user.click(screen.getByText("register"));
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByTestId("user")).toHaveTextContent("ana@test.com");

    // "recarga": se desmonta y se vuelve a montar; las cookies simuladas persisten
    first.unmount();
    mount();
    expect(screen.getByTestId("status")).toHaveTextContent("loading");
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByTestId("user")).toHaveTextContent("ana@test.com");

    await user.click(screen.getByText("logout"));
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));
    expect(screen.getByTestId("user")).toHaveTextContent("-");
    expect(backend.state).toMatchObject({ access: false, refresh: false });
  });

  it("logout limpia el estado aunque falle la red", async () => {
    const backend = createFakeBackend();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByText("register"));
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));

    backend.state.offline = true;
    await user.click(screen.getByText("logout"));
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));
  });
});
