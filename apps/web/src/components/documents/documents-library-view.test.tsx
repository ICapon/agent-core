import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { DocumentsLibraryView } from "./documents-library-view";

const mk = (id: string, over: Record<string, unknown> = {}) => ({
  media_asset_id: id, organization_id: "o1", kind: "document_other", title: `Doc ${id}`, category: "contract", doc_type: null,
  period_from: "2026-12-01", period_to: "2026-12-31", vendor: "Acme", amount: "1884.00", currency: "MXN", extracted_meta: {}, classification_status: "confirmed",
  classification_confidence: 0.9, classified_by: "ai", confirmed_by: null, confirmed_at: null, error_code: null, index_status: "indexed", usage_count: 0, updated_at: "t",
  media: { id, original_filename: `${id}.pdf`, size_bytes: 2048 }, ...over,
});
const api = vi.hoisted(() => ({ listDocuments: vi.fn(), deleteDocument: vi.fn(), getDocumentUrl: vi.fn(), getDocumentQuota: vi.fn() }));
const orgRole = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: api }) }));
vi.mock("@/lib/organizations/active-organization", () => ({
  useActiveOrganization: () => ({ organization: { id: "o1", role: orgRole.role }, organizationId: "o1", isLoading: false }),
}));
vi.mock("./document-wizard", () => ({ DocumentWizard: () => <div data-testid="wizard" /> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  vi.clearAllMocks();
  orgRole.role = "owner";
  api.getDocumentQuota.mockResolvedValue({ data: { documents: { used: 1700, limit: 2000 }, bytes: { used: 10, limit: 100 }, uploads_today: { used: 5, limit: 200 } } });
  api.listDocuments.mockResolvedValue({ data: { items: [mk("a"), mk("b", { usage_count: 2, category: null, classification_status: "needs_review" })], total: 2 } });
});

describe("<DocumentsLibraryView>", () => {
  it("lista los documentos con categoría, estado y bloquea borrar los que están en uso", async () => {
    renderWithClient(<DocumentsLibraryView />);
    expect(await screen.findByText("Doc a")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Documentos" })).getByText("Requiere revisión")).toBeInTheDocument();
    expect(screen.getByText("En uso (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Borrar Doc b" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Borrar Doc a" })).toBeEnabled();
  });

  it("filtra por categoría, estado, periodo y búsqueda", async () => {
    renderWithClient(<DocumentsLibraryView />);
    await screen.findByText("Doc a");
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "contract" } });
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "o1", category: "contract" })));
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "failed" } });
    fireEvent.change(screen.getByLabelText("Periodo desde"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "acme" } });
    await waitFor(() =>
      expect(api.listDocuments).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: "contract", classificationStatus: "failed", periodFrom: "2026-12-01", q: "acme" }),
      ),
    );
  });

  it("descarga con URL presignada pedida al hacer clic", async () => {
    api.getDocumentUrl.mockResolvedValue({ data: { url: "https://s3.test/x", expires_in: 300 } });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithClient(<DocumentsLibraryView />);
    fireEvent.click(await screen.findByRole("button", { name: "Descargar Doc a" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://s3.test/x", "_blank", "noopener,noreferrer"));
    expect(api.getDocumentUrl).toHaveBeenCalledWith({ organizationId: "o1", documentId: "a" });
  });

  it("borra tras confirmar y muestra el error de la API (403)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    api.deleteDocument.mockRejectedValueOnce(new ApiError(403, "no")).mockResolvedValueOnce({});
    renderWithClient(<DocumentsLibraryView />);
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Doc a" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/rol/)));
    fireEvent.click(screen.getByRole("button", { name: "Borrar Doc a" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Documento borrado"));
  });

  it("muestra un mensaje de acceso denegado ante 403 en el listado (rol sin acceso)", async () => {
    api.listDocuments.mockRejectedValue(new ApiError(403, "Forbidden"));
    renderWithClient(<DocumentsLibraryView />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Tu rol no tiene acceso a los documentos/);
  });

  it("oculta subir, editar y borrar para viewer", async () => {
    orgRole.role = "viewer";
    renderWithClient(<DocumentsLibraryView />);
    await screen.findByText("Doc a");
    expect(screen.queryByRole("button", { name: "Subir documentos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Borrar Doc a" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar Doc a" })).toBeInTheDocument();
  });

  it("abre el wizard con «Subir documentos» y edita desde el diálogo", async () => {
    renderWithClient(<DocumentsLibraryView />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar Doc a" }));
    expect(await screen.findByRole("article", { name: "Revisión de a.pdf" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir documentos" }));
    expect(await screen.findByTestId("wizard")).toBeInTheDocument();
  });

  it("muestra las cuotas con aviso cuando se acerca al límite", async () => {
    renderWithClient(<DocumentsLibraryView />);
    expect(await screen.findByText("1700 de 2000")).toBeInTheDocument();
    expect(screen.getByText("Cerca del límite")).toBeInTheDocument();
    expect(screen.getByText("5 de 200")).toBeInTheDocument();
  });




});
