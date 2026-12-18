import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";

describe("Markdown", () => {
  it("renderiza negritas y listas sin dejar los asteriscos", () => {
    const { container } = render(<Markdown>{"Esta semana:\n\n- **Gastos:** $2,200.00\n- **Ingresos:** $0.00"}</Markdown>);
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.textContent).not.toContain("**");
  });

  it("renderiza tablas GFM", () => {
    render(<Markdown>{"| Grupo | Monto |\n|---|---|\n| Variable | $2,000 |"}</Markdown>);
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Monto" })).toBeTruthy();
  });

  it("no inyecta HTML crudo", () => {
    const { container } = render(<Markdown>{'<img src=x onerror="alert(1)">hola'}</Markdown>);
    expect(container.querySelector("img")).toBeNull();
  });
});
