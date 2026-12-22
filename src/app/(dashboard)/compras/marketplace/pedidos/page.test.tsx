/**
 * Pantalla "Mis pedidos" de la tienda (SPEC-PROV-005, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MisPedidosPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle, actions }: any) => (
    <div>
      <h1>{`${title} ${accentTitle}`}</h1>
      {actions}
    </div>
  ),
}));
vi.mock("@/components/marketplace/pedidos/MisPedidos", () => ({
  default: () => <div>mis-pedidos</div>,
}));
vi.mock("@/components/marketplace/carrito/IconoCarrito", () => ({
  IconoCarrito: () => <span>icono-carrito</span>,
}));

describe("/compras/marketplace/pedidos", () => {
  it("muestra el título, el acceso al carrito y la lista de pedidos", () => {
    render(<MisPedidosPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Mis Pedidos" })).toBeInTheDocument();
    expect(screen.getByText("icono-carrito")).toBeInTheDocument();
    expect(screen.getByText("mis-pedidos")).toBeInTheDocument();
  });

  it("ofrece el acceso a los artículos asociados (SPEC-PROV-009, D13)", () => {
    render(<MisPedidosPage />);
    expect(screen.getByRole("button", { name: "Artículos asociados" })).toHaveAttribute(
      "href",
      "/compras/marketplace/asociaciones",
    );
  });
});
