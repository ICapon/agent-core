import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { renderWithClient } from "@/test/query-wrapper";
import { MemoryPanel } from "./memory-panel";

const api = { memories: { listMemories: vi.fn(), createMemory: vi.fn(), updateMemory: vi.fn(), deleteMemory: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/restaurants/active-restaurant", () => ({
  useActiveRestaurant: () => ({ restaurant: { id: "r1", name: "Taquería Norte" }, restaurantId: "r1", isLoading: false, restaurants: [], setRestaurantId: () => {} }),
}));

const mem = (id: string, content: string, over = {}) => ({ id, content, kind: "rule", scope: "tenant", restaurant_id: null, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  api.memories.listMemories.mockResolvedValue({ data: { items: [mem("m1", "No subir precios en DiDi"), mem("m2", "Cierra los lunes", { kind: "fact", scope: "restaurant", restaurant_id: "r1" })], next_cursor: null } });
});

describe("MemoryPanel", () => {
  it("lista memorias del restaurante activo con sus etiquetas", async () => {
    renderWithClient(<MemoryPanel />);
    expect(await screen.findByText("No subir precios en DiDi")).toBeInTheDocument();
    expect(screen.getByText("Cierra los lunes")).toBeInTheDocument();
    expect(api.memories.listMemories).toHaveBeenCalledWith(expect.objectContaining({ restaurantId: "r1", includeTenant: true }));
  });

  it("muestra estado vacio y de error con reintento", async () => {
    api.memories.listMemories.mockResolvedValueOnce({ data: { items: [], next_cursor: null } });
    const { unmount } = renderWithClient(<MemoryPanel />);
    expect(await screen.findByText("Aún no hay memorias.")).toBeInTheDocument();
    unmount();
    api.memories.listMemories.mockRejectedValueOnce(new ApiError(500, "x"));
    renderWithClient(<MemoryPanel />);
    expect(await screen.findByText("No se pudieron cargar las memorias.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("No subir precios en DiDi")).toBeInTheDocument();
  });

  it("filtra por tipo y alcance", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("No subir precios en DiDi");
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "fact");
    await waitFor(() => expect(api.memories.listMemories).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "fact" })));
    await userEvent.selectOptions(screen.getByLabelText("Alcance"), "all");
    await waitFor(() => expect(api.memories.listMemories).toHaveBeenLastCalledWith(expect.objectContaining({ restaurantId: undefined })));
  });

  it("crea una memoria y muestra el error 422 del backend", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("No subir precios en DiDi");
    await userEvent.click(screen.getByRole("button", { name: /Nueva memoria/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Contenido"), "Llamar a juan@x.com");
    api.memories.createMemory.mockRejectedValueOnce(new ApiError(422, "Value error, La memoria no debe contener datos personales (correos o telefonos)"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("datos personales");
    api.memories.createMemory.mockResolvedValueOnce({ data: mem("m3", "x") });
    await userEvent.clear(within(dialog).getByLabelText("Contenido"));
    await userEvent.type(within(dialog).getByLabelText("Contenido"), "Regla nueva");
    await userEvent.selectOptions(within(dialog).getByLabelText("Alcance"), "tenant");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.memories.createMemory).toHaveBeenLastCalledWith({ memoryCreate: { content: "Regla nueva", kind: "rule", restaurant_id: null } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("bloquea contenido de mas de 500 caracteres", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("No subir precios en DiDi");
    await userEvent.click(screen.getByRole("button", { name: /Nueva memoria/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByLabelText("Contenido"));
    await userEvent.paste("a".repeat(501));
    expect(within(dialog).getByRole("button", { name: "Guardar" })).toBeDisabled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("501/500");
  });

  it("edita una memoria", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("No subir precios en DiDi");
    await userEvent.click(screen.getAllByRole("button", { name: "Editar memoria" })[0]);
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText("Contenido");
    expect(field).toHaveValue("No subir precios en DiDi");
    api.memories.updateMemory.mockResolvedValueOnce({ data: mem("m1", "Nuevo") });
    await userEvent.clear(field);
    await userEvent.type(field, "Nuevo");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.memories.updateMemory).toHaveBeenCalledWith({ memoryId: "m1", memoryPatch: { content: "Nuevo", kind: "rule" } }));
  });

  it("pide confirmacion antes de borrar y muestra 404", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("No subir precios en DiDi");
    await userEvent.click(screen.getAllByRole("button", { name: "Borrar memoria" })[0]);
    expect(api.memories.deleteMemory).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    api.memories.deleteMemory.mockRejectedValueOnce(new ApiError(404, "Memoria no encontrada"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Borrar" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("ya no existe");
    api.memories.deleteMemory.mockResolvedValueOnce({});
    await userEvent.click(within(dialog).getByRole("button", { name: "Borrar" }));
    await waitFor(() => expect(api.memories.deleteMemory).toHaveBeenCalledTimes(2));
    expect(api.memories.deleteMemory).toHaveBeenCalledWith({ memoryId: "m1" });
  });
});
