import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Package } from "lucide-react";
import { renderWithClient } from "@/test/query-wrapper";
import { SidebarContent } from "./sidebar";
import { NAV_ITEMS, resolveTeamOrgId } from "./nav-items";

let pathname = "/app/chat";
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/user-menu", () => ({ AuthActions: () => <div>usuario</div> }));
vi.mock("./restaurant-switcher", () => ({ RestaurantSwitcher: () => <div>switcher</div> }));

let active: { restaurant: unknown };
vi.mock("@/lib/restaurants/active-restaurant", () => ({ useActiveRestaurant: () => active }));

const api = { organizations: { listOrganizations: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

const simple = [{ id: "o1", name: "Mi negocio", type: "restaurant", role: "owner" }];
const agency = [
  { id: "o1", name: "Agencia", type: "agency", role: "viewer" },
  { id: "o2", name: "Otro", type: "restaurant", role: "admin" },
];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  pathname = "/app/chat";
  active = { restaurant: null };
  api.organizations.listOrganizations.mockResolvedValue({ data: simple });
  NAV_ITEMS.splice(3); // por si un test agrego items
});

describe("Sidebar", () => {
  it("marca el item activo con aria-current y usa nav Principal", async () => {
    renderWithClient(<SidebarContent />);
    const nav = await screen.findByRole("navigation", { name: "Principal" });
    expect(nav).toBeTruthy();
    expect(screen.getByRole("link", { name: "Chat" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Restaurantes" }).getAttribute("aria-current")).toBeNull();
  });

  it("restaurant detail resalta Clientes/Restaurantes", async () => {
    pathname = "/app/restaurants/r1";
    renderWithClient(<SidebarContent />);
    expect((await screen.findByRole("link", { name: "Restaurantes" })).getAttribute("aria-current")).toBe("page");
  });

  it("modo simple: 'Restaurantes'; agencia: 'Clientes'", async () => {
    const { unmount } = renderWithClient(<SidebarContent />);
    expect(await screen.findByRole("link", { name: "Restaurantes" })).toBeTruthy();
    unmount();
    api.organizations.listOrganizations.mockResolvedValue({ data: agency });
    renderWithClient(<SidebarContent />);
    expect(await screen.findByRole("link", { name: "Clientes" })).toBeTruthy();
  });

  it("Equipo: org del restaurante activo; sin activo, primera con owner/admin; sin ninguna, oculto", async () => {
    api.organizations.listOrganizations.mockResolvedValue({ data: agency });
    active = { restaurant: { id: "r1", name: "R", organization_id: "o1" } };
    const { unmount } = renderWithClient(<SidebarContent />);
    expect((await screen.findByRole("link", { name: "Equipo" })).getAttribute("href")).toBe("/app/organizations/o1/team");
    unmount();

    active = { restaurant: null };
    const second = renderWithClient(<SidebarContent />);
    expect((await screen.findByRole("link", { name: "Equipo" })).getAttribute("href")).toBe("/app/organizations/o2/team");
    second.unmount();

    api.organizations.listOrganizations.mockResolvedValue({ data: [{ id: "o1", name: "A", type: "restaurant", role: "viewer" }] });
    renderWithClient(<SidebarContent />);
    await screen.findByRole("link", { name: "Chat" });
    expect(screen.queryByRole("link", { name: "Equipo" })).toBeNull();
  });

  it("solo items global: no hay grupo Restaurante", async () => {
    renderWithClient(<SidebarContent />);
    await screen.findByRole("link", { name: "Chat" });
    expect(screen.queryByRole("heading", { name: /Restaurante/ })).toBeNull();
  });

  it("items scope restaurant: grupo atenuado con aria-disabled sin activo, enlace con activo", async () => {
    NAV_ITEMS.push({
      id: "menu",
      href: (ctx) => `/app/r/${ctx.restaurant?.id}/menu`,
      icon: Package,
      label: "Menú",
      scope: "restaurant",
      visible: () => true,
    });
    const { unmount } = renderWithClient(<SidebarContent />);
    const disabled = await screen.findByText("Menú");
    expect(disabled.closest("[aria-disabled='true']")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Menú" }).hasAttribute("href")).toBe(false);
    unmount();

    active = { restaurant: { id: "r1", name: "Taquería", organization_id: "o1" } };
    renderWithClient(<SidebarContent />);
    expect((await screen.findByRole("link", { name: "Menú" })).getAttribute("href")).toBe("/app/r/r1/menu");
    expect(screen.getByText("Taquería")).toBeTruthy();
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

  it("item deshabilitado colapsado: aria-disabled, enfocable y tooltip explicativo", async () => {
    NAV_ITEMS.push({ id: "menu", href: "/x", icon: Package, label: "Menú", scope: "restaurant", visible: () => true });
    renderWithClient(<SidebarContent collapsed />);
    const el = (await screen.findByText("Menú")).closest("[aria-disabled='true']") as HTMLElement;
    expect(el.tabIndex).toBe(0);
    el.focus();
    expect((await screen.findByRole("tooltip")).textContent).toContain("selecciona un restaurante");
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

describe("resolveTeamOrgId", () => {
  it("prioriza el restaurante activo", () => {
    expect(resolveTeamOrgId({ organization_id: "x" } as never, [])).toBe("x");
    expect(resolveTeamOrgId(null, [])).toBeNull();
    expect(resolveTeamOrgId(null, [{ id: "a", role: "viewer" }, { id: "b", role: "admin" }] as never)).toBe("b");
  });
});
