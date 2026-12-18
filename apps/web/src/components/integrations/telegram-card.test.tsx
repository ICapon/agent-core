import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { renderWithClient } from "@/test/query-wrapper";
import { TelegramCard } from "./telegram-card";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/restaurants/active-restaurant", () => ({ useActiveRestaurant: () => ({ restaurantId: "r1" }) }));

const api = { integrations: { getTelegramLink: vi.fn(), createTelegramLinkToken: vi.fn(), deleteTelegramLink: vi.fn() } };
vi.mock("@/lib/http/client", () => ({ getApis: () => api }));

const unlinked = { linked: false, telegram_username: null, restaurant_id: null, branch_id: null, linked_at: null };

describe("TelegramCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sin vincular: genera el enlace y muestra vencimiento y nota de privacidad", async () => {
    api.integrations.getTelegramLink.mockResolvedValue({ data: unlinked });
    api.integrations.createTelegramLinkToken.mockResolvedValue({ data: { deep_link: "https://t.me/bot?start=abc", expires_at: "2030-01-01T10:00:00Z" } });
    renderWithClient(<TelegramCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Conectar Telegram" }));
    expect(api.integrations.createTelegramLinkToken).toHaveBeenCalledWith({ createTelegramLinkTokenDto: { restaurant_id: "r1" } });
    const a = await screen.findByRole("link", { name: "https://t.me/bot?start=abc" });
    expect(a.getAttribute("href")).toBe("https://t.me/bot?start=abc");
    expect(screen.getByText(/Esperando confirmación/)).toBeTruthy();
    expect(screen.getByText(/no están cifrados de extremo a extremo/)).toBeTruthy();
  });

  it("vinculado: muestra @usuario y desvincula con confirmacion", async () => {
    api.integrations.getTelegramLink.mockResolvedValue({ data: { ...unlinked, linked: true, telegram_username: "chef", linked_at: "2030-01-01T10:00:00Z" } });
    api.integrations.deleteTelegramLink.mockResolvedValue({});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<TelegramCard />);
    expect(await screen.findByText("@chef")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Desvincular" }));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(api.integrations.deleteTelegramLink).toHaveBeenCalled());
  });

  it("no desvincula si se cancela la confirmacion", async () => {
    api.integrations.getTelegramLink.mockResolvedValue({ data: { ...unlinked, linked: true, telegram_username: "chef" } });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<TelegramCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Desvincular" }));
    expect(api.integrations.deleteTelegramLink).not.toHaveBeenCalled();
  });

  it("503: indica que no esta disponible y no ofrece conectar", async () => {
    api.integrations.getTelegramLink.mockRejectedValue(new ApiError(503, "off"));
    renderWithClient(<TelegramCard />);
    expect(await screen.findByText(/no está disponible en este entorno/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conectar Telegram" })).toBeNull();
  });

  it("error: muestra alerta y permite reintentar", async () => {
    api.integrations.getTelegramLink.mockRejectedValue(new ApiError(500, "boom"));
    renderWithClient(<TelegramCard />);
    expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
  });
});
