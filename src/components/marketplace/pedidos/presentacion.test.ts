/**
 * Textos y colores de los pedidos de la tienda: estado Facturado y diferencias con lo pedido
 * (SPEC-PROV-006, D10).
 */
import { describe, expect, it } from "vitest";
import {
  colorEstadoPedido,
  diferenciaFacturado,
  ESTADOS_FILTRO_PEDIDO,
  sePuedeCancelarPedido,
} from "./presentacion";

describe("estado Facturado", () => {
  it("está en el filtro y tiene su color", () => {
    expect(ESTADOS_FILTRO_PEDIDO).toContainEqual({ clave: "FACTURADO", texto: "Facturado" });
    expect(colorEstadoPedido("FACTURADO")).toBe("success");
  });

  it("un pedido facturado ya no se cancela", () => {
    expect(sePuedeCancelarPedido("FACTURADO")).toBe(false);
  });
});

describe("diferenciaFacturado", () => {
  const r = (cantidad: number, cantidadFacturada: number, agregadoAlFacturar = false) => ({
    cantidad,
    cantidadFacturada,
    agregadoAlFacturar,
  });

  it("clasifica cada renglón frente a lo pedido", () => {
    expect(diferenciaFacturado(r(6, 6))).toBe("IGUAL");
    expect(diferenciaFacturado(r(6, 4))).toBe("MENOS");
    expect(diferenciaFacturado(r(2, 3))).toBe("MAS");
    expect(diferenciaFacturado(r(5, 0))).toBe("SIN_FACTURAR");
    expect(diferenciaFacturado(r(0, 2, true))).toBe("AGREGADO");
  });
});
