import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { DocumentReviewCard } from "./document-review-card";

const api = vi.hoisted(() => ({ confirmDocument: vi.fn(), reclassifyDocument: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: api }) }));
vi.mock("sonner", () => ({ toast }));

const doc = (over: Record<string, unknown> = {}) =>
  ({
    media_asset_id: "a", organization_id: "o1", restaurant_id: null, kind: "finance_document", title: "T", category: "other", doc_type: null, period_from: null, period_to: null,
    vendor: null, amount: null, currency: null, extracted_meta: {}, classification_status: "needs_review", classification_confidence: 0.5, classified_by: "ai",
    confirmed_by: null, confirmed_at: null, error_code: null, index_status: "none", usage_count: 0, updated_at: "t", media: { id: "a", original_filename: "a.pdf", size_bytes: 1 }, ...over,
  }) as never;

beforeEach(() => vi.clearAllMocks());

describe("<DocumentReviewCard> categorías sensibles", () => {
  it("owner/admin ven el aviso de que aprobadores y proponentes dejarán de ver el documento", () => {
    renderWithClient(<DocumentReviewCard organizationId="o1" doc={doc()} role="admin" />);
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "payroll" } });
    expect(screen.getByText(/Aprobadores y proponentes dejarán de verlo/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeEnabled();
  });

  it("proponente/aprobador no pueden confirmar una categoría sensible y se les explica", () => {
    renderWithClient(<DocumentReviewCard organizationId="o1" doc={doc()} role="proposer" />);
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "bank_statement" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/Tu rol no puede asignar una categoría sensible/);
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    expect(api.confirmDocument).not.toHaveBeenCalled();
  });

  it("un 403 al confirmar una categoría sensible muestra el motivo del rol", async () => {
    api.confirmDocument.mockRejectedValue(new ApiError(403, "Forbidden"));
    renderWithClient(<DocumentReviewCard organizationId="o1" doc={doc()} role="owner" />);
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "payroll" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/solo propietarios y administradores/)));
  });
});
