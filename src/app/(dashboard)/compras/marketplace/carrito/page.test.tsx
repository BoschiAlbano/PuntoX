/**
 * Pantalla del carrito de la tienda (SPEC-PROV-005, D3).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import CarritoPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/carrito/PaginaCarrito", () => ({
  default: () => <div>pagina-carrito</div>,
}));

describe("/compras/marketplace/carrito", () => {
  it("muestra el título y el carrito", () => {
    render(<CarritoPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Mi Carrito" })).toBeInTheDocument();
    expect(screen.getByText("pagina-carrito")).toBeInTheDocument();
  });
});
