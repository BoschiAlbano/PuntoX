/**
 * Recepción de un pedido en la tienda (SPEC-PROV-009, D2).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import RecepcionPedidoPage from "./page";

vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/recepcion/PantallaRecepcion", () => ({
  default: ({ id }: { id: number }) => <div>{`recepcion-pedido-${id}`}</div>,
}));

describe("/compras/marketplace/pedidos/[id]/recepcion", () => {
  it("le pasa el id numérico de la URL a la pantalla de recepción", async () => {
    const pagina = await RecepcionPedidoPage({ params: Promise.resolve({ id: "42" }) });
    render(pagina);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/pedido/i);
    expect(screen.getByText("recepcion-pedido-42")).toBeInTheDocument();
  });
});
