import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { DOCUMENT_KINDS } from "@/lib/documents/types";
import { MEDIA_KINDS } from "@/lib/media/types";
import { KIND_LABELS } from "./kind-labels";
import { MediaGrid } from "./media-grid";
import { MediaPicker } from "./media-picker";

const list = vi.fn();
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ media: { listMedia: list } }) }));

const asset = (over: Record<string, unknown> = {}) => ({
  id: "m1", organization_id: "o1", restaurant_id: null, kind: "marketing_post", status: "ready", content_type: "image/png", size_bytes: 2048, checksum_sha256: null,
  width: 10, height: 5, original_filename: "promo.png", visibility: "private", variants: {}, usage_count: 0, url: "https://img.test/m1.png", created_at: "", uploaded_at: "", ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue({ data: { items: [asset()], total: 1 } });
});

describe("aislamiento de kinds de documento en Imágenes", () => {
  it("MEDIA_KINDS y las etiquetas de imagen no incluyen kinds de documento", () => {
    for (const k of DOCUMENT_KINDS) {
      expect(MEDIA_KINDS as readonly string[]).not.toContain(k);
      expect(Object.keys(KIND_LABELS)).not.toContain(k);
    }
  });

  it("MediaPicker no ofrece kinds de documento: no filtra por ellos y solo pide imágenes a media", async () => {
    renderWithClient(<MediaPicker organizationId="o1" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Elegir de la biblioteca" }));
    await waitFor(() => expect(list).toHaveBeenCalled());
    const params = list.mock.calls[0][0] as { kind?: string };
    expect(DOCUMENT_KINDS as readonly string[]).not.toContain(params.kind);
    // No hay ningún control de tipo con opciones de documento.
    for (const k of DOCUMENT_KINDS) expect(screen.queryByRole("option", { name: new RegExp(k) })).not.toBeInTheDocument();
  });

  it("MediaGrid no se rompe con un kind desconocido (cambio mínimo de A) y muestra el kind crudo", () => {
    renderWithClient(<MediaGrid items={[asset({ kind: "finance_document" }) as never]} />);
    expect(screen.getByText(/finance_document/)).toBeInTheDocument();
  });
});
