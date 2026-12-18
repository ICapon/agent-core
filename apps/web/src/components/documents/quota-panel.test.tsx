import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { QuotaPanel, quotaStates, quotaUploadNotice } from "./quota-panel";

const api = vi.hoisted(() => ({ getDocumentQuota: vi.fn() }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ documents: api }) }));

const q = (d: [number, number], b: [number, number], u: [number, number]) => ({
  documents: { used: d[0], limit: d[1] }, bytes: { used: b[0], limit: b[1] }, uploads_today: { used: u[0], limit: u[1] },
});

beforeEach(() => vi.clearAllMocks());

describe("quotaStates / quotaUploadNotice", () => {
  it("marca aviso desde 80 % y superada al 100 %", () => {
    const s = quotaStates(q([1600, 2000], [2147483648, 2147483648], [10, 200]));
    expect(s.find((x) => x.key === "documents")).toMatchObject({ warn: true, exceeded: false });
    expect(s.find((x) => x.key === "bytes")).toMatchObject({ warn: true, exceeded: true, text: "2.00 GB de 2.00 GB" });
    expect(s.find((x) => x.key === "uploads_today")).toMatchObject({ warn: false, exceeded: false });
  });

  it("bloquea si alguna cuota está agotada, avisa si cerca y no dice nada si hay margen", () => {
    expect(quotaUploadNotice(q([2000, 2000], [0, 10], [0, 10])).blocked).toBe(true);
    const near = quotaUploadNotice(q([1, 2000], [0, 10], [190, 200]));
    expect(near.blocked).toBe(false);
    expect(near.message).toMatch(/Cerca del límite/);
    expect(quotaUploadNotice(q([1, 2000], [0, 10], [1, 200]))).toEqual({ blocked: false, message: null });
    expect(quotaUploadNotice(undefined)).toEqual({ blocked: false, message: null });
  });
});

describe("<QuotaPanel>", () => {
  it("muestra uso/límite de documentos, almacenamiento y subidas de hoy", async () => {
    api.getDocumentQuota.mockResolvedValue({ data: q([12, 2000], [5 * 1024 * 1024, 2 * 1024 ** 3], [3, 200]) });
    renderWithClient(<QuotaPanel organizationId="o1" />);
    expect(await screen.findByText("12 de 2000")).toBeInTheDocument();
    expect(screen.getByText("5.0 MB de 2.00 GB")).toBeInTheDocument();
    expect(screen.getByText("3 de 200")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Uso de documentos" })).toHaveAttribute("aria-valuenow", "1");
  });

  it("resalta la cuota agotada", async () => {
    api.getDocumentQuota.mockResolvedValue({ data: q([2000, 2000], [0, 10], [0, 200]) });
    renderWithClient(<QuotaPanel organizationId="o1" />);
    expect(await screen.findByText("Límite alcanzado")).toBeInTheDocument();
  });

  it("no pinta nada si la consulta falla", async () => {
    api.getDocumentQuota.mockRejectedValue(new Error("x"));
    renderWithClient(<QuotaPanel organizationId="o1" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByLabelText("Cuotas de documentos")).not.toBeInTheDocument();
  });
});
