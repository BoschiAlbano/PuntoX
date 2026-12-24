/**
 * Pantalla del catálogo general (SPEC-PROV-011, D12).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProductosMarketplacePage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title }: any) => <h1>{title}</h1>,
}));
vi.mock("@/components/marketplace/CatalogoGeneral", () => ({
  default: () => <div>catalogo-general</div>,
}));

describe("/compras/marketplace/productos", () => {
  it("muestra el título y el catálogo general", () => {
    render(<ProductosMarketplacePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Todos los productos" })).toBeInTheDocument();
    expect(screen.getByText("catalogo-general")).toBeInTheDocument();
  });
});
