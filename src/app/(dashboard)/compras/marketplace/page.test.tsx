/**
 * Pantalla "Marketplace" de la tienda (SPEC-PROV-004, D10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MarketplacePage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title }: any) => <h1>{title}</h1>,
}));
vi.mock("@/components/marketplace/Catalogo", () => ({
  default: ({ proveedorFijo }: any) => (
    <div>{proveedorFijo === undefined ? "catalogo-general" : "catalogo-fijo"}</div>
  ),
}));

describe("/compras/marketplace", () => {
  it("muestra el título y el catálogo de todos los proveedores", () => {
    render(<MarketplacePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Marketplace" })).toBeInTheDocument();
    expect(screen.getByText("catalogo-general")).toBeInTheDocument();
  });
});
