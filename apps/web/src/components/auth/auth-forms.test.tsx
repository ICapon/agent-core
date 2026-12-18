import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/lib/auth/auth-context";
import { createFakeBackend } from "@/test/fake-backend";
import { renderWithClient } from "@/test/query-wrapper";
import { LoginForm } from "./login-form";
import { RegisterForm } from "./register-form";

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/",
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m) } }));

const wrap = (ui: React.ReactNode) => renderWithClient(<AuthProvider>{ui}</AuthProvider>);

beforeEach(() => {
  replace.mockClear();
  toastError.mockClear();
  search = "";
});

describe("RegisterForm", () => {
  it("valida campos en cliente sin llamar al backend", async () => {
    const backend = createFakeBackend();
    const user = userEvent.setup();
    wrap(<RegisterForm />);
    await waitFor(() => expect(backend.adapter).toHaveBeenCalled()); // hidratacion
    backend.adapter.mockClear();

    await user.type(screen.getByLabelText("Correo"), "no-es-correo");
    await user.type(screen.getByLabelText("Contraseña"), "corta");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));

    expect(await screen.findByText("Ingresa tu nombre")).toBeInTheDocument();
    expect(screen.getByText("Correo no válido")).toBeInTheDocument();
    expect(screen.getByText("Mínimo 8 caracteres")).toBeInTheDocument();
    expect(backend.adapter).not.toHaveBeenCalled();
  });

  it("registra y redirige a la app (o a ?next= seguro)", async () => {
    createFakeBackend();
    search = "next=/app/agentes";
    const user = userEvent.setup();
    wrap(<RegisterForm />);

    await user.type(screen.getByLabelText("Nombre"), "Ana");
    await user.type(screen.getByLabelText("Correo"), "ana@test.com");
    await user.type(screen.getByLabelText("Contraseña"), "secret123");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app/agentes"));
  });

  it("ignora un next externo", async () => {
    createFakeBackend();
    search = "next=//evil.com";
    const user = userEvent.setup();
    wrap(<RegisterForm />);
    await user.type(screen.getByLabelText("Nombre"), "Ana");
    await user.type(screen.getByLabelText("Correo"), "ana@test.com");
    await user.type(screen.getByLabelText("Contraseña"), "secret123");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app/chat"));
  });

  it("muestra toast con el detail del backend en 409", async () => {
    const backend = createFakeBackend();
    backend.users.set("ana@test.com", {
      password: "x",
      user: { id: "1", name: "Ana", email: "ana@test.com", is_active: true, created_at: "" },
    });
    const user = userEvent.setup();
    wrap(<RegisterForm />);
    await user.type(screen.getByLabelText("Nombre"), "Ana");
    await user.type(screen.getByLabelText("Correo"), "ana@test.com");
    await user.type(screen.getByLabelText("Contraseña"), "secret123");
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("El correo ya está registrado"));
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("LoginForm", () => {
  it("valida campos requeridos", async () => {
    createFakeBackend();
    const user = userEvent.setup();
    wrap(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    expect(await screen.findByText("Ingresa tu correo")).toBeInTheDocument();
    expect(screen.getByText("Ingresa tu contraseña")).toBeInTheDocument();
  });

  it("toast en credenciales invalidas y redirige en login correcto", async () => {
    const backend = createFakeBackend();
    backend.users.set("ana@test.com", {
      password: "secret123",
      user: { id: "1", name: "Ana", email: "ana@test.com", is_active: true, created_at: "" },
    });
    const user = userEvent.setup();
    wrap(<LoginForm />);

    await user.type(screen.getByLabelText("Correo"), "ana@test.com");
    await user.type(screen.getByLabelText("Contraseña"), "mala");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Credenciales inválidas"));
    expect(replace).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Contraseña"));
    await user.type(screen.getByLabelText("Contraseña"), "secret123");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app/chat"));
  });
});
