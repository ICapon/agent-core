import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { MetaCard } from "./meta-card";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/organizations/active-organization", () => ({ useActiveOrganization: () => ({ organizationId: "o1" }) }));

const api = { meta: { getMetaConnection: vi.fn(), startMetaConnection: vi.fn(), selectMetaAssets: vi.fn(), disconnectMeta: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

const off = { status: "disconnected", configured: true, connected_at: null, granted_scopes: [], last_error: null, assets: [] };
const on = {
  ...off, status: "connected",
  assets: [
    { id: "p1", kind: "page", external_id: "1", name: "Pagina A", selected: true, metadata: {} },
    { id: "p2", kind: "page", external_id: "2", name: "Pagina B", selected: false, metadata: {} },
    { id: "ig1", kind: "instagram_account", external_id: "9", name: "cuenta_a", selected: true, metadata: {} },
  ],
};

describe("MetaCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sin conectar: pide la URL de autorizacion y navega a ella", async () => {
    api.meta.getMetaConnection.mockResolvedValue({ data: off });
    api.meta.startMetaConnection.mockResolvedValue({ data: { authorize_url: "https://www.facebook.com/dialog/oauth?x=1" } });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    renderWithClient(<MetaCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Conectar Facebook e Instagram" }));
    expect(api.meta.startMetaConnection).toHaveBeenCalledWith({ organizationId: "o1" });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://www.facebook.com/dialog/oauth?x=1"));
    vi.unstubAllGlobals();
  });

  it("no configurado: deshabilita el boton y lo explica", async () => {
    api.meta.getMetaConnection.mockResolvedValue({ data: { ...off, configured: false } });
    renderWithClient(<MetaCard />);
    expect(await screen.findByText(/no está disponible en este entorno/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Conectar Facebook e Instagram" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("error previo: muestra el motivo y permite reintentar", async () => {
    api.meta.getMetaConnection.mockResolvedValue({ data: { ...off, status: "error", last_error: "La autorizacion en Meta fue cancelada o rechazada." } });
    renderWithClient(<MetaCard />);
    expect(await screen.findByText(/cancelada o rechazada/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reintentar conexión" })).toBeTruthy();
  });

  it("conectado: cambia la Pagina conservando el resto de la seleccion", async () => {
    api.meta.getMetaConnection.mockResolvedValue({ data: on });
    api.meta.selectMetaAssets.mockResolvedValue({ data: on });
    renderWithClient(<MetaCard />);
    const select = await screen.findByLabelText("Página de Facebook");
    await userEvent.selectOptions(select, "p2");
    await waitFor(() => expect(api.meta.selectMetaAssets).toHaveBeenCalledWith({ organizationId: "o1", selectMetaAssetsDto: { asset_ids: ["ig1", "p2"] } }));
    expect(screen.getByText("@cuenta_a")).toBeTruthy();
  });

  it("conectado: desconecta con confirmacion", async () => {
    api.meta.getMetaConnection.mockResolvedValue({ data: on });
    api.meta.disconnectMeta.mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<MetaCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Desconectar" }));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(api.meta.disconnectMeta).toHaveBeenCalledWith({ organizationId: "o1" }));
  });
});
