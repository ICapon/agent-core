import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { renderWithClient } from "@/test/query-wrapper";
import { InviteAccept } from "./invite-accept";

const api = vi.hoisted(() => ({ invitations: { previewInvitation: vi.fn(), acceptInvitation: vi.fn() } }));
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));
const render = (ui: React.ReactElement) => renderWithClient(ui);
const ok = <T,>(data: T) => ({ data });

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useParams: () => ({ token: "tok 1/x" }), useRouter: () => ({ replace }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const auth = vi.hoisted(() => ({ value: { status: "authenticated", user: { email: "yo@x.com" }, logout: vi.fn() } as Record<string, unknown> }));
vi.mock("@/lib/auth/auth-context", () => ({ useAuth: () => auth.value }));

const PREVIEW = { organization_name: "Grupo Sabor", role: "approver", expires_at: "2026-12-03T10:00:00Z" } as const;

describe("InviteAccept", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    replace.mockReset();
    toast.error.mockReset();
    auth.value = { status: "authenticated", user: { email: "yo@x.com" }, logout: vi.fn().mockResolvedValue(undefined) };
  });

  it("token invalido/vencido/revocado: mensaje unico", async () => {
    api.invitations.previewInvitation.mockRejectedValue(new ApiError(404, "Invitacion no encontrada"));
    render(<InviteAccept />);
    await screen.findByText("Invitación no válida");
  });

  it("sin sesion: ofrece login y registro conservando el token en ?next=", async () => {
    auth.value = { status: "unauthenticated", user: null, logout: vi.fn() };
    api.invitations.previewInvitation.mockResolvedValue(ok(PREVIEW));
    render(<InviteAccept />);
    await screen.findByText("Te invitaron a Grupo Sabor");
    const next = encodeURIComponent("/invite/tok 1/x");
    expect(screen.getByText("Iniciar sesión").closest("a")?.getAttribute("href")).toBe(`/login?next=${next}`);
    expect(screen.getByText("Crear cuenta").closest("a")?.getAttribute("href")).toBe(`/register?next=${next}`);
  });

  it("con sesion: acepta y va al equipo de la organizacion", async () => {
    api.invitations.previewInvitation.mockResolvedValue(ok(PREVIEW));
    const accept = api.invitations.acceptInvitation.mockResolvedValue(ok({ id: "o9", name: "Grupo Sabor" }));
    render(<InviteAccept />);
    await userEvent.click(await screen.findByText("Aceptar invitación"));
    expect(accept).toHaveBeenCalledWith({ token: "tok 1/x" });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app/organizations/o9/team"));
  });

  it("403 (email distinto): explica y permite cambiar de cuenta volviendo a la invitacion", async () => {
    api.invitations.previewInvitation.mockResolvedValue(ok(PREVIEW));
    api.invitations.acceptInvitation.mockRejectedValue(new ApiError(403, "Esta invitacion es para otra cuenta"));
    render(<InviteAccept />);
    await userEvent.click(await screen.findByText("Aceptar invitación"));
    await screen.findByText(/es para otra cuenta/);
    await userEvent.click(screen.getByText("Cambiar de cuenta"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/invite/tok 1/x")}&session=expired`));
  });

  it("410 vencida al aceptar: pasa a invalida; 409 ya miembro: va a /app", async () => {
    api.invitations.previewInvitation.mockResolvedValue(ok(PREVIEW));
    const accept = api.invitations.acceptInvitation.mockRejectedValueOnce(new ApiError(409, "Ya eres miembro de este cliente"));
    render(<InviteAccept />);
    await userEvent.click(await screen.findByText("Aceptar invitación"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
    accept.mockRejectedValueOnce(new ApiError(410, "La invitacion expiro"));
    await userEvent.click(screen.getByText("Aceptar invitación"));
    await screen.findByText("Invitación no válida");
  });
});
