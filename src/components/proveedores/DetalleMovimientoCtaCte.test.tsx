/**
 * Detalle de un movimiento de la cuenta corriente del proveedor: la marca "Marketplace" con link al
 * pedido y la nota de crédito (SPEC-PROV-009, D9, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { DetalleMovimientoCtaCte, textoDetalleMovimiento } from "./DetalleMovimientoCtaCte";

describe("textoDetalleMovimiento", () => {
  it("saca la marca interna de la NC ya registrada", () => {
    expect(
      textoDetalleMovimiento("Nota de crédito #3 - NC 0003-00000890 de Distribuidora Norte [nc:77]"),
    ).toBe("Nota de crédito #3 - NC 0003-00000890 de Distribuidora Norte");
  });

  it("no toca un texto sin marca", () => {
    expect(textoDetalleMovimiento("Compra #12")).toBe("Compra #12");
  });
});

describe("DetalleMovimientoCtaCte", () => {
  it("una compra del Marketplace muestra la marca con el link al pedido", () => {
    render(
      <DetalleMovimientoCtaCte
        detalles="Compra #12 - Factura A 0003-00004567 de Distribuidora Norte"
        pedidoB2BId={5}
      />,
    );

    expect(screen.getByText(/Factura A 0003-00004567 de Distribuidora Norte/)).toBeInTheDocument();
    const marca = screen.getByTestId("marca-marketplace-5");
    expect(marca).toHaveTextContent("Marketplace");
    expect(marca).toHaveAttribute("href", "/compras/marketplace/pedidos/5");
  });

  it("una nota de crédito de un pedido muestra el número del proveedor y la marca, sin la marca interna", () => {
    render(
      <DetalleMovimientoCtaCte
        detalles="Nota de crédito #3 - NC 0003-00000890 de Distribuidora Norte [nc:77]"
        pedidoB2BId={9}
      />,
    );

    expect(screen.getByText(/NC 0003-00000890 de Distribuidora Norte/)).toBeInTheDocument();
    expect(screen.queryByText(/\[nc:/)).toBeNull();
    expect(screen.getByTestId("marca-marketplace-9")).toHaveAttribute("href", "/compras/marketplace/pedidos/9");
  });

  it("una compra cargada a mano no tiene la marca", () => {
    render(<DetalleMovimientoCtaCte detalles="Compra #13" />);

    expect(screen.getByText("Compra #13")).toBeInTheDocument();
    expect(screen.queryByText("Marketplace")).toBeNull();
  });
});
