import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { canCreateEntryFromDocument, createEntryBlockedReason, createEntryErrorMessage, entryPrefillFromDocument } from "./finance";
import type { DocumentItem } from "./types";

const doc = (over: Record<string, unknown> = {}) =>
  ({
    media_asset_id: "a", restaurant_id: null, title: "Factura", category: "supplier_invoice", classification_status: "classified", usage_count: 0,
    amount: "1884.00", currency: "MXN", period_from: "2026-12-01", period_to: "2026-12-31", vendor: "Su Karne", media: { original_filename: "f.pdf" }, ...over,
  }) as DocumentItem;

describe("canCreateEntryFromDocument", () => {
  it("permite ticket/factura clasificados o confirmados, sin uso, a roles de captura", () => {
    for (const role of ["owner", "admin", "approver", "proposer"]) expect(canCreateEntryFromDocument(doc(), role)).toBe(true);
    expect(canCreateEntryFromDocument(doc({ category: "expense_receipt", classification_status: "confirmed" }), "proposer")).toBe(true);
  });

  it("rechaza viewer, categorías sensibles u otras, estados no listos y documentos en uso", () => {
    expect(canCreateEntryFromDocument(doc(), "viewer")).toBe(false);
    expect(canCreateEntryFromDocument(doc({ category: "payroll" }), "owner")).toBe(false);
    expect(canCreateEntryFromDocument(doc({ category: "contract" }), "owner")).toBe(false);
    expect(canCreateEntryFromDocument(doc({ category: null }), "owner")).toBe(false);
    for (const classification_status of ["pending", "needs_review", "failed"]) expect(canCreateEntryFromDocument(doc({ classification_status }), "owner")).toBe(false);
    expect(canCreateEntryFromDocument(doc({ usage_count: 1 }), "owner")).toBe(false);
    expect(createEntryBlockedReason(doc({ usage_count: 1 }), "owner")).toMatch(/en uso/);
  });
});

describe("entryPrefillFromDocument", () => {
  it("usa monto, moneda, fin de periodo, proveedor y restaurante del documento", () => {
    expect(entryPrefillFromDocument(doc({ restaurant_id: "r2" }), "r1")).toEqual({ amount: "1884.00", currency: "MXN", date: "2026-12-31", vendor: "Su Karne", description: "Factura", restaurantId: "r2" });
  });

  it("cae al restaurante de la vista y a la fecha de hoy si faltan datos", () => {
    const p = entryPrefillFromDocument(doc({ amount: null, currency: null, period_from: null, period_to: null, title: null }), "r1");
    expect(p).toMatchObject({ amount: "", currency: null, restaurantId: "r1", description: "Su Karne" });
    expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("createEntryErrorMessage", () => {
  it("traduce 409, 422, 403 y 404", () => {
    expect(createEntryErrorMessage(new ApiError(409, "x"), "f")).toMatch(/ya respalda otro movimiento/);
    expect(createEntryErrorMessage(new ApiError(422, "Categoría no válida"), "f")).toBe("Categoría no válida");
    expect(createEntryErrorMessage(new ApiError(403, "x"), "f")).toMatch(/rol/);
    expect(createEntryErrorMessage(new ApiError(404, "x"), "f")).toMatch(/ya no existe/);
    expect(createEntryErrorMessage(new ApiError(500, "x"), "fallback")).toBe("fallback");
  });
});
