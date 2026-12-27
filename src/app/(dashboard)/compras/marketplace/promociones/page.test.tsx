/**
 * Pantalla de promociones de la tienda (SPEC-PROV-013, D12).
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PromocionesMarketplacePage from "./page";

vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/marketplace/Promociones", () => ({ default: () => <div>promociones</div> }));

describe("/compras/marketplace/promociones", () => {
  it("muestra el título y las promociones", () => {
    render(<PromocionesMarketplacePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Promociones" })).toBeInTheDocument();
    expect(screen.getByText("promociones")).toBeInTheDocument();
  });
});
