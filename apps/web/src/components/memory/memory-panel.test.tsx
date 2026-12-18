import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { renderWithClient } from "@/test/query-wrapper";
import { MemoryPanel } from "./memory-panel";

const api = { memories: { listMemories: vi.fn(), createMemory: vi.fn(), updateMemory: vi.fn(), deleteMemory: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mem = (id: string, content: string, over = {}) => ({ id, content, kind: "rule", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  api.memories.listMemories.mockResolvedValue({ data: { items: [mem("m1", "Responder siempre en español"), mem("m2", "Cierra los lunes", { kind: "fact" })], next_cursor: null } });
});

describe("MemoryPanel", () => {
  it("lista las memorias", async () => {
    renderWithClient(<MemoryPanel />);
    expect(await screen.findByText("Responder siempre en español")).toBeInTheDocument();
    expect(screen.getByText("Cierra los lunes")).toBeInTheDocument();
    expect(api.memories.listMemories).toHaveBeenCalledWith(expect.objectContaining({ cursor: null }));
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
    expect(await screen.findByText("Responder siempre en español")).toBeInTheDocument();
  });

  it("filtra por tipo", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("Responder siempre en español");
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "fact");
    await waitFor(() => expect(api.memories.listMemories).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "fact" })));
  });

  it("crea una memoria y muestra el error 422 del backend", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("Responder siempre en español");
    await userEvent.click(screen.getByRole("button", { name: /Nueva memoria/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Contenido"), "Llamar a juan@x.com");
    api.memories.createMemory.mockRejectedValueOnce(new ApiError(422, "Value error, La memoria no debe contener datos personales (correos o telefonos)"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("datos personales");
    api.memories.createMemory.mockResolvedValueOnce({ data: mem("m3", "x") });
    await userEvent.clear(within(dialog).getByLabelText("Contenido"));
    await userEvent.type(within(dialog).getByLabelText("Contenido"), "Regla nueva");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.memories.createMemory).toHaveBeenLastCalledWith({ memoryCreate: { content: "Regla nueva", kind: "rule" } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("bloquea contenido de mas de 500 caracteres", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("Responder siempre en español");
    await userEvent.click(screen.getByRole("button", { name: /Nueva memoria/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByLabelText("Contenido"));
    await userEvent.paste("a".repeat(501));
    expect(within(dialog).getByRole("button", { name: "Guardar" })).toBeDisabled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("501/500");
  });

  it("edita una memoria", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("Responder siempre en español");
    await userEvent.click(screen.getAllByRole("button", { name: "Editar memoria" })[0]);
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText("Contenido");
    expect(field).toHaveValue("Responder siempre en español");
    api.memories.updateMemory.mockResolvedValueOnce({ data: mem("m1", "Nuevo") });
    await userEvent.clear(field);
    await userEvent.type(field, "Nuevo");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.memories.updateMemory).toHaveBeenCalledWith({ memoryId: "m1", memoryPatch: { content: "Nuevo", kind: "rule" } }));
  });

  it("pide confirmacion antes de borrar y muestra 404", async () => {
    renderWithClient(<MemoryPanel />);
    await screen.findByText("Responder siempre en español");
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
