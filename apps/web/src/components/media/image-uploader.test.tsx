import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { ImageUploader } from "./image-uploader";

const mutate = vi.fn();
const state = { isPending: false, progress: 0 };
vi.mock("@/lib/media/queries", async (orig) => ({ ...(await orig<typeof import("@/lib/media/queries")>()), useUploadMedia: () => ({ mutate, ...state }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  state.isPending = false;
  state.progress = 0;
});
const pick = (file: File) => fireEvent.change(screen.getByTestId("image-input"), { target: { files: [file] } });

describe("<ImageUploader>", () => {
  it("rechaza un formato no permitido sin llamar a la API", () => {
    renderWithClient(<ImageUploader organizationId="o" kind="other" onUploaded={vi.fn()} />);
    pick(new File(["x"], "a.svg", { type: "image/svg+xml" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Formato no permitido");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("sube un archivo valido y entrega el asset a onUploaded", () => {
    const onUploaded = vi.fn();
    renderWithClient(<ImageUploader organizationId="o" kind="menu_item" restaurantId="r" onUploaded={onUploaded} />);
    const file = new File([new Uint8Array(5)], "a.png", { type: "image/png" });
    pick(file);
    expect(mutate).toHaveBeenCalledWith({ file, kind: "menu_item", restaurantId: "r", visibility: undefined }, expect.any(Object));
    mutate.mock.calls[0][1].onSuccess({ id: "m1" });
    expect(onUploaded).toHaveBeenCalledWith({ id: "m1" });
  });

  it("muestra el error de la API", async () => {
    renderWithClient(<ImageUploader organizationId="o" kind="other" onUploaded={vi.fn()} />);
    pick(new File([new Uint8Array(5)], "a.png", { type: "image/png" }));
    mutate.mock.calls[0][1].onError(new ApiError(413, "x"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("demasiado grande"));
  });

  it("muestra la barra de progreso mientras sube", () => {
    state.isPending = true;
    state.progress = 40;
    renderWithClient(<ImageUploader organizationId="o" kind="other" onUploaded={vi.fn()} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByRole("button", { name: /Subiendo/ })).toBeDisabled();
  });
});
