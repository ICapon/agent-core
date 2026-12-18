import { describe, expect, it } from "vitest";
import { NAV_ITEMS, resolveHref, type NavContext } from "./nav-items";

const menu = NAV_ITEMS.find((i) => i.id === "menu")!;
const ctx = (restaurant: unknown): NavContext => ({ simple: true, restaurant: restaurant as NavContext["restaurant"], teamOrgId: null });

describe("item Menu del grupo Restaurante", () => {
  it("es del grupo restaurante y enlaza a /app/r/[id]/menu", () => {
    expect(menu.scope).toBe("restaurant");
    expect(resolveHref(menu, ctx({ id: "r1", branches: [{ id: "b1" }] }))).toBe("/app/r/r1/menu");
  });
  it("visible sin restaurante (deshabilitado) y con sucursales; oculto sin sucursales", () => {
    expect(menu.visible(ctx(null))).toBe(true);
    expect(menu.visible(ctx({ id: "r1", branches: [{ id: "b1" }] }))).toBe(true);
    expect(menu.visible(ctx({ id: "r1", branches: [] }))).toBe(false);
  });
  it("activo en rutas de menu", () => {
    expect(menu.isActive!("/app/r/r1/menu")).toBe(true);
    expect(menu.isActive!("/app/chat")).toBe(false);
  });
});

describe("item Analiticas del grupo Restaurante", () => {
  const analytics = NAV_ITEMS.find((i) => i.id === "analytics")!;
  it("enlaza a /app/r/[id]/analytics y es activo en esa ruta", () => {
    expect(analytics.scope).toBe("restaurant");
    expect(resolveHref(analytics, ctx({ id: "r1", branches: [{ id: "b1" }] }))).toBe("/app/r/r1/analytics");
    expect(analytics.isActive!("/app/r/r1/analytics")).toBe(true);
    expect(analytics.visible(ctx({ id: "r1", branches: [] }))).toBe(false);
  });
});

describe("item Finanzas del grupo Restaurante", () => {
  const finance = NAV_ITEMS.find((i) => i.id === "finance")!;
  it("enlaza a /app/r/[id]/finance y es activo en esa ruta", () => {
    expect(finance.scope).toBe("restaurant");
    expect(resolveHref(finance, ctx({ id: "r1", branches: [] }))).toBe("/app/r/r1/finance");
    expect(finance.isActive!("/app/r/r1/finance")).toBe(true);
    expect(finance.isActive!("/app/r/r1/menu")).toBe(false);
  });
});
