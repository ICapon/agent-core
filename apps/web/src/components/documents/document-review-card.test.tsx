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
    media_asset_id: "a", organization_id: "o1", kind: "document_other", title: "T", category: "other", doc_type: null, period_from: null, period_to: null,
    vendor: null, amount: null, currency: null, extracted_meta: {}, classification_status: "needs_review", classification_confidence: 0.5, classified_by: "ai",
    confirmed_by: null, confirmed_at: null, error_code: null, index_status: "none", usage_count: 0, updated_at: "t", media: { id: "a", original_filename: "a.pdf", size_bytes: 1 }, ...over,
  }) as never;

beforeEach(() => vi.clearAllMocks());

describe("<DocumentReviewCard>", () => {
  it("confirma con la categoría elegida", async () => {
    api.confirmDocument.mockResolvedValue({ data: {} });
    renderWithClient(<DocumentReviewCard organizationId="o1" doc={doc()} />);
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "contract" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.confirmDocument).toHaveBeenCalled());
  });

  it("un 403 al confirmar muestra el error de la API", async () => {
    api.confirmDocument.mockRejectedValue(new ApiError(403, "Forbidden"));
    renderWithClient(<DocumentReviewCard organizationId="o1" doc={doc()} />);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});
