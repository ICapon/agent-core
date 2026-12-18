import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { DocumentWizard } from "./document-wizard";

const mk = (id: string, over: Record<string, unknown> = {}) => ({
  media_asset_id: id, organization_id: "o1", restaurant_id: null, kind: "finance_document", title: `Doc ${id}`, category: "supplier_invoice", doc_type: null,
  period_from: null, period_to: null, vendor: null, amount: null, currency: null, extracted_meta: { reasons: ["Tiene folio y RFC"] }, classification_status: "classified",
  classification_confidence: 0.93, classified_by: "ai", confirmed_by: null, confirmed_at: null, error_code: null, index_status: "none", usage_count: 0, updated_at: "t",
  media: { id, original_filename: `${id}.pdf`, size_bytes: 1000 }, ...over,
});
const api = vi.hoisted(() => ({ getDocument: vi.fn(), confirmDocument: vi.fn(), reclassifyDocument: vi.fn(), updateDocument: vi.fn(), getDocumentQuota: vi.fn() }));
const fin = vi.hoisted(() => ({
  createFinanceEntries: vi.fn(), listFinanceCategories: vi.fn(), listFinancePaymentMethods: vi.fn(), listFinanceCounterparties: vi.fn(),
}));
const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: api, finance: fin }) }));
vi.mock("@/lib/clients/queries", () => ({ useRestaurants: () => ({ data: [{ id: "r1", organization_id: "o1", name: "Birria" }, { id: "r2", organization_id: "o1", name: "Taquería" }, { id: "x", organization_id: "o2", name: "Ajeno" }] }) }));
vi.mock("@/lib/documents/queries", async (orig) => ({ ...(await orig<typeof import("@/lib/documents/queries")>()), uploadDocumentFile: upload }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const docsById: Record<string, ReturnType<typeof mk>> = {};
beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(docsById)) delete docsById[k];
  api.getDocumentQuota.mockResolvedValue({ data: { documents: { used: 1, limit: 2000 }, bytes: { used: 1, limit: 2147483648 }, uploads_today: { used: 1, limit: 200 } } });
  fin.listFinanceCategories.mockResolvedValue({ data: [{ id: "c1", name: "Insumos", type: "expense", is_active: true }, { id: "c2", name: "Ventas", type: "income", is_active: true }] });
  fin.listFinancePaymentMethods.mockResolvedValue({ data: [{ id: "pm1", name: "Efectivo", is_active: true }] });
  fin.listFinanceCounterparties.mockResolvedValue({ data: [{ id: "cp1", name: "Su Karne", aliases: [], is_active: true }] });
  api.getDocument.mockImplementation(async ({ documentId }: { documentId: string }) => ({ data: docsById[documentId] }));
  upload.mockImplementation(async (_o: string, i: { file: File }) => docsById[i.file.name.replace(".pdf", "")]);
});

async function uploadAndContinue(...names: string[]) {
  fireEvent.change(screen.getByTestId("document-input"), { target: { files: names.map((n) => new File(["x"], `${n}.pdf`, { type: "application/pdf" })) } });
  const next = await screen.findByRole("button", { name: `Continuar (${names.length})` });
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.click(next);
}

describe("<DocumentWizard>", () => {
  it("el paso 1 no deja continuar sin archivos subidos", () => {
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Continuar/ })).toBeDisabled();
  });

  it("revisa, y «Confirmar todos» solo confirma los de alta confianza", async () => {
    docsById.a = mk("a");
    docsById.b = mk("b", { classification_status: "needs_review", classification_confidence: 0.6 });
    docsById.c = mk("c", { classification_confidence: 0.86 });
    api.confirmDocument.mockResolvedValue({ data: {} });
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    await uploadAndContinue("a", "b", "c");
    expect(await screen.findByRole("article", { name: "Revisión de a.pdf" })).toBeInTheDocument();
    expect(screen.getByText("Confianza 93%")).toBeInTheDocument();
    expect(screen.getByText("Requiere revisión")).toBeInTheDocument();
    const all = screen.getByRole("button", { name: "Confirmar todos (2)" });
    fireEvent.click(all);
    await waitFor(() => expect(api.confirmDocument).toHaveBeenCalledTimes(2));
    const ids = api.confirmDocument.mock.calls.map((c) => c[0].documentId).sort();
    expect(ids).toEqual(["a", "c"]);
    expect(api.confirmDocument.mock.calls[0][0].confirmDocumentDto).toEqual({});
  });

  it("confirma un documento con las ediciones del usuario", async () => {
    docsById.a = mk("a", { classification_status: "needs_review", classification_confidence: 0.5 });
    api.confirmDocument.mockResolvedValue({ data: {} });
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    await uploadAndContinue("a");
    const card = await screen.findByRole("article", { name: "Revisión de a.pdf" });
    fireEvent.change(card.querySelector("select")!, { target: { value: "contract" } });
    fireEvent.change(screen.getByLabelText("Moneda"), { target: { value: "mxn" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.confirmDocument).toHaveBeenCalledWith({ organizationId: "o1", documentId: "a", confirmDocumentDto: { category: "contract", currency: "MXN" } }));
  });

  it("en fallo muestra el error, reintenta con reclassify y exige categoría para confirmar", async () => {
    docsById.a = mk("a", { classification_status: "failed", category: null, classification_confidence: null, error_code: "llm_unavailable" });
    api.reclassifyDocument.mockResolvedValue({ data: {} });
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    await uploadAndContinue("a");
    expect(await screen.findByText(/servicio de IA no está disponible/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(api.reclassifyDocument).toHaveBeenCalledWith({ organizationId: "o1", documentId: "a" }));
  });

  it("hace polling mientras está pending y pasa a clasificado", async () => {
    docsById.a = mk("a", { classification_status: "pending", classification_confidence: null });
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    await uploadAndContinue("a");
    expect(await screen.findByText(/está leyendo y clasificando/)).toBeInTheDocument();
    docsById.a = mk("a", { updated_at: "t2" });
    await waitFor(() => expect(screen.getByText("Clasificado")).toBeInTheDocument(), { timeout: 6000 });
    expect(api.getDocument.mock.calls.length).toBeGreaterThan(1);
  });

  it("paso 3: aplica restaurante/periodo a todos los documentos", async () => {
    docsById.a = mk("a");
    api.updateDocument.mockResolvedValue({ data: {} });
    const onClose = vi.fn();
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" role="owner" onClose={onClose} />);
    await uploadAndContinue("a");
    await screen.findByRole("article", { name: "Revisión de a.pdf" });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("button", { name: "Crear movimiento de finanzas para Doc a" })).toBeEnabled();
    expect(screen.queryByText(/F7/)).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Ajeno" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Restaurante"), { target: { value: "r2" } });
    fireEvent.change(screen.getByLabelText("Periodo desde"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar a todos" }));
    await waitFor(() => expect(api.updateDocument).toHaveBeenCalledWith({ organizationId: "o1", documentId: "a", updateDocumentDto: { restaurant_id: "r2", period_from: "2026-12-01" } }));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));
    expect(onClose).toHaveBeenCalled();
  });

  async function toStep3(role: string | undefined) {
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" role={role} onClose={vi.fn()} />);
    await uploadAndContinue("a");
    await screen.findByRole("article", { name: "Revisión de a.pdf" });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  }

  it("paso 3: crea el movimiento prellenado con el documento como comprobante", async () => {
    docsById.a = mk("a", { amount: "1884.00", currency: "MXN", period_from: "2026-12-01", period_to: "2026-12-31", vendor: "Su Karne", restaurant_id: "r2" });
    fin.createFinanceEntries.mockResolvedValue({ data: [{ id: "e1" }] });
    await toStep3("proposer");
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento de finanzas para Doc a" }));
    expect(await screen.findByRole("heading", { name: "Crear movimiento de finanzas" })).toBeInTheDocument();
    expect(screen.getByLabelText("Monto")).toHaveValue("1884.00");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-12-31");
    expect(screen.getByLabelText("Descripción")).toHaveValue("Doc a");
    await waitFor(() => expect(screen.getByLabelText("Proveedor")).toHaveValue("cp1"));
    expect(screen.queryByRole("option", { name: "Ventas" })).not.toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Crear movimiento" });
    expect(submit).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("option", { name: "Insumos" })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Categoría del movimiento"), { target: { value: "c1" } });
    fireEvent.change(screen.getByLabelText("Forma de pago"), { target: { value: "pm1" } });
    fireEvent.click(submit);
    await waitFor(() => expect(fin.createFinanceEntries).toHaveBeenCalledTimes(1));
    expect(fin.createFinanceEntries.mock.calls[0][0]).toEqual({
      organizationId: "o1",
      createEntriesDto: {
        restaurant_id: "r2",
        entries: [{ date: "2026-12-31", type: "expense", amount: "1884.00", category_id: "c1", payment_method_id: "pm1", counterparty_id: "cp1", description: "Doc a", status: "paid", receipt_media_id: "a" }],
      },
    });
  });

  it("paso 3: muestra el 422 (categoría no válida) y el 409 (ya es comprobante) sin cerrar el diálogo", async () => {
    docsById.a = mk("a", { amount: "10.00" });
    await toStep3("owner");
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento de finanzas para Doc a" }));
    await waitFor(() => expect(screen.getByRole("option", { name: "Insumos" })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Categoría del movimiento"), { target: { value: "c1" } });
    fireEvent.change(screen.getByLabelText("Forma de pago"), { target: { value: "pm1" } });
    fin.createFinanceEntries.mockRejectedValueOnce(Object.assign(new ApiError(422, "El documento debe estar clasificado como ticket de gasto (expense_receipt)")));
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/debe estar clasificado como ticket de gasto/);
    fin.createFinanceEntries.mockRejectedValueOnce(new ApiError(409, "conflicto"));
    fireEvent.click(screen.getByRole("button", { name: "Crear movimiento" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/ya respalda otro movimiento/));
  });

  it("paso 3: no ofrece crear movimiento a viewer ni para categorías que no son ticket/factura ni sensibles", async () => {
    docsById.a = mk("a", { category: "payroll" });
    await toStep3("owner");
    expect(screen.queryByRole("button", { name: /Crear movimiento de finanzas para/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Solo los tickets de gasto y las facturas/)).toBeInTheDocument();
  });

  it("paso 3: un rol sin captura (viewer) ve la razón", async () => {
    docsById.a = mk("a");
    await toStep3("viewer");
    expect(screen.queryByRole("button", { name: /Crear movimiento de finanzas para/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Tu rol no puede registrar movimientos/)).toBeInTheDocument();
  });

  it("avisa que un documento sensible puede dejar de ser visible tras clasificarse", async () => {
    docsById.a = mk("a");
    docsById.b = mk("b");
    api.getDocument.mockImplementation(async ({ documentId }: { documentId: string }) => {
      if (documentId === "b") throw new ApiError(404, "no existe");
      return { data: docsById[documentId] };
    });
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" role="proposer" onClose={vi.fn()} />);
    await uploadAndContinue("a", "b");
    expect(await screen.findByText(/solo propietarios y administradores pueden verlos/)).toBeInTheDocument();
  });

  it("un 409 de duplicado agrega el documento existente a la revisión", async () => {
    docsById.dup = mk("dup");
    upload.mockRejectedValue(new ApiError(409, "Este documento ya fue subido (id: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f)"));
    docsById["9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f"] = mk("9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f");
    renderWithClient(<DocumentWizard organizationId="o1" restaurantId="r1" onClose={vi.fn()} />);
    await uploadAndContinue("dup");
    await waitFor(() => expect(api.getDocument).toHaveBeenCalledWith({ organizationId: "o1", documentId: "9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f" }));
  });
});
