/**
 * Detalle de un pedido de la tienda (SPEC-PROV-005, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PedidoMarketplacePage from "./page";

vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/pedidos/DetallePedido", () => ({
  default: ({ id }: { id: number }) => <div>{`detalle-pedido-${id}`}</div>,
}));

describe("/compras/marketplace/pedidos/[id]", () => {
  it("le pasa el id numérico de la URL al detalle", async () => {
    const pagina = await PedidoMarketplacePage({ params: Promise.resolve({ id: "42" }) });
    render(pagina);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/pedido/i);
    expect(screen.getByText("detalle-pedido-42")).toBeInTheDocument();
  });
});
