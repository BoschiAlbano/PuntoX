/**
 * Detalle de un pedido del proveedor (SPEC-PROV-005, T11).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import PedidoDetallePage from "./page";

const { params } = vi.hoisted(() => ({ params: { id: "7" as string | undefined } }));

vi.mock("next/navigation", () => ({ useParams: () => ({ id: params.id }) }));
vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/pedidos/PedidoDetalle", () => ({
  PedidoDetalle: ({ id }: { id: number }) => <div>{`detalle-del-pedido-${id}`}</div>,
}));

describe("/portal-proveedor/pedidos/[id]", () => {
  beforeEach(() => {
    params.id = "7";
  });

  it("le pasa el id numérico al detalle", () => {
    render(<PedidoDetallePage />);
    expect(screen.getByText("detalle-del-pedido-7")).toBeInTheDocument();
  });

  it.each(["abc", "0", "-3", "2.5", undefined])("con el id %s dice que el pedido no existe", (id) => {
    params.id = id;
    render(<PedidoDetallePage />);
    expect(screen.getByRole("alert")).toHaveTextContent("El pedido no existe");
    expect(screen.queryByText(/detalle-del-pedido/)).not.toBeInTheDocument();
  });
});
