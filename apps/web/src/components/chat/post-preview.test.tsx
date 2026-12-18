import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/query-wrapper";
import { MetaPostPreview, PostPreview } from "./post-preview";

const restaurants = vi.fn();
const media = vi.fn();
vi.mock("@/lib/clients/queries", () => ({ useRestaurants: () => restaurants() }));
vi.mock("@/lib/media/queries", () => ({ useMedia: (...a: unknown[]) => media(...a) }));

beforeEach(() => {
  vi.clearAllMocks();
  restaurants.mockReturnValue({ data: [{ id: "r1", organization_id: "o1" }], isSuccess: true });
  media.mockReturnValue({ data: undefined, isError: false });
});

const proposal = (after: Record<string, unknown>) => ({ id: "p1", kind: "meta_post", restaurant_id: "r1", after, before: {} }) as never;

describe("PostPreview", () => {
  it("muestra la página, el texto con sus saltos de línea y el contador, sin foto", () => {
    renderWithClient(<PostPreview pageName="Hijos de la Birria" message={"Hoy 2x1\nTe esperamos"} />);
    expect(screen.getByText("Hijos de la Birria")).toBeInTheDocument();
    expect(screen.getByTestId("post-preview-text").textContent).toBe("Hoy 2x1\nTe esperamos");
    expect(screen.getByLabelText("Longitud del texto")).toHaveTextContent("20/2000");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText(/Así se vería/)).toBeInTheDocument();
  });

  it("con foto la muestra; mientras carga o si falla avisa en lugar de dejar un hueco", () => {
    const { unmount } = renderWithClient(<PostPreview pageName="P" message="x" imageUrl="https://cdn/x.png" imageName="x.png" />);
    expect(screen.getByRole("img", { name: "x.png" })).toHaveAttribute("src", "https://cdn/x.png");
    unmount();
    const loading = renderWithClient(<PostPreview pageName="P" message="x" imageUrl={null} />);
    expect(screen.getByText("Cargando imagen…")).toBeInTheDocument();
    loading.unmount();
    renderWithClient(<PostPreview pageName="P" message="x" imageUrl={null} imageName="x.png" imageUnavailable />);
    expect(screen.getByText(/No se pudo cargar la imagen «x.png»/)).toBeInTheDocument();
  });

  it("el texto se pinta como texto: el HTML no se interpreta", () => {
    renderWithClient(<PostPreview pageName="P" message={'<img src=x onerror="alert(1)"><b>hola</b>'} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByTestId("post-preview-text").textContent).toContain("<b>hola</b>");
  });

  it("sin nombre de página usa un nombre genérico", () => {
    renderWithClient(<PostPreview pageName={null} message="x" />);
    expect(screen.getByText("Tu página")).toBeInTheDocument();
  });
});

describe("MetaPostPreview", () => {
  it("lee texto y página de lo guardado en la propuesta", () => {
    renderWithClient(<MetaPostPreview proposal={proposal({ message: "Hola", page_name: "La Pagina" })} />);
    expect(screen.getByText("La Pagina")).toBeInTheDocument();
    expect(screen.getByTestId("post-preview-text")).toHaveTextContent("Hola");
    expect(media).toHaveBeenCalledWith("o1", null);
  });

  it("resuelve la imagen con la organización del restaurante y usa la variante 1080", () => {
    media.mockReturnValue({ data: { url: "https://cdn/original.png", variants: { w1080: { url: "https://cdn/w1080.webp" } } }, isError: false });
    renderWithClient(<MetaPostPreview proposal={proposal({ message: "Hola", page_name: "P", media_asset_id: "m1", image: "birria.png" })} />);
    expect(media).toHaveBeenCalledWith("o1", "m1");
    expect(screen.getByRole("img", { name: "birria.png" })).toHaveAttribute("src", "https://cdn/w1080.webp");
  });

  it("si la imagen no se puede cargar lo dice; si el restaurante no se encuentra también", () => {
    media.mockReturnValue({ data: undefined, isError: true });
    const { unmount } = renderWithClient(<MetaPostPreview proposal={proposal({ message: "x", media_asset_id: "m1", image: "a.png" })} />);
    expect(screen.getByText(/No se pudo cargar la imagen/)).toBeInTheDocument();
    unmount();
    media.mockReturnValue({ data: undefined, isError: false });
    restaurants.mockReturnValue({ data: [], isSuccess: true });
    renderWithClient(<MetaPostPreview proposal={proposal({ message: "x", media_asset_id: "m1", image: "a.png" })} />);
    expect(screen.getByText(/No se pudo cargar la imagen/)).toBeInTheDocument();
  });
});
