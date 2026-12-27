/**
 * Cálculos de la recepción en la tienda (SPEC-PROV-009): los números de §6 de la spec.
 */
import { describe, it, expect } from "vitest";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  avisosDeCosto,
  cantidadCubiertaPorNc,
  cantidadDiferencia,
  costoPorUnidad,
  cubiertoPorRenglon,
  facturadoPorArticulo,
  factorSugerido,
  pagoSugerido,
  precioDelPedido,
  prorratearEnTotal,
  repartirFacturado,
  repartirTotal,
  resolverAsociacion,
  unidadesQueEntran,
  validarRecibido,
} from "./calculos";

describe("resolverAsociacion (D3)", () => {
  const articulosTienda = [
    { id: 30, codigoBarra: "7790895000997" },
    { id: 10, codigoBarra: "7790895000997" },
    { id: 20, codigoBarra: "1111" },
  ];

  it("la asociación guardada gana sobre el código de barras", () => {
    const r = resolverAsociacion({
      asociacion: { articuloId: 20, factor: 12 },
      codigoBarra: "7790895000997",
      codigoBarraGenerado: false,
      articulosTienda,
    });
    expect(r).toEqual({ origen: "ASOCIACION", articuloId: 20, factor: 12 });
  });

  it("sin asociación usa el artículo con el mismo código de barras (el de menor id)", () => {
    const r = resolverAsociacion({
      codigoBarra: "7790895000997",
      codigoBarraGenerado: false,
      articulosTienda,
    });
    expect(r).toEqual({ origen: "CODIGO_BARRAS", articuloId: 10, factor: null });
  });

  it("no usa el código de barras si el del proveedor es autogenerado", () => {
    const r = resolverAsociacion({
      codigoBarra: "7790895000997",
      codigoBarraGenerado: true,
      articulosTienda,
    });
    expect(r.origen).toBe("SIN_ASOCIAR");
  });

  it("sin coincidencia o con código vacío queda sin asociar", () => {
    const base = { codigoBarraGenerado: false, articulosTienda };
    expect(resolverAsociacion({ ...base, codigoBarra: "999" })).toEqual({
      origen: "SIN_ASOCIAR",
      articuloId: null,
      factor: null,
    });
    expect(resolverAsociacion({ ...base, codigoBarra: "  " }).origen).toBe("SIN_ASOCIAR");
    expect(resolverAsociacion({ ...base, codigoBarra: null }).origen).toBe("SIN_ASOCIAR");
  });

  it("ignora espacios alrededor del código", () => {
    const r = resolverAsociacion({
      codigoBarra: " 1111 ",
      codigoBarraGenerado: false,
      articulosTienda: [{ id: 20, codigoBarra: "1111 " }],
    });
    expect(r).toMatchObject({ origen: "CODIGO_BARRAS", articuloId: 20 });
  });
});

describe("factorSugerido (D4)", () => {
  it("usa el factor de la asociación guardada", () => {
    expect(factorSugerido({ factorAsociacion: 6, unidadesPorBulto: 12 })).toBe(6);
    expect(factorSugerido({ factorAsociacion: 4.535 })).toBe(4.535);
  });

  it("sin asociación, las unidades por bulto de la foto", () => {
    expect(factorSugerido({ unidadesPorBulto: 12 })).toBe(12);
    expect(factorSugerido({ factorAsociacion: null, unidadesPorBulto: 5.4564 })).toBe(5.456);
  });

  it("sin nada válido, 1", () => {
    expect(factorSugerido({})).toBe(1);
    expect(factorSugerido({ unidadesPorBulto: 0 })).toBe(1);
    expect(factorSugerido({ unidadesPorBulto: -3 })).toBe(1);
    expect(factorSugerido({ factorAsociacion: 0, unidadesPorBulto: 0.0004 })).toBe(1);
  });
});

describe("costoPorUnidad (D5) y unidadesQueEntran (R2)", () => {
  it("3 cajas x 12 a $12.000: entran 36 unidades y el costo queda en $1.000", () => {
    const costo = costoPorUnidad({ subtotalFacturado: 36000, cantidadFacturada: 3, factor: 12 });
    expect(costo).toBe(1000);
    expect(unidadesQueEntran(3, 12)).toBe(36);
  });

  it("facturado a $14.160 la caja: el costo pasa a $1.180", () => {
    expect(costoPorUnidad({ subtotalFacturado: 42480, cantidadFacturada: 3, factor: 12 })).toBe(1180);
  });

  it("horma de 5 kg: 2 hormas con factor 5 entran 10 kg", () => {
    expect(unidadesQueEntran(2, 5)).toBe(10);
    expect(costoPorUnidad({ subtotalFacturado: 50000, cantidadFacturada: 2, factor: 5 })).toBe(5000);
  });

  it("redondea el costo a centavos", () => {
    expect(costoPorUnidad({ subtotalFacturado: 1000, cantidadFacturada: 1, factor: 3 })).toBe(333.33);
  });

  it("devuelve 0 sin cantidad o sin factor", () => {
    expect(costoPorUnidad({ subtotalFacturado: 1000, cantidadFacturada: 0, factor: 3 })).toBe(0);
    expect(costoPorUnidad({ subtotalFacturado: 1000, cantidadFacturada: 1, factor: 0 })).toBe(0);
  });

  it("las unidades con factor de 2 decimales no arrastran error de coma flotante", () => {
    expect(unidadesQueEntran(3, 0.1)).toBe(0.3);
    expect(unidadesQueEntran(4, 2.5)).toBe(10);
  });
});

describe("cantidades a 3 decimales (SPEC-STOCK-002)", () => {
  it("A13: 2 cajas con factor 4,535 entran 9,07", () => {
    expect(unidadesQueEntran(2, 4.535)).toBe(9.07);
    expect(unidadesQueEntran(0.355, 1)).toBe(0.355);
  });

  it("recibir 0,355 completo y una diferencia de 0,005", () => {
    const base = { estadoPedido: "ENTREGADO", cantidadFacturada: 0.355, cantidadEntregada: 0.355 };
    expect(validarRecibido({ ...base, recibido: 0.355 })).toEqual({ ok: true, tope: 0.355, faltante: 0, tipo: "COMPLETO" });
    expect(validarRecibido({ ...base, recibido: 0.35, motivo: "FALTANTE" })).toMatchObject({ ok: true, faltante: 0.005 });
    expect(
      cantidadDiferencia({ estadoPedido: "ENTREGADO", cantidadFacturada: 0.355, cubiertoPorNc: 0, cantidadRecibida: 0.35 }),
    ).toBe(0.005);
  });
});

describe("repartirTotal (R6)", () => {
  it("el centavo de diferencia va al último renglón", () => {
    const r = repartirTotal([333.33, 333.33, 333.33], 1000);
    expect(r).toEqual([333.33, 333.33, 333.34]);
    expect(Math.round(r.reduce((s, v) => s + v, 0) * 100)).toBe(100000);
  });

  it("también ajusta hacia abajo", () => {
    expect(repartirTotal([100.01, 200.01], 300.01)).toEqual([100.01, 200]);
  });

  it("sin diferencia no cambia nada, y una lista vacía queda vacía", () => {
    expect(repartirTotal([10, 20.5], 30.5)).toEqual([10, 20.5]);
    expect(repartirTotal([], 100)).toEqual([]);
  });
});

describe("prorratearEnTotal (descuento del comprobante, R6)", () => {
  it("reparte el descuento en proporción y los renglones suman el total", () => {
    // Subtotal 1000 con 10 % de descuento: se pagó 900
    expect(prorratearEnTotal([600, 400], 900)).toEqual([540, 360]);
  });

  it("ajusta el centavo en el último renglón", () => {
    const r = prorratearEnTotal([100, 100, 100], 100);
    expect(r).toEqual([33.33, 33.33, 33.34]);
  });

  it("sin descuento deja los renglones como están", () => {
    expect(prorratearEnTotal([150.5, 49.5], 200)).toEqual([150.5, 49.5]);
  });

  it("el costo sale del subtotal con el descuento prorrateado", () => {
    const [conDescuento] = prorratearEnTotal([36000, 24000], 54000);
    expect(conDescuento).toBe(32400);
    expect(costoPorUnidad({ subtotalFacturado: conDescuento, cantidadFacturada: 3, factor: 12 })).toBe(900);
  });
});

describe("facturadoPorArticulo", () => {
  it("suma los renglones del mismo artículo y calcula el precio por unidad de venta", () => {
    const r = facturadoPorArticulo([
      { articuloId: 5, cantidad: 2, subtotal: 24000, subtotalConDescuento: 21600 },
      { articuloId: 5, cantidad: 1, subtotal: 12000, subtotalConDescuento: 10800 },
      { articuloId: 6, cantidad: 4, subtotal: 400, subtotalConDescuento: 360 },
      { articuloId: null, cantidad: 1, subtotal: 50, subtotalConDescuento: 45 },
    ]);
    expect(r.size).toBe(2);
    expect(r.get(5)).toEqual({
      cantidad: 3,
      subtotal: 36000,
      subtotalConDescuento: 32400,
      precioUnitario: 12000,
    });
    expect(r.get(6)?.precioUnitario).toBe(100);
  });
});

describe("pagoSugerido (D8)", () => {
  it("cobrado en efectivo por el total: todo efectivo, sin cuenta corriente", () => {
    const r = pagoSugerido(36000, [{ formas: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 36000 }] }]);
    expect(r).toEqual({
      formas: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 36000 }],
      cobrado: 36000,
      aCuentaCorriente: 0,
    });
  });

  it("sin cobros: todo a cuenta corriente", () => {
    const r = pagoSugerido(36000, []);
    expect(r.formas).toEqual([{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 36000 }]);
    expect(r.cobrado).toBe(0);
    expect(r.aCuentaCorriente).toBe(36000);
  });

  it("cobro parcial por varios medios: suma por medio y el resto a cuenta corriente", () => {
    const r = pagoSugerido(36000, [
      { formas: [{ tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10000 }] },
      { formas: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 5000 }, { tipoPago: TIPO_PAGO.EFECTIVO, monto: 2500.5 }] },
    ]);
    expect(r.formas).toEqual([
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 7500.5 },
      { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 10000 },
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 18499.5 },
    ]);
    expect(r.cobrado).toBe(17500.5);
  });

  it("lo cobrado nunca pasa del total y se ignora la cuenta corriente de los cobros", () => {
    const r = pagoSugerido(1000, [
      {
        formas: [
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 500 },
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 800 },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 800 },
        ],
      },
    ]);
    expect(r.formas).toEqual([
      { tipoPago: TIPO_PAGO.EFECTIVO, monto: 800 },
      { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 200 },
    ]);
    expect(r.aCuentaCorriente).toBe(0);
  });
});

describe("avisosDeCosto (D17)", () => {
  it("costo $1.000 → $1.180 y precio pedido $12.000, facturado $14.160", () => {
    const r = avisosDeCosto({
      costoNuevo: 1180,
      costoActual: 1000,
      precioPedido: 12000,
      precioFacturado: 14160,
    });
    expect(r.costo).toEqual({ tipo: "SUBE", porcentaje: 18, texto: "Sube 18 %" });
    expect(r.precio?.texto).toBe("Pediste a $12.000, se facturó a $14.160");
  });

  it("baja más del 10 %", () => {
    expect(avisosDeCosto({ costoNuevo: 880, costoActual: 1000 }).costo).toEqual({
      tipo: "BAJA",
      porcentaje: 12,
      texto: "Baja 12 %",
    });
  });

  it("hasta el 10 % no avisa (el límite es estrictamente mayor)", () => {
    expect(avisosDeCosto({ costoNuevo: 1100, costoActual: 1000 }).costo).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 910, costoActual: 1000 }).costo).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 1101, costoActual: 1000 }).costo?.texto).toBe("Sube 10,1 %");
  });

  it("sin costo actual (0 o no hay) no hay aviso de costo", () => {
    expect(avisosDeCosto({ costoNuevo: 1180, costoActual: 0 }).costo).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 1180, costoActual: null }).costo).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 1180 }).costo).toBeNull();
  });

  it("si el precio facturado es el del pedido, no avisa; sin datos, tampoco", () => {
    expect(avisosDeCosto({ costoNuevo: 1, precioPedido: 12000, precioFacturado: 12000 }).precio).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 1, precioPedido: 12000 }).precio).toBeNull();
    expect(avisosDeCosto({ costoNuevo: 1, precioPedido: 12000, precioFacturado: 12000.01 }).precio).not.toBeNull();
  });
});

describe("validarRecibido (R8, D22)", () => {
  const entregado = { estadoPedido: "ENTREGADO", cantidadFacturada: 4, cantidadEntregada: 4 };

  it("recibe todo lo entregado: completo, sin motivo", () => {
    expect(validarRecibido({ ...entregado, recibido: 4 })).toEqual({
      ok: true,
      tope: 4,
      faltante: 0,
      tipo: "COMPLETO",
    });
  });

  it("4 entregadas y 3 recibidas con ROTURA: diferencia de 1", () => {
    expect(validarRecibido({ ...entregado, recibido: 3, motivo: "ROTURA" })).toEqual({
      ok: true,
      tope: 4,
      faltante: 1,
      tipo: "DIFERENCIA",
    });
  });

  it("menos que el tope sin motivo pide el motivo; con motivo inválido, error", () => {
    expect(validarRecibido({ ...entregado, recibido: 3 })).toMatchObject({ ok: false, codigo: "FALTA_MOTIVO" });
    expect(validarRecibido({ ...entregado, recibido: 3, motivo: "RECHAZO" })).toMatchObject({
      ok: false,
      codigo: "MOTIVO_INVALIDO",
    });
  });

  it("recibir 0 es válido con motivo", () => {
    expect(validarRecibido({ ...entregado, recibido: 0, motivo: "FALTANTE" })).toMatchObject({
      ok: true,
      faltante: 4,
    });
  });

  it("más que el tope o negativo es un error", () => {
    expect(validarRecibido({ ...entregado, recibido: 5 })).toMatchObject({ ok: false, codigo: "RECIBIDO_DE_MAS" });
    expect(validarRecibido({ ...entregado, recibido: -1 })).toMatchObject({ ok: false, codigo: "RECIBIDO_INVALIDO" });
    expect(validarRecibido({ ...entregado, recibido: Number.NaN })).toMatchObject({
      ok: false,
      codigo: "RECIBIDO_INVALIDO",
    });
  });

  it("entregado parcial: el tope es lo entregado, no lo facturado", () => {
    const parcial = { estadoPedido: "ENTREGADO_PARCIAL", cantidadFacturada: 6, cantidadEntregada: 4 };
    expect(validarRecibido({ ...parcial, recibido: 4 })).toMatchObject({ ok: true, tope: 4, tipo: "COMPLETO" });
    expect(validarRecibido({ ...parcial, recibido: 5 })).toMatchObject({ ok: false, codigo: "RECIBIDO_DE_MAS" });
  });

  it("en reparto el tope es lo facturado y el motivo se guarda sin ser una diferencia", () => {
    const enReparto = { estadoPedido: "EN_REPARTO", cantidadFacturada: 5, cantidadEntregada: null };
    expect(validarRecibido({ ...enReparto, recibido: 4, motivo: "FALTANTE" })).toEqual({
      ok: true,
      tope: 5,
      faltante: 1,
      tipo: "MOTIVO_SIN_DIFERENCIA",
    });
    expect(validarRecibido({ ...enReparto, recibido: 5 })).toMatchObject({ ok: true, tipo: "COMPLETO" });
    expect(validarRecibido({ ...enReparto, recibido: 6 })).toMatchObject({ ok: false, codigo: "RECIBIDO_DE_MAS" });
  });

  it("entregado sin la cantidad marcada usa lo facturado", () => {
    expect(
      validarRecibido({ estadoPedido: "ENTREGADO", cantidadFacturada: 3, cantidadEntregada: null, recibido: 3 }),
    ).toMatchObject({ ok: true, tope: 3 });
  });

  it("un pedido que no se puede recibir da error", () => {
    expect(
      validarRecibido({ estadoPedido: "FACTURADO", cantidadFacturada: 3, recibido: 3 }),
    ).toMatchObject({ ok: false, codigo: "ESTADO_INVALIDO" });
    expect(
      validarRecibido({ estadoPedido: "NO_ENTREGADO", cantidadFacturada: 3, recibido: 0 }),
    ).toMatchObject({ ok: false, codigo: "ESTADO_INVALIDO" });
  });
});

describe("diferencia = lo que no cubre una NC (D10)", () => {
  const sinNc = { notasCredito: [], porEmitir: [] };

  it("6 facturadas, 4 entregadas y NC por 2: recibir 4 no es una diferencia", () => {
    const cubierto = cantidadCubiertaPorNc({
      articuloId: 5,
      cantidadFacturada: 6,
      notasCredito: [{ renglones: [{ articuloId: 5, cantidad: 2 }] }],
      porEmitir: [],
    });
    expect(cubierto).toBe(2);
    expect(
      cantidadDiferencia({
        estadoPedido: "ENTREGADO_PARCIAL",
        cantidadFacturada: 6,
        cubiertoPorNc: cubierto,
        cantidadRecibida: 4,
      }),
    ).toBe(0);
  });

  it("la NC por emitir también cubre", () => {
    const cubierto = cantidadCubiertaPorNc({
      articuloId: 5,
      cantidadFacturada: 6,
      notasCredito: [],
      porEmitir: [{ anulacion: false, renglones: [{ articuloId: 5, cantidad: 2 }] }],
    });
    expect(cubierto).toBe(2);
  });

  it("4 entregadas y 3 recibidas con ROTURA: diferencia de 1", () => {
    expect(
      cantidadDiferencia({
        estadoPedido: "ENTREGADO",
        cantidadFacturada: 4,
        cubiertoPorNc: cantidadCubiertaPorNc({ articuloId: 5, cantidadFacturada: 4, ...sinNc }),
        cantidadRecibida: 3,
      }),
    ).toBe(1);
  });

  it("si recibe menos de lo que cubre la NC, queda la diferencia", () => {
    // 6 facturadas, NC por 2, esperaba 4 y contó 3
    expect(
      cantidadDiferencia({ estadoPedido: "ENTREGADO_PARCIAL", cantidadFacturada: 6, cubiertoPorNc: 2, cantidadRecibida: 3 }),
    ).toBe(1);
  });

  it("en reparto no hay diferencia todavía", () => {
    expect(
      cantidadDiferencia({ estadoPedido: "EN_REPARTO", cantidadFacturada: 5, cubiertoPorNc: 0, cantidadRecibida: 4 }),
    ).toBe(0);
  });

  it("nunca es negativa", () => {
    expect(
      cantidadDiferencia({ estadoPedido: "ENTREGADO", cantidadFacturada: 4, cubiertoPorNc: 0, cantidadRecibida: 4 }),
    ).toBe(0);
  });

  it("no mezcla artículos, no pasa de lo facturado y una anulación por emitir cubre todo", () => {
    const notasCredito = [
      { renglones: [{ articuloId: 7, cantidad: 9 }, { articuloId: 5, cantidad: 10 }] },
    ];
    expect(cantidadCubiertaPorNc({ articuloId: 5, cantidadFacturada: 6, notasCredito, porEmitir: [] })).toBe(6);
    expect(cantidadCubiertaPorNc({ articuloId: 8, cantidadFacturada: 6, notasCredito, porEmitir: [] })).toBe(0);
    expect(
      cantidadCubiertaPorNc({
        articuloId: 8,
        cantidadFacturada: 6,
        notasCredito: [],
        porEmitir: [{ anulacion: true, renglones: [] }],
      }),
    ).toBe(6);
  });
});

describe("cantidadCubiertaPorNc a 3 decimales (SPEC-STOCK-002)", () => {
  it("una NC de 0,355 cubre 0,355 y no deja diferencia", () => {
    const cubierto = cantidadCubiertaPorNc({
      articuloId: 1,
      cantidadFacturada: 1,
      notasCredito: [{ renglones: [{ articuloId: 1, cantidad: 0.355 }] }],
      porEmitir: [],
    });
    expect(cubierto).toBe(0.355);
    expect(
      cantidadDiferencia({
        estadoPedido: "ENTREGADO",
        cantidadFacturada: 1,
        cubiertoPorNc: cubierto,
        cantidadRecibida: 0.645,
      }),
    ).toBe(0);
  });
});

describe("dos renglones del mismo artículo (SPEC-PROV-013, PD9)", () => {
  /** 10 en promoción a $8.000 y 2 a lista a $10.000: $100.000 por 12. */
  const promo = { detalleId: 1, articuloId: 5, precioUnitario: 8000, cantidadFacturada: 10, cantidadEntregada: 10, cantidadRecibida: null };
  const lista = { ...promo, detalleId: 2, precioUnitario: 10000, cantidadFacturada: 2, cantidadEntregada: 2 };
  const nc = (cantidad: number) => [{ renglones: [{ articuloId: 5, cantidad }] }];
  type Renglon = Omit<typeof promo, "cantidadEntregada" | "cantidadRecibida"> & {
    cantidadEntregada: number | null;
    cantidadRecibida: number | null;
  };
  const cubierto = (renglones: Renglon[], cantidad: number) =>
    [...cubiertoPorRenglon({ renglones, notasCredito: nc(cantidad), porEmitir: [] }).values()];

  it("una NC por 2 cubre 2 en total, en el renglón que se entregó de menos", () => {
    expect(cubierto([{ ...promo, cantidadEntregada: 8 }, lista], 2)).toEqual([2, 0]);
    expect(cubierto([promo, { ...lista, cantidadEntregada: 0 }], 2)).toEqual([0, 2]);
    expect(cubierto([{ ...promo, cantidadEntregada: 9 }, { ...lista, cantidadEntregada: 1 }], 2)).toEqual([1, 1]);
  });

  it("lo que no se entregó va antes que lo que la tienda contó de menos", () => {
    const contados = [{ ...promo, cantidadRecibida: 9 }, { ...lista, cantidadEntregada: 0, cantidadRecibida: 0 }];
    expect(cubierto(contados, 2)).toEqual([0, 2]);
    expect(cubierto(contados, 3)).toEqual([1, 2]);
  });

  it("sin faltantes a la vista reparte igual, y nunca cubre más que lo facturado", () => {
    expect(cubierto([promo, lista], 11)).toEqual([10, 1]);
    expect(cubierto([promo, lista], 50)).toEqual([10, 2]);
  });

  it("una anulación por emitir cubre todo", () => {
    const r = cubiertoPorRenglon({
      renglones: [promo, lista],
      notasCredito: [],
      porEmitir: [{ anulacion: true, renglones: [] }],
    });
    expect([...r.values()]).toEqual([10, 2]);
  });

  it("con un solo renglón cubre lo mismo que cantidadCubiertaPorNc", () => {
    for (const cantidad of [0, 0.355, 2, 10, 15]) {
      const total = cantidadCubiertaPorNc({ articuloId: 5, cantidadFacturada: 10, notasCredito: nc(cantidad), porEmitir: [] });
      expect(cubierto([promo], cantidad)).toEqual([total]);
    }
  });

  const factura = (cantidad: number, subtotalConDescuento: number) =>
    facturadoPorArticulo([{ articuloId: 5, cantidad, subtotal: subtotalConDescuento, subtotalConDescuento }]);

  it("reparte lo facturado sin perder unidades ni centavos", () => {
    const partes = [...repartirFacturado([promo, lista], factura(12, 100000)).values()];
    expect(partes).toEqual([
      { cantidad: 10, subtotalConDescuento: 83333.33 },
      { cantidad: 2, subtotalConDescuento: 16666.67 },
    ]);
  });

  it("con un solo renglón le toca todo, aunque la factura diga otra cantidad", () => {
    expect(repartirFacturado([promo], factura(7.355, 99999.99)).get(1)).toEqual({
      cantidad: 7.355,
      subtotalConDescuento: 99999.99,
    });
  });

  it("el precio del pedido es el promedio ponderado; con un solo renglón, el suyo", () => {
    expect(precioDelPedido([promo, lista], 5)).toBe(8333.33);
    expect(precioDelPedido([promo], 5)).toBe(8000);
  });
});
