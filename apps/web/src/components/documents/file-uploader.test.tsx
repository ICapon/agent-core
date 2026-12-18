import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { FileUploader } from "./file-uploader";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/documents/queries", async (orig) => ({ ...(await orig<typeof import("@/lib/documents/queries")>()), uploadDocumentFile: upload }));
const quotaApi = vi.hoisted(() => ({ getDocumentQuota: vi.fn() }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: quotaApi }) }));
const quota = (documents: [number, number], uploads: [number, number] = [0, 200], bytes: [number, number] = [0, 1000]) => ({
  data: { documents: { used: documents[0], limit: documents[1] }, uploads_today: { used: uploads[0], limit: uploads[1] }, bytes: { used: bytes[0], limit: bytes[1] } },
});

const pdf = (name = "a.pdf", size = 10) => new File([new Uint8Array(size)], name, { type: "application/pdf" });
const doc = (id: string) => ({ media_asset_id: id, classification_status: "pending" });
const pick = (files: File[]) => fireEvent.change(screen.getByTestId("document-input"), { target: { files } });

beforeEach(() => {
  vi.clearAllMocks();
  quotaApi.getDocumentQuota.mockResolvedValue(quota([1, 2000]));
});

describe("<FileUploader>", () => {
  it("sube varios archivos y notifica cada documento", async () => {
    upload.mockImplementation(async (_o: string, i: { file: File }, onProgress: (n: number) => void) => {
      onProgress(50);
      return doc(i.file.name);
    });
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="finance_document" restaurantId="r1" onUploaded={onUploaded} />);
    pick([pdf("a.pdf"), pdf("b.pdf")]);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenCalledWith("o1", { file: expect.any(File), kind: "finance_document", restaurantId: "r1" }, expect.any(Function));
    expect(screen.getByText("a.pdf")).toBeInTheDocument();
    expect(screen.getByText("b.pdf")).toBeInTheDocument();
  });

  it("muestra el progreso por archivo mientras sube", async () => {
    let resolve!: (v: unknown) => void;
    upload.mockImplementation((_o: string, _i: unknown, onProgress: (n: number) => void) => {
      onProgress(40);
      return new Promise((r) => (resolve = r));
    });
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={vi.fn()} />);
    pick([pdf("a.pdf")]);
    const bar = await screen.findByRole("progressbar", { name: "Progreso de a.pdf" });
    await waitFor(() => expect(bar).toHaveAttribute("aria-valuenow", "40"));
    resolve(doc("a"));
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
  });

  it("rechaza en el navegador formato y tamaño inválidos sin llamar a la API", async () => {
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={vi.fn()} />);
    pick([new File(["x"], "virus.exe", { type: "application/x-msdownload" }), pdf("grande.pdf", 26 * 1024 * 1024)]);
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect(screen.getByText(/Formato no permitido/)).toBeInTheDocument();
    expect(screen.getByText(/supera 25 MB/)).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it("marca el duplicado (409) y avisa con el id existente", async () => {
    const id = "9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f";
    upload.mockRejectedValue(new ApiError(409, `Este documento ya fue subido (id: ${id})`));
    const onDuplicate = vi.fn();
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={onUploaded} onDuplicate={onDuplicate} />);
    pick([pdf("a.pdf")]);
    expect(await screen.findByText(/ya estaba subido/)).toBeInTheDocument();
    expect(onDuplicate).toHaveBeenCalledWith(id, expect.any(File));
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("muestra el error de la API y permite reintentar", async () => {
    upload.mockRejectedValueOnce(new ApiError(415, "Formato no permitido; se aceptan: pdf")).mockResolvedValueOnce(doc("a"));
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={onUploaded} />);
    pick([pdf("a.pdf")]);
    expect(await screen.findByRole("alert")).toHaveTextContent("se aceptan");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar a.pdf" }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
  });

  it("acepta archivos soltados (drag & drop)", async () => {
    upload.mockResolvedValue(doc("a"));
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={onUploaded} />);
    fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [pdf("drop.pdf")] } });
    await waitFor(() => expect(onUploaded).toHaveBeenCalled());
  });

  it("bloquea la subida cuando la cuota de documentos está agotada", async () => {
    quotaApi.getDocumentQuota.mockResolvedValue(quota([2000, 2000]));
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={vi.fn()} />);
    expect(await screen.findByTestId("quota-notice")).toHaveTextContent(/No se pueden subir más documentos.*documentos/);
    expect(screen.getByRole("button", { name: "Elegir archivos" })).toBeDisabled();
    fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [pdf("x.pdf")] } });
    expect(upload).not.toHaveBeenCalled();
  });

  it("avisa cuando se acerca al límite pero deja subir", async () => {
    quotaApi.getDocumentQuota.mockResolvedValue(quota([1, 2000], [190, 200]));
    upload.mockResolvedValue(doc("a"));
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={onUploaded} />);
    expect(await screen.findByTestId("quota-notice")).toHaveTextContent(/Cerca del límite de subidas en 24 h/);
    pick([pdf("a.pdf")]);
    await waitFor(() => expect(onUploaded).toHaveBeenCalled());
  });

  it("recorta el lote a lo que cabe en la cuota restante", async () => {
    quotaApi.getDocumentQuota.mockResolvedValue(quota([1, 2000], [198, 200]));
    upload.mockResolvedValue(doc("a"));
    const onUploaded = vi.fn();
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={onUploaded} />);
    await screen.findByTestId("quota-notice");
    pick([pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")]);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Solo caben 2 archivos más/)).toBeInTheDocument();
  });

  it("muestra el mensaje claro de un 429 quota_exceeded devuelto por la API", async () => {
    upload.mockRejectedValue(new ApiError(429, "Límite de subidas", { code: "quota_exceeded", quota: "max_uploads_per_day", limit: 200, used: 200 }));
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={vi.fn()} />);
    pick([pdf("a.pdf")]);
    expect(await screen.findByText(/límite de subidas de las últimas 24 horas \(200\)/)).toBeInTheDocument();
  });

  it("muestra el mensaje claro de un 413 quota_exceeded por almacenamiento", async () => {
    upload.mockRejectedValue(new ApiError(413, "x", { code: "quota_exceeded", quota: "max_bytes", limit: 2147483648, used: 2147483648 }));
    renderWithClient(<FileUploader organizationId="o1" kind="report" onUploaded={vi.fn()} />);
    pick([pdf("a.pdf")]);
    expect(await screen.findByText(/máximo de almacenamiento \(2\.0 GB\)/)).toBeInTheDocument();
  });
});
