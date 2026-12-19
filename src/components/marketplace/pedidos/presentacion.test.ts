/**
 * Textos y colores de los pedidos de la tienda: estado Facturado y diferencias con lo pedido
 * (SPEC-PROV-006, D10).
 */
import { describe, expect, it } from "vitest";
import {
  avisoDeEntrega,
  colorEstadoPedido,
  diferenciaFacturado,
  ESTADOS_CON_FACTURA_TIENDA,
  ESTADOS_FILTRO_PEDIDO,
  sePuedeCancelarPedido,
  textoEventoTienda,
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

describe("estados de las entregas (SPEC-PROV-008)", () => {
  it("están en el filtro con su texto y su color", () => {
    const esperados = [
      ["EN_REPARTO", "En reparto", "primary"],
      ["ENTREGADO", "Entregado", "success"],
      ["ENTREGADO_PARCIAL", "Entregado parcial", "warning"],
      ["NO_ENTREGADO", "No entregado", "danger"],
      ["ANULADO", "Anulado", "default"],
    ] as const;
    for (const [clave, texto, color] of esperados) {
      expect(ESTADOS_FILTRO_PEDIDO).toContainEqual({ clave, texto });
      expect(colorEstadoPedido(clave)).toBe(color);
      expect(sePuedeCancelarPedido(clave)).toBe(false);
    }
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

describe("entrega en la tienda (SPEC-PROV-008, D5 a D7, D22)", () => {
  it("la factura se ve desde facturado y en todos los estados de la entrega", () => {
    expect([...ESTADOS_CON_FACTURA_TIENDA].sort()).toEqual(
      ["ANULADO", "EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL", "FACTURADO", "NO_ENTREGADO"].sort(),
    );
  });

  it("textoEventoTienda escribe los hechos de la entrega con la voz de la tienda", () => {
    expect(textoEventoTienda("ARMAR_CARGA", "x", "Distribuidora Norte")).toBe("Tu pedido salió en reparto");
    expect(textoEventoTienda("ENTREGAR", "x", "Distribuidora Norte")).toBe("Tu pedido fue entregado");
    expect(textoEventoTienda("ENTREGAR_PARCIAL", "x", "Distribuidora Norte")).toBe("Tu pedido fue entregado en parte");
    expect(textoEventoTienda("ENTREGAR_EN_LOCAL", "x", "Distribuidora Norte")).toBe("Retiraste tu pedido en el local");
    expect(textoEventoTienda("NO_ENTREGAR", "x", "Distribuidora Norte")).toBe("Tu pedido no se pudo entregar");
    expect(textoEventoTienda("ANULAR", "x", "Distribuidora Norte")).toBe("Distribuidora Norte anuló el pedido");
    expect(textoEventoTienda("FACTURAR", "El texto del servidor", "Distribuidora Norte")).toBe("El texto del servidor");
  });

  it("avisoDeEntrega devuelve el detalle del último evento de entrega con aviso", () => {
    const eventos = [
      { accion: "ENTREGAR_PARCIAL", detalle: "Tu pedido PED-000007 fue entregado parcialmente. El proveedor va a emitir una NC por 2 cajas." },
    ];
    expect(avisoDeEntrega("ENTREGADO_PARCIAL", eventos)).toMatch(/El proveedor va a emitir una NC por 2 cajas/);
    expect(avisoDeEntrega("ENTREGADO", eventos)).toBeNull();
    expect(avisoDeEntrega("NO_ENTREGADO", eventos)).toBeNull();
    expect(avisoDeEntrega("ANULADO", [{ accion: "ANULAR", detalle: "Tu pedido fue anulado." }])).toBe("Tu pedido fue anulado.");
  });
});
