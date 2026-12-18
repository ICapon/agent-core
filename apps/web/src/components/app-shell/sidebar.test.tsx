import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { SidebarContent } from "./sidebar";

let pathname = "/app/chat";
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/user-menu", () => ({ AuthActions: () => <div>usuario</div> }));

let active: { organizationId: string | null };
vi.mock("@/lib/organizations/active-organization", () => ({ useActiveOrganization: () => active }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  pathname = "/app/chat";
  active = { organizationId: "o1" };
});

describe("Sidebar", () => {
  it("marca el item activo con aria-current y usa nav Principal", async () => {
    renderWithClient(<SidebarContent />);
    const nav = await screen.findByRole("navigation", { name: "Principal" });
    expect(nav).toBeTruthy();
    expect(screen.getByRole("link", { name: "Chat" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Memoria" }).getAttribute("aria-current")).toBeNull();
  });

  it("Equipo enlaza a la organización activa; sin organización, oculto", async () => {
    const { unmount } = renderWithClient(<SidebarContent />);
    expect((await screen.findByRole("link", { name: "Equipo" })).getAttribute("href")).toBe("/app/organizations/o1/team");
    unmount();

    active = { organizationId: null };
    renderWithClient(<SidebarContent />);
    await screen.findByRole("link", { name: "Chat" });
    expect(screen.queryByRole("link", { name: "Equipo" })).toBeNull();
  });

  it("muestra las secciones base y ningún grupo extra", async () => {
    renderWithClient(<SidebarContent />);
    for (const name of ["Chat", "Memoria", "Documentos", "Imágenes", "Integraciones"]) {
      expect(await screen.findByRole("link", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("heading")).toBeNull();
  });
});

describe("Sidebar colapsada", () => {
  it("solo iconos: nombre accesible por sr-only y tooltip al enfocar", async () => {
    renderWithClient(<SidebarContent collapsed onToggleCollapse={() => {}} />);
    const chat = await screen.findByRole("link", { name: "Chat" });
    expect(chat.querySelector(".sr-only")?.textContent).toBe("Chat");
    expect(screen.queryByText("Colapsar")).toBeNull();
    chat.focus();
    expect(await screen.findByRole("tooltip")).toBeTruthy();
  });

  it("boton colapsar: aria-expanded refleja el estado y alterna", async () => {
    const toggle = vi.fn();
    const { unmount } = renderWithClient(<SidebarContent onToggleCollapse={toggle} />);
    const btn = await screen.findByRole("button", { name: "Colapsar barra lateral" });
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(btn);
    expect(toggle).toHaveBeenCalled();
    unmount();
    renderWithClient(<SidebarContent collapsed onToggleCollapse={toggle} />);
    expect((await screen.findByRole("button", { name: "Colapsar barra lateral" })).getAttribute("aria-expanded")).toBe("false");
  });

  it("sin onToggleCollapse (drawer movil) no hay boton de colapso", async () => {
    renderWithClient(<SidebarContent />);
    await screen.findByRole("link", { name: "Chat" });
    expect(screen.queryByRole("button", { name: /Colapsar/ })).toBeNull();
  });
});
