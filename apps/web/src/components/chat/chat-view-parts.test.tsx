import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/chat/agent-chat";
import { renderWithClient } from "@/test/query-wrapper";
import { ChatView } from "./chat-view";

vi.mock("@/lib/restaurants/active-restaurant", () => ({
  useActiveRestaurant: () => ({ restaurant: { id: "r1", name: "Taquería" }, restaurantId: "r1", setRestaurantId: () => {}, isLoading: false, restaurants: [] }),
}));
vi.mock("sonner", () => ({ toast: { info: vi.fn() } }));
const sendMessage = vi.fn();
vi.mock("@/lib/chat/agent-chat", async (orig) => ({ ...(await orig<typeof import("@/lib/chat/agent-chat")>()), sendMessage: (...a: unknown[]) => sendMessage(...a) }));
const getProposal = vi.fn();
vi.mock("@/lib/proposals/api", () => ({ getProposalsApi: () => ({ getProposal, approveProposal: vi.fn(), rejectProposal: vi.fn() }) }));
vi.mock("@/lib/http/client", () => ({ getApis: () => ({ messages: { listConversationMessages: vi.fn() } }) }));

async function* events(...evs: StreamEvent[]) {
  for (const e of evs) yield e;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/app/chat");
  vi.clearAllMocks();
});

describe("ChatView con partes tipadas", () => {
  it("renderiza tool call + resultado y la tarjeta de propuesta del evento interrupt", async () => {
    getProposal.mockResolvedValue({
      data: {
        id: "p1", kind: "price_change", status: "pending", restaurant_id: "r1", conversation_id: "c1", summary: "Subir 10%",
        before: { precio: 100 }, after: { precio: 110 }, created_by: "a", decided_by: null, decided_at: null, decision_note: null,
        expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: "", updated_at: "",
      },
    });
    sendMessage.mockReturnValue(
      events(
        { event: "meta", data: { conversation_id: "c1", user_message_id: "u", user_seq: 1 } },
        { event: "delta", data: { text: "Reviso el menú." } },
        { event: "tool_call", data: { type: "tool_call", id: "t1", name: "get_menu", args: {} } as never },
        { event: "tool_result", data: { type: "tool_result", id: "t1", name: "get_menu", ok: true, summary: "12 productos", ref: null } as never },
        { event: "interrupt", data: { proposal_id: "p1", kind: "price_change" } },
        { event: "title", data: { conversation_id: "c1", title: "Precios" } },
        { event: "usage", data: { model: "m", input_tokens: 1, output_tokens: 1, latency_ms: 1 } },
        { event: "done", data: { message_id: "m", seq: 2, conversation_id: "c1" } },
      ),
    );
    const user = userEvent.setup();
    renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "sube precios");
    await user.click(screen.getByTestId("chat-send"));

    expect(await screen.findByText("Reviso el menú.")).toBeInTheDocument();
    expect(screen.getByTestId("tool-card")).toHaveAttribute("data-state", "ok");
    expect(screen.getByText("12 productos")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("proposal-card")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Aprobar/ })).toBeEnabled();
    expect(screen.getByTestId("chat-message-assistant")).toHaveAttribute("data-status", "complete");
  });
});
