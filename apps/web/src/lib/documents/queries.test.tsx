import { act, renderHook, waitFor } from "@testing-library/react";
import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryWrapper } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { documentErrorMessage, duplicateDocumentId, quotaExceeded, resolveContentType, useDocument, useDocumentQuota, uploadDocumentFile, useDocuments, useDocumentsByIds, validateDocumentFile } from "./queries";

const docs = { listDocuments: vi.fn(), getDocument: vi.fn(), getDocumentQuota: vi.fn() };
const media = { createMediaUpload: vi.fn(), completeMediaUpload: vi.fn() };
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: docs, media }) }));
vi.mock("axios", async (orig) => ({ ...(await orig<typeof import("axios")>()), default: { post: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

describe("validateDocumentFile / resolveContentType", () => {
  it("acepta los formatos del contrato y rechaza el resto", () => {
    expect(validateDocumentFile(file("a.pdf", "application/pdf"))).toBeNull();
    expect(validateDocumentFile(file("a.png", "image/png"))).toBeNull();
    expect(validateDocumentFile(file("a.exe", "application/x-msdownload"))).toMatch(/Formato no permitido/);
    expect(validateDocumentFile(file("a.xlsm", "application/vnd.ms-excel.sheet.macroEnabled.12"))).toMatch(/Formato no permitido/);
    expect(validateDocumentFile(file("a.pdf", "application/pdf", 0))).toMatch(/vacío/);
  });

  it("aplica 25 MB a documentos y 10 MB a imágenes", () => {
    expect(validateDocumentFile(file("a.pdf", "application/pdf", 26 * 1024 * 1024))).toMatch(/25 MB/);
    expect(validateDocumentFile(file("a.pdf", "application/pdf", 24 * 1024 * 1024))).toBeNull();
    expect(validateDocumentFile(file("a.jpg", "image/jpeg", 11 * 1024 * 1024))).toMatch(/10 MB/);
  });

  it("deduce el MIME de csv por extensión cuando el navegador manda vacío o excel", () => {
    expect(resolveContentType(file("ventas.csv", ""))).toBe("text/csv");
    expect(resolveContentType(file("ventas.csv", "application/vnd.ms-excel"))).toBe("text/csv");
    expect(resolveContentType(file("a.pdf", "application/pdf"))).toBe("application/pdf");
    expect(validateDocumentFile(file("ventas.csv", ""))).toBeNull();
  });

  it("acepta .xls (Excel 97-2003) con MIME excel, genérico o vacío, y mantiene 25 MB", () => {
    expect(resolveContentType(file("ventas.xls", "application/vnd.ms-excel"))).toBe("application/vnd.ms-excel");
    expect(resolveContentType(file("ventas.xls", ""))).toBe("application/vnd.ms-excel");
    expect(resolveContentType(file("ventas.xls", "application/octet-stream"))).toBe("application/vnd.ms-excel");
    expect(validateDocumentFile(file("ventas.xls", "application/vnd.ms-excel"))).toBeNull();
    expect(validateDocumentFile(file("ventas.xls", "application/vnd.ms-excel", 26 * 1024 * 1024))).toMatch(/25 MB/);
    expect(validateDocumentFile(file("ventas.xls", "application/vnd.ms-excel", 24 * 1024 * 1024))).toBeNull();
  });

  it("no confunde csv con xls y sigue rechazando .doc y otros con MIME excel", () => {
    expect(resolveContentType(file("ventas.csv", "application/vnd.ms-excel"))).toBe("text/csv");
    expect(validateDocumentFile(file("a.doc", "application/msword"))).toMatch(/Formato no permitido/);
    expect(validateDocumentFile(file("a.doc", "application/vnd.ms-excel"))).toMatch(/Formato no permitido/);
    expect(validateDocumentFile(file("a.xlsm", "application/vnd.ms-excel"))).toMatch(/Formato no permitido/);
    expect(validateDocumentFile(file("a.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))).toBeNull();
  });
});

describe("duplicateDocumentId / documentErrorMessage", () => {
  it("extrae el id del 409 de duplicado", () => {
    const id = "9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f";
    expect(duplicateDocumentId(new ApiError(409, `Este documento ya fue subido (id: ${id})`))).toBe(id);
    expect(duplicateDocumentId(new ApiError(409, "otra cosa"))).toBeNull();
    expect(duplicateDocumentId(new ApiError(422, `(id: ${id})`))).toBeNull();
  });

  it("traduce los errores por estado", () => {
    expect(documentErrorMessage(new ApiError(403, "x"))).toMatch(/rol/);
    expect(documentErrorMessage(new ApiError(415, "Formato no permitido; se aceptan: pdf"))).toMatch(/se aceptan/);
    expect(documentErrorMessage(new ApiError(409, "Aún se está clasificando"))).toBe("Aún se está clasificando");
    expect(documentErrorMessage(new Error("x"))).toMatch(/Inténtalo/);
  });
});

describe("queries", () => {
  it("lista con filtros, organización y nombres del client", async () => {
    docs.listDocuments.mockResolvedValue({ data: { items: [], total: 0 } });
    const { result } = renderHook(() => useDocuments("org-1", { category: "contract", classificationStatus: "needs_review", q: "kar", limit: 10 }), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(docs.listDocuments).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org-1", category: "contract", classificationStatus: "needs_review", q: "kar", limit: 10 }));
  });

  it("no consulta sin organización", () => {
    renderHook(() => useDocuments(null), { wrapper: queryWrapper() });
    expect(docs.listDocuments).not.toHaveBeenCalled();
  });

  it("useDocumentsByIds consulta un documento por id", async () => {
    docs.getDocument.mockImplementation(async ({ documentId }: { documentId: string }) => ({ data: { media_asset_id: documentId, classification_status: "classified" } }));
    const { result } = renderHook(() => useDocumentsByIds("org-1", ["a", "b"]), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.every((r) => r.isSuccess)).toBe(true));
    expect(docs.getDocument).toHaveBeenCalledTimes(2);
  });

  it("sube en 4 pasos: presign, POST a S3 sin credenciales (file al final), complete y getDocument", async () => {
    media.createMediaUpload.mockResolvedValue({ data: { asset_id: "a-1", url: "https://s3.test/b", fields: { key: "k", Policy: "p" }, expires_in: 300 } });
    media.completeMediaUpload.mockResolvedValue({ data: { id: "a-1", status: "ready" } });
    docs.getDocument.mockResolvedValue({ data: { media_asset_id: "a-1", classification_status: "pending" } });
    vi.mocked(axios.post).mockResolvedValue({ status: 204 });
    const progress = vi.fn();
    const doc = await act(() => uploadDocumentFile("org-1", { file: file("f.pdf", "application/pdf"), kind: "finance_document", restaurantId: "r1" }, progress));
    expect(doc.media_asset_id).toBe("a-1");
    expect(media.createMediaUpload).toHaveBeenCalledWith({
      organizationId: "org-1",
      createMediaUploadDto: { kind: "finance_document", content_type: "application/pdf", size_bytes: 10, filename: "f.pdf", restaurant_id: "r1" },
    });
    const [url, form, cfg] = vi.mocked(axios.post).mock.calls[0] as unknown as [string, FormData, { withCredentials: boolean }];
    expect(url).toBe("https://s3.test/b");
    expect(cfg.withCredentials).toBe(false);
    expect([...form.keys()]).toEqual(["key", "Policy", "file"]);
    expect(progress).toHaveBeenCalledWith(100);
  });

  it("si S3 falla no llama a complete", async () => {
    media.createMediaUpload.mockResolvedValue({ data: { asset_id: "a-1", url: "https://s3.test/b", fields: {}, expires_in: 300 } });
    vi.mocked(axios.post).mockRejectedValue(new Error("net"));
    await expect(uploadDocumentFile("org-1", { file: file("f.pdf", "application/pdf"), kind: "report" }, vi.fn())).rejects.toMatchObject({ status: 0 });
    expect(media.completeMediaUpload).not.toHaveBeenCalled();
  });
});

describe("cuotas (413/429 quota_exceeded)", () => {
  it("reconoce el error estructurado y lo traduce por cuota", () => {
    const e413 = new ApiError(413, "x", { code: "quota_exceeded", quota: "max_documents", limit: 2000, used: 2000 });
    expect(quotaExceeded(e413)).toEqual({ quota: "max_documents", limit: 2000, used: 2000 });
    expect(documentErrorMessage(e413)).toMatch(/máximo de documentos \(2000\)/);
    expect(documentErrorMessage(new ApiError(429, "x", { code: "quota_exceeded", quota: "max_uploads_per_day", limit: 200, used: 200 }))).toMatch(/24 horas \(200\)/);
    expect(documentErrorMessage(new ApiError(413, "x", { code: "quota_exceeded", quota: "max_bytes", limit: 2 * 1024 ** 3, used: 0 }))).toMatch(/2\.0 GB/);
  });

  it("un 413 sin code sigue siendo «archivo demasiado grande» y un 429 genérico no se confunde", () => {
    expect(quotaExceeded(new ApiError(413, "x"))).toBeNull();
    expect(documentErrorMessage(new ApiError(413, "x"))).toMatch(/demasiado grande/);
    expect(documentErrorMessage(new ApiError(429, "x"))).toMatch(/Demasiadas subidas/);
  });

  it("useDocumentQuota consulta el endpoint de la organización", async () => {
    docs.getDocumentQuota.mockResolvedValue({ data: { documents: { used: 3, limit: 2000 }, bytes: { used: 1, limit: 2 }, uploads_today: { used: 0, limit: 200 } } });
    const { result } = renderHook(() => useDocumentQuota("org-1"), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(docs.getDocumentQuota).toHaveBeenCalledWith({ organizationId: "org-1" });
  });

  it("useDocument no reintenta ante 404 (documento sensible/ajeno)", async () => {
    docs.getDocument.mockRejectedValue(new ApiError(404, "no"));
    const { result } = renderHook(() => useDocument("org-1", "d1"), { wrapper: queryWrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(docs.getDocument).toHaveBeenCalledTimes(1);
  });

  it("el 404/403 explica la visibilidad de categorías sensibles", () => {
    expect(documentErrorMessage(new ApiError(404, "x"))).toMatch(/sensible/);
    expect(documentErrorMessage(new ApiError(403, "x"))).toMatch(/sensibles/);
  });
});
