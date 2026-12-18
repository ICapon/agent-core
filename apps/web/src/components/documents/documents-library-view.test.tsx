import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { DocumentsLibraryView } from "./documents-library-view";

const mk = (id: string, over: Record<string, unknown> = {}) => ({
  media_asset_id: id, organization_id: "o1", restaurant_id: null, kind: "finance_document", title: `Doc ${id}`, category: "supplier_invoice", doc_type: null,
  period_from: "2026-12-01", period_to: "2026-12-31", vendor: "Su Karne", amount: "1884.00", currency: "MXN", extracted_meta: {}, classification_status: "confirmed",
  classification_confidence: 0.9, classified_by: "ai", confirmed_by: null, confirmed_at: null, error_code: null, index_status: "indexed", usage_count: 0, updated_at: "t",
  media: { id, original_filename: `${id}.pdf`, size_bytes: 2048 }, ...over,
});
const api = vi.hoisted(() => ({ listDocuments: vi.fn(), deleteDocument: vi.fn(), getDocumentUrl: vi.fn(), getDocumentQuota: vi.fn() }));
const fin = vi.hoisted(() => ({ createFinanceEntries: vi.fn(), listFinanceCategories: vi.fn(), listFinancePaymentMethods: vi.fn(), listFinanceCounterparties: vi.fn() }));
const orgRole = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: api, finance: fin }) }));
vi.mock("@/lib/clients/queries", () => ({
  useRestaurant: () => ({ isLoading: false, isError: false, data: { id: "r1", organization_id: "o1", name: "Birria" } }),
  useRestaurants: () => ({ data: [{ id: "r1", organization_id: "o1", name: "Birria" }] }),
  useOrganizations: () => ({ data: [{ id: "o1", role: orgRole.role }] }),
}));
vi.mock("./document-wizard", () => ({ DocumentWizard: () => <div data-testid="wizard" /> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  vi.clearAllMocks();
  orgRole.role = "owner";
  api.getDocumentQuota.mockResolvedValue({ data: { documents: { used: 1700, limit: 2000 }, bytes: { used: 10, limit: 100 }, uploads_today: { used: 5, limit: 200 } } });
  fin.listFinanceCategories.mockResolvedValue({ data: [{ id: "c1", name: "Insumos", type: "expense", is_active: true }] });
  fin.listFinancePaymentMethods.mockResolvedValue({ data: [{ id: "pm1", name: "Efectivo", is_active: true }] });
  fin.listFinanceCounterparties.mockResolvedValue({ data: [] });
  api.listDocuments.mockResolvedValue({ data: { items: [mk("a"), mk("b", { usage_count: 2, category: null, classification_status: "needs_review" })], total: 2 } });
});

describe("<DocumentsLibraryView>", () => {
  it("lista los documentos con categoría, estado y bloquea borrar los que están en uso", async () => {
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    expect(await screen.findByText("Doc a")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Documentos" })).getByText("Requiere revisión")).toBeInTheDocument();
    expect(screen.getByText("En uso (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Borrar Doc b" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Borrar Doc a" })).toBeEnabled();
  });

  it("filtra por categoría, estado, restaurante, periodo y búsqueda", async () => {
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    await screen.findByText("Doc a");
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "contract" } });
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "o1", category: "contract" })));
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "failed" } });
    fireEvent.change(screen.getByLabelText("Restaurante"), { target: { value: "r1" } });
    fireEvent.change(screen.getByLabelText("Periodo desde"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "karne" } });
    await waitFor(() =>
      expect(api.listDocuments).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: "contract", classificationStatus: "failed", restaurantId: "r1", periodFrom: "2026-12-01", q: "karne" }),
      ),
    );
  });

  it("descarga con URL presignada pedida al hacer clic", async () => {
    api.getDocumentUrl.mockResolvedValue({ data: { url: "https://s3.test/x", expires_in: 300 } });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Descargar Doc a" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://s3.test/x", "_blank", "noopener,noreferrer"));
    expect(api.getDocumentUrl).toHaveBeenCalledWith({ organizationId: "o1", documentId: "a" });
  });

  it("borra tras confirmar y muestra el error de la API (403 categoría sensible)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    api.deleteDocument.mockRejectedValueOnce(new ApiError(403, "no")).mockResolvedValueOnce({});
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Doc a" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/rol/)));
    fireEvent.click(screen.getByRole("button", { name: "Borrar Doc a" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Documento borrado"));
  });

  it("muestra un mensaje de acceso denegado ante 403 en el listado (rol sin acceso)", async () => {
    api.listDocuments.mockRejectedValue(new ApiError(403, "Forbidden"));
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Tu rol no tiene acceso a los documentos/);
  });

  it("oculta subir, editar y borrar para viewer", async () => {
    orgRole.role = "viewer";
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    await screen.findByText("Doc a");
    expect(screen.queryByRole("button", { name: "Subir documentos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Borrar Doc a" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar Doc a" })).toBeInTheDocument();
  });

  it("abre el wizard con «Subir documentos» y edita desde el diálogo", async () => {
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar Doc a" }));
    expect(await screen.findByRole("article", { name: "Revisión de a.pdf" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir documentos" }));
    expect(await screen.findByTestId("wizard")).toBeInTheDocument();
  });

  it("muestra las cuotas con aviso cuando se acerca al límite", async () => {
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    expect(await screen.findByText("1700 de 2000")).toBeInTheDocument();
    expect(screen.getByText("Cerca del límite")).toBeInTheDocument();
    expect(screen.getByText("5 de 200")).toBeInTheDocument();
  });

  it("«En uso (n)» enlaza a las finanzas del restaurante", async () => {
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    expect(await screen.findByRole("link", { name: "En uso (2)" })).toHaveAttribute("href", "/app/r/r1/finance");
  });

  it("ofrece crear movimiento solo para ticket/factura clasificados y sin uso, y lo crea con el documento", async () => {
    fin.createFinanceEntries.mockResolvedValue({ data: [{ id: "e1" }] });
    api.listDocuments.mockResolvedValue({ data: { items: [mk("a"), mk("b", { usage_count: 1 }), mk("c", { category: "payroll" }), mk("d", { classification_status: "pending" })], total: 4 } });
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    await screen.findByText("Doc a");
    expect(screen.getAllByRole("button", { name: /Crear movimiento de finanzas con/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento de finanzas con Doc a" }));
    expect(screen.getByLabelText("Monto")).toHaveValue("1884.00");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-12-31");
    await waitFor(() => expect(screen.getByRole("option", { name: "Insumos" })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Categoría del movimiento"), { target: { value: "c1" } });
    fireEvent.change(screen.getByLabelText("Forma de pago"), { target: { value: "pm1" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento" }));
    await waitFor(() => expect(fin.createFinanceEntries).toHaveBeenCalled());
    expect(fin.createFinanceEntries.mock.calls[0][0].createEntriesDto.entries[0]).toMatchObject({ receipt_media_id: "a", type: "expense", amount: "1884.00" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/comprobante/)));
  });

  it("viewer no ve la acción de crear movimiento", async () => {
    orgRole.role = "viewer";
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    await screen.findByText("Doc a");
    expect(screen.queryByRole("button", { name: /Crear movimiento de finanzas con/ })).not.toBeInTheDocument();
  });

  it("proponente/aprobador ven la nota de visibilidad de categorías sensibles; owner no", async () => {
    orgRole.role = "proposer";
    const { unmount } = renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    expect(await screen.findByTestId("sensitive-note")).toHaveTextContent(/solo los ven propietarios y administradores/);
    unmount();
    orgRole.role = "owner";
    renderWithClient(<DocumentsLibraryView restaurantId="r1" />);
    await screen.findByText("Doc a");
    expect(screen.queryByTestId("sensitive-note")).not.toBeInTheDocument();
  });
});
