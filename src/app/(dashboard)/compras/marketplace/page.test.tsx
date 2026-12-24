/**
 * Pantalla "Marketplace" de la tienda (SPEC-PROV-004, D10; SPEC-PROV-011, D13).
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
vi.mock("@/components/marketplace/InicioMarketplace", () => ({
  default: () => <div>inicio-marketplace</div>,
}));

describe("/compras/marketplace", () => {
  it("muestra el título y el inicio del Marketplace", () => {
    render(<MarketplacePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Marketplace" })).toBeInTheDocument();
    expect(screen.getByText("inicio-marketplace")).toBeInTheDocument();
  });
});
