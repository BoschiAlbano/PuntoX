/**
 * Pantalla del pedido interno del proveedor (SPEC-PROV-005, T11, D10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import NuevoPedidoPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/portal-proveedor/pedidos/NuevoPedidoInterno", () => ({
  NuevoPedidoInterno: () => <div>formulario-de-pedido-interno</div>,
}));

describe("/portal-proveedor/pedidos/new", () => {
  it("muestra el título y el formulario del pedido interno", () => {
    render(<NuevoPedidoPage />);
    expect(screen.getByRole("heading", { level: 1, name: /nuevo pedido/i })).toBeInTheDocument();
    expect(screen.getByText("formulario-de-pedido-interno")).toBeInTheDocument();
  });
});
