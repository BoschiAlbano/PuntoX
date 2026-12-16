/**
 * Bandeja de pedidos del proveedor (SPEC-PROV-005, T11).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PedidosPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/pedidos/PedidosBandeja", () => ({
  PedidosBandeja: () => <div>bandeja-de-pedidos</div>,
}));

describe("/portal-proveedor/pedidos", () => {
  it("muestra la bandeja de pedidos", () => {
    render(<PedidosPage />);
    expect(screen.getByText("bandeja-de-pedidos")).toBeInTheDocument();
  });
});
