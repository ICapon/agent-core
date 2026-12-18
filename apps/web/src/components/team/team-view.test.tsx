import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import type { Role } from "@/lib/team/permissions";
import type { Invitation, Member, Organization } from "@/lib/team/types";
import { renderWithClient } from "@/test/query-wrapper";
import { TeamView } from "./team-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "o1" }), useRouter: () => ({ push }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const api = vi.hoisted(() => ({
  organizations: { listOrganizations: vi.fn() },
  members: { listMembers: vi.fn(), changeMemberRole: vi.fn(), removeMember: vi.fn() },
  invitations: { listInvitations: vi.fn(), createInvitation: vi.fn(), revokeInvitation: vi.fn() },
}));
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));
const render = (ui: React.ReactElement) => renderWithClient(ui);
const ok = <T,>(data: T) => ({ data });

const member = (over: Record<string, unknown>): Member => ({
  user_id: "u", name: "Nombre", email: "x@x.com", role: "viewer", is_self: false, joined_at: "2026-11-25T10:00:00Z", ...over,
}) as Member;
const MEMBERS: Member[] = [
  member({ user_id: "me", name: "Yo", email: "yo@x.com", role: "owner", is_self: true }),
  member({ user_id: "adm", name: "Ada", email: "ada@x.com", role: "admin" }),
  member({ user_id: "vw", name: "Vero", email: "vero@x.com", role: "viewer" }),
];
const INVITATION: Invitation = { id: "i1", email: "pend@x.com", role: "viewer", status: "pending", invited_by: "me", expires_at: "2026-12-03T10:00:00Z", created_at: "2026-11-26T10:00:00Z" } as unknown as Invitation;

function setup(role: Role, members: Member[] = MEMBERS) {
  api.organizations.listOrganizations.mockResolvedValue(ok([{ id: "o1", name: "Grupo Sabor", role }] as unknown as Organization[]));
  api.members.listMembers.mockResolvedValue(ok(members));
  api.invitations.listInvitations.mockResolvedValue(ok({ items: [INVITATION] }));
}

describe("TeamView", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    push.mockReset();
    toast.error.mockReset();
  });

  it("owner: edita roles de otros (con owner disponible), no el propio; quita a otros", async () => {
    setup("owner");
    const change = api.members.changeMemberRole.mockResolvedValue(ok(member({ user_id: "vw", name: "Vero", email: "vero@x.com", role: "approver" })));
    const remove = api.members.removeMember.mockResolvedValue(ok(undefined));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<TeamView />);
    await screen.findByText("Vero");
    expect(screen.queryByLabelText("Rol de Yo")).toBeNull();
    const sel = screen.getByLabelText("Rol de Vero") as HTMLSelectElement;
    expect(within(sel).getByText("Propietario")).toBeTruthy();
    await userEvent.selectOptions(sel, "approver");
    expect(change).toHaveBeenCalledWith({ organizationId: "o1", userId: "vw", updateMemberRoleDto: { role: "approver" } });
    // tras quitar, la lista se refresca desde el servidor
    api.members.listMembers.mockResolvedValue(ok(MEMBERS.filter((m) => m.user_id !== "vw")));
    await userEvent.click(screen.getByLabelText("Quitar a Vero"));
    expect(remove).toHaveBeenCalledWith({ organizationId: "o1", userId: "vw" });
    await waitFor(() => expect(screen.queryByText("Vero")).toBeNull());
  });

  it("admin: no edita ni quita owners/admins; solo gestiona roles bajos; no ofrece admin ni owner", async () => {
    setup("admin", [
      member({ user_id: "ow", name: "Dueño", role: "owner" }),
      member({ user_id: "me", name: "Yo", role: "admin", is_self: true }),
      member({ user_id: "vw", name: "Vero", role: "viewer" }),
    ]);
    render(<TeamView />);
    await screen.findByText("Vero");
    expect(screen.queryByLabelText("Rol de Dueño")).toBeNull();
    expect(screen.queryByLabelText("Quitar a Dueño")).toBeNull();
    const roles = within(screen.getByLabelText("Rol de Vero")).getAllByRole("option").map((o) => o.textContent);
    expect(roles).toEqual(["Aprobador", "Proponente", "Solo lectura"]);
    const inviteRoles = within(screen.getByLabelText("Rol de la invitación")).getAllByRole("option").map((o) => o.textContent);
    expect(inviteRoles).not.toContain("Administrador");
  });

  it("viewer/approver/proposer: solo lectura, sin formulario ni invitaciones, pero puede salir", async () => {
    setup("viewer", [member({ user_id: "me", name: "Yo", role: "viewer", is_self: true }), member({ user_id: "ow", name: "Dueño", role: "owner" })]);
    render(<TeamView />);
    await screen.findByText("Dueño");
    expect(api.invitations.listInvitations).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Email del invitado")).toBeNull();
    expect(screen.queryByLabelText("Quitar a Dueño")).toBeNull();
    expect(screen.queryByText("Invitaciones pendientes")).toBeNull();
    expect(screen.getByLabelText("Salir de la organización")).toBeTruthy();
  });

  it("salir: confirma, llama al API y vuelve a /app; el 409 del ultimo owner se muestra y no navega", async () => {
    setup("owner", [member({ user_id: "me", name: "Yo", role: "owner", is_self: true })]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const remove = api.members.removeMember
      .mockRejectedValueOnce(new ApiError(409, "La organizacion debe conservar al menos un owner"))
      .mockResolvedValueOnce(ok(undefined));
    render(<TeamView />);
    await userEvent.click(await screen.findByLabelText("Salir de la organización"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("La organizacion debe conservar al menos un owner"));
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText("Salir de la organización"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("error del servidor al cambiar rol: muestra el mensaje y recarga el estado real", async () => {
    setup("owner");
    api.members.changeMemberRole.mockRejectedValue(new ApiError(403, "No tienes permiso para asignar ese rol a este miembro"));
    render(<TeamView />);
    await userEvent.selectOptions(await screen.findByLabelText("Rol de Vero"), "admin");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No tienes permiso para asignar ese rol a este miembro"));
    await waitFor(() => expect(api.members.listMembers).toHaveBeenCalledTimes(2));
  });

  it("invitar: muestra el enlace (con el origen de la web) una sola vez y lo copia; lista y revoca pendientes", async () => {
    setup("owner");
    const create = api.invitations.createInvitation.mockResolvedValue(ok({ ...INVITATION, id: "i2", email: "nueva@x.com", token: "tok123", invite_url: "http://otro/invite/tok123" }));
    const revoke = api.invitations.revokeInvitation.mockResolvedValue(ok(undefined));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<TeamView />);
    await screen.findByText("pend@x.com");
    await userEvent.type(screen.getByLabelText("Email del invitado"), "nueva@x.com");
    await userEvent.selectOptions(screen.getByLabelText("Rol de la invitación"), "approver");
    await userEvent.click(screen.getByRole("button", { name: "Invitar" }));
    expect(create).toHaveBeenCalledWith({ organizationId: "o1", createInvitationDto: { email: "nueva@x.com", role: "approver" } });
    const link = (await screen.findByLabelText("Enlace de invitación")) as HTMLInputElement;
    expect(link.value).toBe(`${window.location.origin}/invite/tok123`);
    await userEvent.click(screen.getByText("Copiar enlace"));
    expect(writeText).toHaveBeenCalledWith(link.value);
    api.invitations.listInvitations.mockResolvedValue(ok({ items: [] }));
    await userEvent.click(screen.getByLabelText("Revocar invitación a pend@x.com"));
    expect(revoke).toHaveBeenCalledWith({ organizationId: "o1", invitationId: "i1" });
    await waitFor(() => expect(screen.queryByText("pend@x.com")).toBeNull());
  });

  it("cliente inexistente: mensaje sin romper", async () => {
    api.organizations.listOrganizations.mockResolvedValue(ok([]));
    render(<TeamView />);
    await screen.findByText("Cliente no encontrado.");
  });
});

describe("TeamView: errores de carga", () => {
  it("si fallan los clientes muestra el error y avisa", async () => {
    api.organizations.listOrganizations.mockRejectedValue(new ApiError(500, "boom"));
    render(<TeamView />);
    await screen.findByText("No se pudo cargar el equipo.");
    expect(toast.error).toHaveBeenCalledWith("boom");
  });

  it("owner: tablas de miembros y de invitaciones con sus columnas", async () => {
    setup("owner");
    render(<TeamView />);
    const members = within(await screen.findByTestId("members-table"));
    for (const h of ["Miembro", "Rol", "Se unió"]) expect(members.getByRole("columnheader", { name: h })).toBeTruthy();
    const row = members.getByText("Vero").closest("tr")!;
    expect(within(row).getByText("vero@x.com")).toBeTruthy();
    expect(within(row).getByLabelText("Rol de Vero")).toBeTruthy();
    expect(within(row).getByText(/2026/)).toBeTruthy();
    const invs = within(await screen.findByTestId("invitations-table"));
    for (const h of ["Email", "Rol", "Vence"]) expect(invs.getByRole("columnheader", { name: h })).toBeTruthy();
    expect(within(invs.getByText("pend@x.com").closest("tr")!).getByText("Solo lectura")).toBeTruthy();
  });
});
