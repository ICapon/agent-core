import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { ApiError } from "@/lib/http/errors";
import { MediaLibraryView } from "./media-library-view";
import { MediaPicker } from "./media-picker";

const asset = (over: Record<string, unknown> = {}) => ({
  id: "m1", organization_id: "o1", restaurant_id: null, kind: "marketing_post", status: "ready", content_type: "image/png", size_bytes: 2048, checksum_sha256: null,
  width: 10, height: 5, original_filename: "promo.png", visibility: "private", variants: {}, usage_count: 0, url: "https://img.test/m1.png", created_at: "", uploaded_at: "", ...over,
});
const list = vi.fn();
const del = vi.fn();
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ media: { listMedia: list, deleteMedia: del } }) }));
vi.mock("@/lib/clients/queries", () => ({ useRestaurant: () => ({ isLoading: false, isError: false, data: { id: "r1", organization_id: "o1", name: "Birria" } }) }));
vi.mock("./image-uploader", () => ({ ImageUploader: ({ kind }: { kind: string }) => <div data-testid="uploader">{kind}</div> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue({ data: { items: [asset(), asset({ id: "m2", original_filename: "usada.png", usage_count: 2 })], total: 2 } });
});

describe("<MediaLibraryView>", () => {
  it("lista las imágenes y deshabilita borrar las que están en uso", async () => {
    renderWithClient(<MediaLibraryView restaurantId="r1" />);
    expect(await screen.findByText("promo.png")).toBeInTheDocument();
    expect(screen.getByText("En uso (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Borrar usada.png" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Borrar promo.png" })).toBeEnabled();
  });

  it("usa la miniatura (thumb) cuando existe y la URL original si no", async () => {
    list.mockResolvedValue({ data: { items: [asset({ variants: { thumb: { key: "k", w: 320, h: 320, url: "https://img.test/thumb.webp" } } }), asset({ id: "m2", original_filename: "vieja.png" })], total: 2 } });
    renderWithClient(<MediaLibraryView restaurantId="r1" />);
    expect(await screen.findByAltText("promo.png")).toHaveAttribute("src", "https://img.test/thumb.webp");
    expect(screen.getByAltText("vieja.png")).toHaveAttribute("src", "https://img.test/m1.png");
  });

  it("filtra por tipo con la organización del restaurante", async () => {
    renderWithClient(<MediaLibraryView restaurantId="r1" />);
    await screen.findByText("promo.png");
    fireEvent.change(screen.getByLabelText("Filtrar"), { target: { value: "menu_item" } });
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "o1", kind: "menu_item" })));
  });

  it("borra tras confirmar y muestra el error de la API si falla", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    del.mockRejectedValueOnce(new ApiError(403, "no")).mockResolvedValueOnce({});
    renderWithClient(<MediaLibraryView restaurantId="r1" />);
    await screen.findByText("promo.png");
    fireEvent.click(screen.getByRole("button", { name: "Borrar promo.png" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Tu rol no puede gestionar este tipo de imagen."));
    fireEvent.click(screen.getByRole("button", { name: "Borrar promo.png" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Imagen borrada"));
    expect(del).toHaveBeenCalledWith({ organizationId: "o1", mediaId: "m1" });
  });

  it("no borra si el usuario cancela", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<MediaLibraryView restaurantId="r1" />);
    await screen.findByText("promo.png");
    fireEvent.click(screen.getByRole("button", { name: "Borrar promo.png" }));
    expect(del).not.toHaveBeenCalled();
  });
});

describe("<MediaPicker>", () => {
  it("abre la biblioteca, elige una imagen y la entrega al confirmar", async () => {
    const onSelect = vi.fn();
    renderWithClient(<MediaPicker organizationId="o1" kind={"marketing_post" as never} onSelect={onSelect} />);
    expect(list).not.toHaveBeenCalled(); // no consulta hasta abrir
    fireEvent.click(screen.getByRole("button", { name: "Elegir de la biblioteca" }));
    const confirm = await screen.findByRole("button", { name: "Usar esta imagen" });
    expect(confirm).toBeDisabled();
    fireEvent.click(await screen.findByRole("button", { name: "promo.png" }));
    fireEvent.click(confirm);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "m1" }));
  });
});
