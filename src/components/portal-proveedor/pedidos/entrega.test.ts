/**
 * Resumen de la entrega de un pedido y textos de los pendientes para la caja
 * (SPEC-PROV-008, D5 a D8, D15).
 */
import { describe, it, expect } from "vitest";
import {
  esAnulacionPendiente,
  mediosDeCobroPendiente,
  renglonesDeNcPendiente,
  resumenEntregaDePedido,
  textoCobroPendiente,
  textoCobroResuelto,
  textoDePendiente,
} from "./entrega";
import {
  formatearCantidad,
  renglonesConDiferencia,
  sePuedeAnularPedido,
  textoAccion,
  type EventoPedido,
  type RenglonPedido,
} from "./tipos";

let n = 0;
const evento = (accion: string, extra: Partial<EventoPedido> = {}): EventoPedido => ({
  id: ++n,
  fecha: "2026-12-16T15:00:00.000Z",
  accion,
  estadoAnterior: null,
  estadoNuevo: null,
  lado: "PROVEEDOR",
  usuario: "Juan Pérez",
  detalle: null,
  visibleTienda: true,
  comprobanteId: null,
  repartoId: null,
  ...extra,
});

describe("resumenEntregaDePedido", () => {
  it("sin hechos de entrega no hay nada que mostrar", () => {
    const r = resumenEntregaDePedido([evento("ENVIAR"), evento("FACTURAR")]);
    expect(r.hayDatos).toBe(false);
    expect(r.repartoId).toBeNull();
  });

  it("toma la carga, el resultado, la NC y el cobro de los eventos", () => {
    const r = resumenEntregaDePedido([
      evento("ARMAR_CARGA", { repartoId: 12 }),
      evento("NC_EMITIDA", { detalle: "Se emitió la nota de crédito por $24.000" }),
      evento("COBRO_REGISTRADO", { detalle: "Cobro de $100.000 registrado" }),
      evento("ENTREGAR_PARCIAL", { repartoId: 12, detalle: "Tu pedido fue entregado parcialmente." }),
    ]);
    expect(r.hayDatos).toBe(true);
    expect(r.repartoId).toBe(12);
    expect(r.salio).not.toBeNull();
    expect(r.resultado?.texto).toBe("Entregado parcial");
    expect(r.resultado?.detalle).toBe("Tu pedido fue entregado parcialmente.");
    expect(r.ncEmitidas).toHaveLength(1);
    expect(r.cobros).toHaveLength(1);
  });

  it("una entrega en el local no tiene carga y se llama así", () => {
    const r = resumenEntregaDePedido([evento("ENTREGAR_EN_LOCAL")]);
    expect(r.repartoId).toBeNull();
    expect(r.resultado?.texto).toBe("Entregado en el local");
  });

  it("corregir la entrega (D21) descarta el resultado anterior", () => {
    const r = resumenEntregaDePedido([
      evento("ARMAR_CARGA", { repartoId: 3 }),
      evento("ENTREGAR", { repartoId: 3 }),
      evento("DESHACER_ENTREGA", { repartoId: 3 }),
    ]);
    expect(r.resultado).toBeNull();
    expect(r.repartoId).toBe(3);
  });

  it("una NC por emitir que la caja ya emitió deja de estar pendiente", () => {
    const pendiente = resumenEntregaDePedido([evento("NC_POR_EMITIR", { detalle: "NC por emitir: 2 cajas" })]);
    expect(pendiente.ncPorEmitir).toHaveLength(1);
    const resuelta = resumenEntregaDePedido([evento("NC_POR_EMITIR"), evento("NC_EMITIDA")]);
    expect(resuelta.ncPorEmitir).toHaveLength(0);
    expect(resuelta.ncEmitidas).toHaveLength(1);
  });

  it("anular es el resultado y quitar de la carga olvida que salió", () => {
    const r = resumenEntregaDePedido([evento("ARMAR_CARGA", { repartoId: 4 }), evento("QUITAR_DE_CARGA", { repartoId: 4 }), evento("ANULAR")]);
    expect(r.salio).toBeNull();
    expect(r.resultado?.texto).toBe("Pedido anulado");
  });
});

describe("pendientes para la caja", () => {
  const nc = {
    tipo: "nota-credito",
    comprobanteOrigenId: 9,
    renglones: [
      { descripcion: "Coca-Cola 2,25 L", cantidad: 2, motivo: "ROTURA" },
      { descripcion: "Yerba 1 kg", cantidad: 1.5, motivo: null },
    ],
  };

  it("lista los renglones de la NC con su cantidad", () => {
    expect(renglonesDeNcPendiente(nc)).toEqual(["2 × Coca-Cola 2,25 L", "1,5 × Yerba 1 kg"]);
    expect(textoDePendiente({ tipo: "NC_POR_EMITIR", datos: nc })).toBe("2 × Coca-Cola 2,25 L, 1,5 × Yerba 1 kg");
  });

  it("una anulación se acredita por el total", () => {
    expect(esAnulacionPendiente({ ...nc, anulacion: true })).toBe(true);
    expect(textoDePendiente({ tipo: "NC_POR_EMITIR", datos: { ...nc, anulacion: true } })).toBe(
      "Nota de crédito por el total del pedido",
    );
  });

  it("datos ilegibles no rompen", () => {
    expect(renglonesDeNcPendiente(null)).toEqual([]);
    expect(textoDePendiente({ tipo: "NC_POR_EMITIR", datos: "x" })).toBe("Nota de crédito por la diferencia");
    expect(textoDePendiente({ tipo: "COBRO_POR_REGISTRAR", datos: null })).toBe("Cobro por registrar");
  });

  it("el cobro muestra el monto y los medios", () => {
    expect(
      textoCobroPendiente({ monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] }),
    ).toBe("$124.630 (Efectivo)");
    expect(
      textoCobroPendiente({
        monto: 124630,
        formasPago: [
          { tipoPago: 1, monto: 100000 },
          { tipoPago: 5, monto: 24630 },
        ],
      }),
    ).toBe("$124.630 (Efectivo $100.000 + Transferencia $24.630)");
  });

  it("los medios de un cobro se leen con su cheque y se descartan los inválidos", () => {
    expect(
      mediosDeCobroPendiente({ formasPago: [{ tipoPago: 3, monto: 5000, chequeId: 8 }, { tipoPago: 0, monto: 1 }, "x"] }),
    ).toEqual([{ tipoPago: 3, monto: 5000, chequeId: 8 }]);
  });

  it("el cobro resuelto dice lo aplicado y lo que fue a cuenta", () => {
    expect(textoCobroResuelto({ aplicadoId: 1, aplicado: 124630, excedenteId: 2, excedente: 5370 })).toBe(
      "Cobro registrado: $124.630 aplicados a la factura y $5.370 a cuenta.",
    );
    expect(textoCobroResuelto({ aplicadoId: null, aplicado: 0, excedenteId: null, excedente: 0 })).toBe(
      "Cobro registrado.",
    );
  });
});

describe("tipos de los estados nuevos", () => {
  it("solo se anula un pedido facturado o no entregado (D7)", () => {
    expect(sePuedeAnularPedido("FACTURADO")).toBe(true);
    expect(sePuedeAnularPedido("NO_ENTREGADO")).toBe(true);
    for (const e of ["PENDIENTE", "EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL", "ANULADO"] as const) {
      expect(sePuedeAnularPedido(e)).toBe(false);
    }
  });

  it("las acciones de la entrega tienen su texto en la línea de tiempo", () => {
    expect(textoAccion("ARMAR_CARGA")).toBe("Salió en una carga de reparto");
    expect(textoAccion("ENTREGAR_EN_LOCAL")).toBe("Entregado en el local");
    expect(textoAccion("NC_POR_EMITIR")).toBe("Nota de crédito por emitir");
  });

  it("la recepción de la tienda y su diferencia tienen su texto en la línea de tiempo", () => {
    expect(textoAccion("RECEPCION_CONFIRMADA")).toBe("Recepción confirmada por la tienda");
    expect(textoAccion("DIFERENCIA_INFORMADA")).toBe("Diferencia informada por la tienda");
    expect(textoAccion("ACEPTAR_DIFERENCIA")).toBe("Diferencia aceptada con NC");
    expect(textoAccion("RECHAZAR_DIFERENCIA")).toBe("Diferencia rechazada");
  });
});

describe("cantidades a 3 decimales (SPEC-STOCK-002)", () => {
  it("formatea hasta 3 decimales y no cambia el texto de las cantidades de hasta 2", () => {
    expect([9.645, 9.5, 12, 0.355, 1500, 2.25].map(formatearCantidad)).toEqual([
      "9,645",
      "9,5",
      "12",
      "0,355",
      "1500",
      "2,25",
    ]);
  });

  it("los renglones de una NC pendiente muestran los 3 decimales", () => {
    expect(renglonesDeNcPendiente({ renglones: [{ descripcion: "Queso", cantidad: 0.355 }] })).toEqual([
      "0,355 × Queso",
    ]);
  });

  it("entregar completo no marca diferencia; contar 0,350 de 0,355 sí", () => {
    const renglon = (cantidadRecibida: number) =>
      ({ cantidadFacturada: 0.355, cantidadEntregada: 0.355, cantidadRecibida }) as RenglonPedido;
    expect(renglonesConDiferencia([renglon(0.355)])).toEqual([]);
    expect(renglonesConDiferencia([renglon(0.35)])).toHaveLength(1);
    expect(renglonesConDiferencia([renglon(0.354)])).toHaveLength(1);
  });
});
