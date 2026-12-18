import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { AppShell } from "./app-shell";
import { SIDEBAR_COLLAPSED_KEY } from "./use-sidebar-collapsed";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/chat", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/user-menu", () => ({ AuthActions: () => <div>usuario</div> }));
vi.mock("./restaurant-switcher", () => ({ RestaurantSwitcher: () => <div>switcher</div> }));
vi.mock("@/lib/restaurants/active-restaurant", () => ({ useActiveRestaurant: () => ({ restaurant: null }) }));
const api = { organizations: { listOrganizations: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

const aside = () => document.querySelector("aside") as HTMLElement;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  api.organizations.listOrganizations.mockResolvedValue({ data: [{ id: "o1", name: "N", type: "restaurant", role: "owner" }] });
});
afterEach(() => vi.restoreAllMocks());

describe("AppShell colapso", () => {
  it("expandida por defecto (256px) y colapsa a 64px persistiendo la preferencia", async () => {
    renderWithClient(<AppShell>contenido</AppShell>);
    expect(aside().className).toContain("w-64");
    const btn = await screen.findByRole("button", { name: "Colapsar barra lateral" });
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(btn);
    expect(aside().className).toContain("w-16");
    expect(screen.getByRole("button", { name: "Colapsar barra lateral" }).getAttribute("aria-expanded")).toBe("false");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("1");
    await userEvent.click(screen.getByRole("button", { name: "Colapsar barra lateral" }));
    expect(aside().className).toContain("w-64");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("0");
  });

  it("restaura la preferencia guardada tras montar", async () => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
    renderWithClient(<AppShell>x</AppShell>);
    await waitFor(() => expect(aside().className).toContain("w-16"));
  });

  it("respeta prefers-reduced-motion con motion-reduce", () => {
    renderWithClient(<AppShell>x</AppShell>);
    expect(aside().className).toContain("motion-reduce:transition-none");
  });

  it("localStorage que lanza: no rompe, funciona sin persistir", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    renderWithClient(<AppShell>x</AppShell>);
    expect(aside().className).toContain("w-64");
    await userEvent.click(await screen.findByRole("button", { name: "Colapsar barra lateral" }));
    expect(aside().className).toContain("w-16");
  });
});

describe("AppShell movil", () => {
  it("drawer: abre sin boton de colapso, atrapa foco y cierra con Escape", async () => {
    renderWithClient(<AppShell>x</AppShell>);
    await userEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    const dialog = await screen.findByRole("dialog", { name: "Menú principal" });
    expect(dialog.querySelector("button[aria-expanded]")).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    // si el foco quedó en un item con tooltip abierto, el primer Escape solo cierra el tooltip (capa superior de Radix)
    if (screen.queryByRole("dialog")) await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
