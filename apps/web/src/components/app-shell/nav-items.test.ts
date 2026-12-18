import { describe, expect, it } from "vitest";
import { NAV_ITEMS, resolveHref, type NavContext } from "./nav-items";

const ctx = (teamOrgId: string | null): NavContext => ({ teamOrgId });
const item = (id: string) => NAV_ITEMS.find((i) => i.id === id)!;

describe("NAV_ITEMS", () => {
  it("expone solo las secciones base del asistente", () => {
    expect(NAV_ITEMS.map((i) => i.id)).toEqual(["chat", "memory", "documents", "media", "team", "integrations"]);
  });

  it("Documentos e Imágenes enlazan a rutas planas y son activos en su ruta", () => {
    expect(resolveHref(item("documents"), ctx("o1"))).toBe("/app/documents");
    expect(item("documents").isActive!("/app/documents")).toBe(true);
    expect(resolveHref(item("media"), ctx("o1"))).toBe("/app/media");
    expect(item("media").isActive!("/app/chat")).toBe(false);
  });

  it("Equipo enlaza a la organización activa y se oculta sin ella", () => {
    expect(resolveHref(item("team"), ctx("o1"))).toBe("/app/organizations/o1/team");
    expect(item("team").visible(ctx("o1"))).toBe(true);
    expect(item("team").visible(ctx(null))).toBe(false);
    expect(item("team").isActive!("/app/organizations/o1/team")).toBe(true);
  });
});
