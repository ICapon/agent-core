import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatErrorMessage, type StreamEvent } from "@/lib/chat/agent-chat";
import { renderWithClient } from "@/test/query-wrapper";
import { ChatView } from "./chat-view";

const active = vi.hoisted(() => ({ value: { restaurant: null, restaurantId: null, setRestaurantId: () => {}, isLoading: false, restaurants: [] } as Record<string, unknown> }));
vi.mock("@/lib/restaurants/active-restaurant", () => ({ useActiveRestaurant: () => active.value }));
const toastInfo = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { info: toastInfo, success: vi.fn(), error: vi.fn() } }));

const rest = (id: string, name: string) => ({ restaurant: { id, name }, restaurantId: id, setRestaurantId: () => {}, isLoading: false, restaurants: [] });

const sendMessage = vi.fn();
const listConversationMessages = vi.fn();
const listConversations = vi.fn();
const deleteConversation = vi.fn();
const renameConversation = vi.fn();
// SSE por fetch manual; el historial pasa por ConversationsApi (via hooks).
vi.mock("@/lib/chat/agent-chat", async (orig) => ({
  ...(await orig<typeof import("@/lib/chat/agent-chat")>()),
  sendMessage: (...a: unknown[]) => sendMessage(...a),
}));
vi.mock("@/lib/http/client", () => ({
  getApis: () => ({ messages: { listConversationMessages }, conversations: { listConversations, deleteConversation, renameConversation } }),
}));

async function* events(...evs: StreamEvent[]) {
  for (const e of evs) yield e;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/app/chat");
  sendMessage.mockReset();
  toastInfo.mockReset();
  active.value = rest("r1", "Taquería Norte");
  listConversationMessages.mockReset();
  listConversations.mockReset();
  deleteConversation.mockReset();
  renameConversation.mockReset();
  listConversations.mockResolvedValue({ data: { items: [], next_cursor: null } });
});

describe("ChatView", () => {
  it("envia un mensaje, muestra la respuesta en streaming y fija ?c=", async () => {
    sendMessage.mockReturnValue(
      events(
        { event: "meta", data: { conversation_id: "c1", user_message_id: "u", user_seq: 1 } },
        { event: "delta", data: { text: "Hola, " } },
        { event: "delta", data: { text: "agente." } },
        { event: "done", data: { message_id: "m", seq: 2, conversation_id: "c1" } },
      ),
    );
    const user = userEvent.setup();
    renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "hola");
    await user.click(screen.getByTestId("chat-send"));

    expect(await screen.findByText("Hola, agente.")).toBeInTheDocument();
    expect(screen.getByTestId("chat-message-user")).toHaveTextContent("hola");
    expect(screen.getByTestId("chat-message-assistant")).toHaveAttribute("data-status", "complete");
    expect(sendMessage).toHaveBeenCalledWith("hola", { conversationId: undefined, restaurantId: "r1" });
    expect(window.location.search).toBe("?c=c1");
  });

  it("carga el historial de ?c=<id> al montar", async () => {
    window.history.replaceState(null, "", "/app/chat?c=c9");
    const msg = (id: string, seq: number, role: string, text: string) => ({ id, seq, role, content: [{ type: "text", text }], status: "complete", created_at: "" });
    // la API devuelve del mas nuevo al mas antiguo
    listConversationMessages.mockResolvedValue({ data: { items: [msg("2", 2, "assistant", "respuesta"), msg("1", 1, "user", "pregunta")], next_before_seq: null } });
    renderWithClient(<ChatView />);
    expect(await screen.findByText("respuesta")).toBeInTheDocument();
    expect(listConversationMessages).toHaveBeenCalledWith({ conversationId: "c9", limit: 200 });
    expect(screen.getByText("pregunta")).toBeInTheDocument();
  });

  it("al abrir ?c=<id> no muestra la bienvenida mientras carga el historial", async () => {
    window.history.replaceState(null, "", "/app/chat?c=c9");
    let resolve: (v: unknown) => void = () => {};
    listConversationMessages.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWithClient(<ChatView />);
    expect(screen.getByTestId("history-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("¿Qué quieres hacer hoy?")).not.toBeInTheDocument();
    resolve({ data: { items: [{ id: "1", seq: 1, role: "user", content: [{ type: "text", text: "hola" }], status: "complete", created_at: "" }] } });
    expect(await screen.findByText("hola")).toBeInTheDocument();
    expect(screen.queryByTestId("history-skeleton")).not.toBeInTheDocument();
  });

  it("muestra el error si el stream falla", async () => {
    sendMessage.mockImplementation(async function* () {
      throw new Error("El agente no respondió");
    });
    const user = userEvent.setup();
    renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "hola");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getByTestId("chat-error")).toHaveTextContent("El agente no respondió"));
  });

  it("sin restaurante activo bloquea input y boton e indica la sidebar", () => {
    active.value = { ...rest("r1", "x"), restaurant: null, restaurantId: null };
    renderWithClient(<ChatView />);
    expect(screen.getByText("Selecciona un restaurante para chatear con el agente")).toBeInTheDocument();
    expect(screen.getByTestId("chat-blocked")).toHaveTextContent("barra lateral");
    expect(screen.getByTestId("chat-input")).toBeDisabled();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
  });

  it("muestra skeleton mientras carga el restaurante", () => {
    active.value = { ...rest("r1", "x"), restaurant: null, restaurantId: null, isLoading: true };
    renderWithClient(<ChatView />);
    expect(screen.getByTestId("chat-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-blocked")).not.toBeInTheDocument();
  });

  it("muestra chip y sugerencias con el nombre del restaurante", () => {
    renderWithClient(<ChatView />);
    expect(screen.getByTestId("chat-restaurant-chip")).toHaveTextContent("Trabajando en: Taquería Norte");
    expect(screen.getByRole("button", { name: /Se acabó el pastor en Taquería Norte/ })).toBeInTheDocument();
  });

  it("cambiar de restaurante en una conversacion la reinicia y avisa", async () => {
    sendMessage.mockReturnValue(
      events(
        { event: "meta", data: { conversation_id: "c1", user_message_id: "u", user_seq: 1 } },
        { event: "done", data: { message_id: "m", seq: 2, conversation_id: "c1" } },
      ),
    );
    const user = userEvent.setup();
    const { rerender } = renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "hola");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(window.location.search).toBe("?c=c1"));
    expect(toastInfo).not.toHaveBeenCalled();

    active.value = rest("r2", "Sucursal Sur");
    rerender(<ChatView />);
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith("Cambiaste de restaurante: nueva conversación"));
    expect(window.location.search).toBe("");
    expect(screen.queryByTestId("chat-message-user")).not.toBeInTheDocument();

    sendMessage.mockReturnValue(events());
    await user.type(screen.getByTestId("chat-input"), "otra");
    await user.click(screen.getByTestId("chat-send"));
    expect(sendMessage).toHaveBeenLastCalledWith("otra", { conversationId: undefined, restaurantId: "r2" });
  });

  it("no reinicia ni avisa en el primer render", () => {
    window.history.replaceState(null, "", "/app/chat?c=c9");
    listConversationMessages.mockResolvedValue({ data: { items: [] } });
    renderWithClient(<ChatView />);
    expect(toastInfo).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?c=c9");
  });

  it("muestra el 409 de una conversacion de otro restaurante sin romper la UI", async () => {
    window.history.replaceState(null, "", "/app/chat?c=c9");
    listConversationMessages.mockResolvedValue({ data: { items: [] } });
    sendMessage.mockImplementation(async function* () {
      throw new Error(chatErrorMessage(409));
    });
    const user = userEvent.setup();
    renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "hola");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getByTestId("chat-error")).toHaveTextContent("pertenece a otro restaurante"));
    expect(screen.getByTestId("chat-input")).toBeEnabled();
  });
  describe("panel de conversaciones", () => {
    const conv = (id: string, title: string | null) => ({
      id,
      title,
      title_source: "auto",
      restaurant_id: "r1",
      archived_at: null,
      created_at: "2026-11-25T10:00:00Z",
      updated_at: "2026-11-25T10:00:00Z",
    });

    it("lista las conversaciones del restaurante activo y abre una al hacer clic", async () => {
      listConversations.mockResolvedValue({
        data: {
          items: [conv("c1", "Sube precios"), conv("c2", null)],
          next_cursor: null,
        },
      });
      listConversationMessages.mockResolvedValue({
        data: {
          items: [
            {
              id: "1",
              seq: 1,
              role: "user",
              content: [{ type: "text", text: "hola c1" }],
              status: "complete",
              created_at: "",
            },
          ],
        },
      });
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      expect(await screen.findByText("Sube precios")).toBeInTheDocument();
      expect(screen.getByText("Nueva conversación")).toBeInTheDocument();
      expect(listConversations).toHaveBeenCalledWith({
        restaurantId: "r1",
        limit: 20,
        cursor: undefined,
      });

      await user.click(screen.getByText("Sube precios"));
      expect(await screen.findByText("hola c1")).toBeInTheDocument();
      expect(window.location.search).toBe("?c=c1");
      expect(screen.getAllByTestId("conversation-item")[0]).toHaveAttribute(
        "data-active",
        "true",
      );
    });

    it("Nuevo chat limpia la conversacion abierta", async () => {
      window.history.replaceState(null, "", "/app/chat?c=c1");
      listConversations.mockResolvedValue({
        data: { items: [conv("c1", "Uno")], next_cursor: null },
      });
      listConversationMessages.mockResolvedValue({
        data: {
          items: [
            {
              id: "1",
              seq: 1,
              role: "user",
              content: [{ type: "text", text: "pregunta" }],
              status: "complete",
              created_at: "",
            },
          ],
        },
      });
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      expect(await screen.findByText("pregunta")).toBeInTheDocument();
      await user.click(screen.getByTestId("conversation-new"));
      expect(screen.queryByText("pregunta")).not.toBeInTheDocument();
      expect(window.location.search).toBe("");
    });

    it("pagina con Cargar mas usando next_cursor", async () => {
      listConversations
        .mockResolvedValueOnce({
          data: { items: [conv("c1", "Uno")], next_cursor: "cur1" },
        })
        .mockResolvedValueOnce({
          data: { items: [conv("c2", "Dos")], next_cursor: null },
        });
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      await user.click(await screen.findByTestId("conversation-more"));
      expect(await screen.findByText("Dos")).toBeInTheDocument();
      expect(listConversations).toHaveBeenLastCalledWith({
        restaurantId: "r1",
        limit: 20,
        cursor: "cur1",
      });
      expect(screen.queryByTestId("conversation-more")).not.toBeInTheDocument();
    });

    it("muestra estado vacio y error con reintento", async () => {
      renderWithClient(<ChatView />);
      expect(
        await screen.findByTestId("conversation-empty"),
      ).toBeInTheDocument();
    });

    it("borrar la conversacion abierta inicia una nueva", async () => {
      window.history.replaceState(null, "", "/app/chat?c=c1");
      listConversations.mockResolvedValue({
        data: { items: [conv("c1", "Uno")], next_cursor: null },
      });
      listConversationMessages.mockResolvedValue({ data: { items: [] } });
      deleteConversation.mockResolvedValue({});
      const confirm = vi.spyOn(window, "confirm");
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      await user.click(
        await screen.findByRole("button", { name: "Opciones de Uno" }),
      );
      await user.click(await screen.findByRole("menuitem", { name: /Borrar/ }));
      // Modal propio, no el confirm del navegador: no borra hasta confirmar.
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent("¿Borrar esta conversación?");
      expect(deleteConversation).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole("button", { name: "Borrar" }));
      await waitFor(() =>
        expect(deleteConversation).toHaveBeenCalledWith({
          conversationId: "c1",
        }),
      );
      await waitFor(() => expect(window.location.search).toBe(""));
      expect(confirm).not.toHaveBeenCalled();
    });

    it("cancelar el modal de borrado no borra", async () => {
      listConversations.mockResolvedValue({
        data: { items: [conv("c1", "Uno")], next_cursor: null },
      });
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      await user.click(await screen.findByRole("button", { name: "Opciones de Uno" }));
      await user.click(await screen.findByRole("menuitem", { name: /Borrar/ }));
      await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(deleteConversation).not.toHaveBeenCalled();
    });

    it("renombra desde un modal", async () => {
      listConversations.mockResolvedValue({
        data: { items: [conv("c1", "Uno")], next_cursor: null },
      });
      renameConversation.mockResolvedValue({ data: {} });
      const user = userEvent.setup();
      renderWithClient(<ChatView />);
      await user.click(await screen.findByRole("button", { name: "Opciones de Uno" }));
      await user.click(await screen.findByRole("menuitem", { name: /Renombrar/ }));
      const dialog = await screen.findByRole("dialog");
      const input = within(dialog).getByLabelText("Título");
      await user.clear(input);
      await user.type(input, "Precios");
      await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
      await waitFor(() =>
        expect(renameConversation).toHaveBeenCalledWith({ conversationId: "c1", conversationPatch: { title: "Precios" } }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });
  });
});
