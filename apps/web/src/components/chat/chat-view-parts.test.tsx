import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/chat/agent-chat";
import { renderWithClient } from "@/test/query-wrapper";
import { ChatView } from "./chat-view";

vi.mock("@/lib/organizations/active-organization", () => ({
  useActiveOrganization: () => ({ organization: { id: "o1" }, organizationId: "o1", isLoading: false }),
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
        id: "p1", kind: "meta_post", status: "pending", conversation_id: "c1", summary: "Publicar en Facebook",
        before: {}, after: { message: "Hola mundo", page_name: "Mi página" }, created_by: "a", decided_by: null, decided_at: null, decision_note: null,
        expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: "", updated_at: "",
      },
    });
    sendMessage.mockReturnValue(
      events(
        { event: "meta", data: { conversation_id: "c1", user_message_id: "u", user_seq: 1 } },
        { event: "delta", data: { text: "Reviso tus documentos." } },
        { event: "tool_call", data: { type: "tool_call", id: "t1", name: "list_rules", args: {} } as never },
        { event: "tool_result", data: { type: "tool_result", id: "t1", name: "list_rules", ok: true, summary: "12 reglas", ref: null } as never },
        { event: "interrupt", data: { proposal_id: "p1", kind: "meta_post" } },
        { event: "title", data: { conversation_id: "c1", title: "Precios" } },
        { event: "usage", data: { model: "m", input_tokens: 1, output_tokens: 1, latency_ms: 1 } },
        { event: "done", data: { message_id: "m", seq: 2, conversation_id: "c1" } },
      ),
    );
    const user = userEvent.setup();
    renderWithClient(<ChatView />);
    await user.type(screen.getByTestId("chat-input"), "publica algo");
    await user.click(screen.getByTestId("chat-send"));

    expect(await screen.findByText("Reviso tus documentos.")).toBeInTheDocument();
    expect(screen.getByTestId("tool-card")).toHaveAttribute("data-state", "ok");
    expect(screen.getByText("12 reglas")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("proposal-card")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Aprobar/ })).toBeEnabled();
    expect(screen.getByTestId("chat-message-assistant")).toHaveAttribute("data-status", "complete");
  });
});
