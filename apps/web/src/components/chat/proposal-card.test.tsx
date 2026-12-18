import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { renderWithClient } from "@/test/query-wrapper";
import { ProposalCard, ProposalView } from "./proposal-card";
import { ToolCard } from "./tool-card";

vi.mock("@/lib/clients/queries", () => ({ useRestaurants: () => ({ data: [], isSuccess: true }) }));
vi.mock("@/lib/media/queries", () => ({ useMedia: () => ({ data: undefined, isError: false }) }));

const api = { getProposal: vi.fn(), approveProposal: vi.fn(), rejectProposal: vi.fn(), listProposals: vi.fn() };
vi.mock("@/lib/proposals/api", () => ({ getProposalsApi: () => api }));

const future = new Date(Date.now() + 3600_000).toISOString();
const proposal = (over: Record<string, unknown> = {}) => ({
  id: "p1", kind: "price_change", status: "pending", restaurant_id: "r", conversation_id: "c", summary: "Subir 10% hamburguesas",
  before: { precio: 100 }, after: { precio: 110 }, created_by: "agent", decided_by: null, decided_at: null, decision_note: null,
  expires_at: future, created_at: "", updated_at: "", ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("ProposalCard", () => {
  it("muestra antes/despues, tipo y estado, y aprobar deja claro que no se publico", async () => {
    api.getProposal.mockResolvedValue({ data: proposal() });
    api.approveProposal.mockResolvedValue({ data: proposal({ status: "approved" }) });
    const user = userEvent.setup();
    renderWithClient(<ProposalCard proposalId="p1" />);
    expect(await screen.findByText("Cambio de precio")).toBeInTheDocument();
    expect(screen.getByText("Antes")).toBeInTheDocument();
    expect(screen.getByText("Después")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Aprobar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-outcome")).toHaveTextContent("pendiente de aplicar"));
    expect(screen.getByTestId("proposal-outcome")).toHaveTextContent("no se publicó");
    expect(screen.queryByRole("button", { name: /Aprobar/ })).not.toBeInTheDocument();
    expect(api.approveProposal).toHaveBeenCalledWith({ proposalId: "p1", proposalDecisionIn: undefined });
  });

  it("cambios masivos de precio se muestran como tabla, no como JSON", () => {
    const after = { percent: 10, changes: [{ name: "Refresco 355 ml", before: "28.00", after: "30.80", currency: "MXN", branch: "Torreon" }] };
    renderWithClient(<ProposalView proposal={proposal({ before: { changes: [{ name: "Refresco 355 ml", price: "28.00" }] }, after }) as never} />);
    expect(screen.getByTestId("proposal-changes")).toHaveTextContent("Refresco 355 ml");
    expect(screen.getByTestId("proposal-changes")).toHaveTextContent("+10.0%");
    expect(screen.getByTestId("proposal-changes")).toHaveTextContent("$30.80");
    expect(screen.queryByText(/external_id/)).not.toBeInTheDocument();
  });

  it("aprobar muestra el estado real devuelto: aplicada o con error", async () => {
    const user = userEvent.setup();
    api.approveProposal.mockResolvedValueOnce({ data: proposal({ status: "applied" }) });
    const { unmount } = renderWithClient(<ProposalView proposal={proposal() as never} />);
    await user.click(screen.getByRole("button", { name: /Aprobar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-outcome")).toHaveTextContent("ya se aplicó"));
    unmount();
    api.approveProposal.mockResolvedValueOnce({ data: proposal({ status: "error" }) });
    renderWithClient(<ProposalView proposal={proposal() as never} />);
    await user.click(screen.getByRole("button", { name: /Aprobar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-outcome")).toHaveTextContent("No se pudo aplicar"));
  });

  it("readOnly solo bloquea precio/pausa: un horario especial se sigue pudiendo decidir", () => {
    renderWithClient(<ProposalView proposal={proposal({ kind: "holiday_hours" }) as never} readOnly />);
    expect(screen.getByRole("button", { name: /Aprobar/ })).toBeInTheDocument();
  });

  it("una propuesta con error de aplicacion ofrece reintentar y muestra el estado real", async () => {
    api.approveProposal.mockResolvedValue({ data: proposal({ kind: "price_change", status: "applied" }) });
    const user = userEvent.setup();
    renderWithClient(<ProposalView proposal={proposal({ kind: "price_change", status: "error" }) as never} />);
    await user.click(screen.getByRole("button", { name: /Reintentar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-outcome")).toHaveTextContent("ya se aplicó"));
    expect(api.approveProposal).toHaveBeenCalledWith({ proposalId: "p1", proposalDecisionIn: undefined });
  });

  it("post de Facebook: se puede decidir aunque readOnly, y aprobado sin publicar ofrece reintentar", () => {
    const post = proposal({ kind: "meta_post", status: "approved", summary: "Publicar en Facebook (Hijos de la Birria): Hoy 2x1", before: { page_name: "Hijos de la Birria" }, after: { message: "Hoy 2x1" } });
    renderWithClient(<ProposalView proposal={post as never} readOnly />);
    expect(screen.getByText("Post de Facebook")).toBeInTheDocument();
    expect(screen.getByTestId("post-preview")).toBeInTheDocument(); // se ve como publicación, no como Antes/Después
    expect(screen.getByTestId("post-preview-text")).toHaveTextContent("Hoy 2x1");
    expect(screen.queryByText("Antes")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reintentar|Aprobar/ })).toBeInTheDocument();
  });

  it("respuesta a un comentario: muestra el comentario original y el texto exacto, y se puede decidir", () => {
    const reply = proposal({
      kind: "meta_comment_reply", status: "pending", summary: "Responder en Facebook (Hijos de la Birria) a Luis: Hasta las 11",
      after: { page_name: "Hijos de la Birria", comment_author: "Luis", comment_text: "¿Hasta qué hora abren?", message: "Hasta las 11 pm" },
    });
    renderWithClient(<ProposalView proposal={reply as never} />);
    expect(screen.getByText("Respuesta en Facebook")).toBeInTheDocument();
    expect(screen.getByTestId("reply-preview")).toHaveTextContent("Luis");
    expect(screen.getByTestId("reply-preview")).toHaveTextContent("¿Hasta qué hora abren?");
    expect(screen.getByTestId("reply-preview")).toHaveTextContent("Hasta las 11 pm");
    expect(screen.queryByText("Antes")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Aprobar/ })).toBeInTheDocument();
  });

  it("rechazar quita los botones tras decidir", async () => {
    api.rejectProposal.mockResolvedValue({ data: proposal({ status: "rejected" }) });
    const user = userEvent.setup();
    renderWithClient(<ProposalView proposal={proposal() as never} />);
    await user.click(screen.getByRole("button", { name: /Rechazar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-status")).toHaveTextContent("Rechazada"));
    expect(screen.queryByRole("button", { name: /Rechazar/ })).not.toBeInTheDocument();
  });

  it("409 y 404 muestran mensajes claros", async () => {
    api.approveProposal.mockRejectedValueOnce(new ApiError(409, "x")).mockRejectedValueOnce(new ApiError(404, "x"));
    const user = userEvent.setup();
    renderWithClient(<ProposalView proposal={proposal() as never} />);
    await user.click(screen.getByRole("button", { name: /Aprobar/ }));
    expect(await screen.findByTestId("proposal-error")).toHaveTextContent("ya fue decidida");
    await user.click(screen.getByRole("button", { name: /Aprobar/ }));
    await waitFor(() => expect(screen.getByTestId("proposal-error")).toHaveTextContent("no existe"));
  });

  it("pendiente vencida se ve expirada y sin botones", () => {
    renderWithClient(<ProposalView proposal={proposal({ expires_at: "2020-01-01T00:00:00Z" }) as never} />);
    expect(screen.getByTestId("proposal-status")).toHaveTextContent("Expirada");
    expect(screen.queryByRole("button", { name: /Aprobar/ })).not.toBeInTheDocument();
  });

  it("propuesta ya aprobada no ofrece botones", () => {
    renderWithClient(<ProposalView proposal={proposal({ status: "approved" }) as never} />);
    expect(screen.queryByRole("button", { name: /Rechazar/ })).not.toBeInTheDocument();
  });
});

describe("ToolCard", () => {
  const call = { type: "tool_call" as const, id: "t1", name: "get_menu", args: { q: "x" } };
  it("muestra resumen del resultado y colapsa los argumentos", async () => {
    const user = userEvent.setup();
    renderWithClient(<ToolCard call={call} result={{ type: "tool_result", id: "t1", name: "get_menu", ok: true, summary: "12 productos", ref: null }} />);
    expect(screen.getByTestId("tool-card")).toHaveAttribute("data-state", "ok");
    expect(screen.getByText("12 productos")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /Ver detalles/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("tool-args")).not.toBeVisible();
    await user.click(toggle);
    expect(screen.getByTestId("tool-args")).toBeVisible();
  });

  it("estado de error con alerta", () => {
    renderWithClient(<ToolCard call={call} result={{ type: "tool_result", id: "t1", name: "get_menu", ok: false, summary: "falló", ref: null }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("falló");
  });

  it("sin resultado y en curso muestra ejecutando", () => {
    renderWithClient(<ToolCard call={call} running />);
    expect(screen.getByText("Ejecutando…")).toBeInTheDocument();
  });
});
