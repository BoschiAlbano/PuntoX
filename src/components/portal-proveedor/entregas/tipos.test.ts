/**
 * Textos y cuentas puras de las pantallas de entregas (SPEC-PROV-008, T11).
 */
import { describe, expect, it } from "vitest";
import {
  avisoCobroMayor,
  formatearDia,
  hayMenosQueLoFacturado,
  hoyArgentinaTexto,
  moverEn,
  recibioMenos,
  textoCobrar,
  textoCobroRegistrado,
  textoTiendaConfirmo,
  textoTiendaConfirmoRenglon,
  textosPendientes,
  totalesPorMedio,
} from "./tipos";

describe("avisoCobroMayor", () => {
  it("avisa lo que va a cuenta cuando se cobra más de lo que debe la factura (R4)", () => {
    expect(avisoCobroMayor(124630, 130000)).toBe("La factura debe $124.630: los $5.370 restantes van a cuenta");
  });

  it("no avisa si se cobra lo justo o menos", () => {
    expect(avisoCobroMayor(124630, 124630)).toBeNull();
    expect(avisoCobroMayor(124630, 100000)).toBeNull();
  });

  it("no avisa si la factura no debe nada", () => {
    expect(avisoCobroMayor(0, 5000)).toBeNull();
  });

  it("compara en centavos, sin errores de coma flotante", () => {
    expect(avisoCobroMayor(0.1 + 0.2, 0.3)).toBeNull();
  });
});

describe("textoCobrar", () => {
  it("dice cuánto cobrar, o que ya está pagado", () => {
    expect(textoCobrar({ condicionPago: "CONTRA_ENTREGA", montoACobrar: 124630 })).toBe("Cobrar $124.630");
    expect(textoCobrar({ condicionPago: "ANTICIPADO", montoACobrar: 0 })).toBe("Pago anticipado");
    expect(textoCobrar({ condicionPago: "CTA_CTE", montoACobrar: 0 })).toBe("Nada para cobrar");
  });
});

describe("textos de lo que pasó", () => {
  it("el cobro dice lo aplicado y lo que quedó a cuenta", () => {
    expect(textoCobroRegistrado({ aplicadoId: 1, aplicado: 124630, excedenteId: 2, excedente: 5370 })).toBe(
      "Cobro registrado: $124.630 aplicados a la factura y $5.370 a cuenta.",
    );
    expect(textoCobroRegistrado({ aplicadoId: 1, aplicado: 1000, excedenteId: null, excedente: 0 })).toBe(
      "Cobro registrado: $1.000 aplicados a la factura.",
    );
  });

  it("los pendientes para la caja se explican", () => {
    expect(
      textosPendientes([
        { id: 1, tipo: "NC_POR_EMITIR", esperaArca: false },
        { id: 2, tipo: "NC_POR_EMITIR", esperaArca: true },
        { id: 3, tipo: "COBRO_POR_REGISTRAR", esperaArca: false },
      ]),
    ).toEqual([
      "La NC quedó pendiente para la caja.",
      "La NC quedó pendiente para la caja: la factura todavía no tiene CAE, se emite cuando ARCA la autorice.",
      "El cobro quedó pendiente para la caja.",
    ]);
  });
});

describe("totalesPorMedio", () => {
  it("suma efectivo, transferencia y cheque por separado", () => {
    expect(
      totalesPorMedio([
        { paradaId: 1, formasPago: [{ tipoPago: 1, monto: 100000.1 }] },
        { paradaId: 2, formasPago: [{ tipoPago: 1, monto: 0.2 }, { tipoPago: 5, monto: 80000 }] },
        { paradaId: 3, formasPago: [{ tipoPago: 3, monto: 150000 }] },
      ]),
    ).toEqual({ efectivo: 100000.3, transferencia: 80000, cheque: 150000, cantidadCheques: 1 });
  });
});

describe("moverEn", () => {
  it("sube y baja un elemento sin tocar la lista original", () => {
    const lista = [1, 2, 3];
    expect(moverEn(lista, 1, -1)).toEqual([2, 1, 3]);
    expect(moverEn(lista, 1, 1)).toEqual([1, 3, 2]);
    expect(lista).toEqual([1, 2, 3]);
  });

  it("en los bordes no mueve nada", () => {
    expect(moverEn([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moverEn([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});

describe("fechas", () => {
  it("formatea AAAA-MM-DD sin correr de día", () => {
    expect(formatearDia("2026-12-15")).toBe("15/12/2026");
    expect(formatearDia(null)).toBe("—");
  });

  it("hoy es la fecha de Argentina, no la de UTC", () => {
    // 02:00 UTC del 16/12 son las 23:00 del 15/12 en Argentina
    expect(hoyArgentinaTexto(new Date("2026-12-16T02:00:00Z"))).toBe("2026-12-15");
  });
});

describe("lo que confirmó la tienda (SPEC-PROV-009, D22)", () => {
  const COCA = { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 5 };
  const SPRITE = { detalleId: 12, articuloId: 2, descripcion: "Sprite", unidad: "Caja", cantidadFacturada: 3 };
  const recepcion = (...recibidas: [number, number][]) => ({
    fecha: "2026-12-05T15:00:00.000Z",
    renglones: recibidas.map(([detalleId, cantidadRecibida]) => ({ detalleId, cantidadRecibida, motivo: null })),
  });

  it("'La tienda confirmó 4 de 5' por renglón y para toda la parada", () => {
    const r = recepcion([11, 4], [12, 3]);
    expect(textoTiendaConfirmoRenglon(r, COCA)).toBe("La tienda confirmó 4 de 5");
    expect(textoTiendaConfirmo(r, [COCA, SPRITE])).toBe("La tienda confirmó 7 de 8");
  });

  it("con decimales los muestra con coma y sin ceros de más", () => {
    expect(textoTiendaConfirmoRenglon(recepcion([11, 2.5]), COCA)).toBe("La tienda confirmó 2,5 de 5");
  });

  it("sin cantidades contadas (marcó recibido sin cargar la compra) solo dice que confirmó", () => {
    expect(textoTiendaConfirmo({ fecha: null, renglones: [] }, [COCA])).toBe("La tienda confirmó la recepción");
    expect(textoTiendaConfirmoRenglon({ fecha: null, renglones: [] }, COCA)).toBeNull();
  });

  it("sin recepción no dice nada", () => {
    expect(textoTiendaConfirmo(undefined, [COCA])).toBeNull();
    expect(textoTiendaConfirmoRenglon(null, COCA)).toBeNull();
    expect(recibioMenos(undefined, COCA)).toBe(false);
    expect(hayMenosQueLoFacturado(undefined, [COCA])).toBe(false);
  });

  it("detecta si contó menos de lo facturado, renglón por renglón", () => {
    const r = recepcion([11, 4], [12, 3]);
    expect(recibioMenos(r, COCA)).toBe(true);
    expect(recibioMenos(r, SPRITE)).toBe(false);
    expect(hayMenosQueLoFacturado(r, [COCA, SPRITE])).toBe(true);
    expect(hayMenosQueLoFacturado(recepcion([11, 5], [12, 3]), [COCA, SPRITE])).toBe(false);
  });

  it("un renglón que la tienda no contó no cuenta como menos", () => {
    expect(recibioMenos(recepcion([12, 3]), COCA)).toBe(false);
  });
});

describe("lo que confirmó la tienda con 3 decimales (SPEC-STOCK-002)", () => {
  const queso = (detalleId: number, cantidadFacturada: number) => ({
    detalleId,
    articuloId: detalleId,
    descripcion: "Queso",
    unidad: "Kilo",
    cantidadFacturada,
  });
  const contado = (...r: [number, number][]) => ({
    fecha: null,
    renglones: r.map(([detalleId, cantidadRecibida]) => ({ detalleId, cantidadRecibida, motivo: null })),
  });

  it("muestra y suma a 3 decimales", () => {
    const renglones = [queso(1, 0.355), queso(2, 9.29)];
    const r = contado([1, 0.35], [2, 9.29]);
    expect(textoTiendaConfirmoRenglon(r, renglones[0])).toBe("La tienda confirmó 0,35 de 0,355");
    expect(textoTiendaConfirmo(r, renglones)).toBe("La tienda confirmó 9,64 de 9,645");
    expect(recibioMenos(r, renglones[0])).toBe(true);
    expect(recibioMenos(r, renglones[1])).toBe(false);
  });
});
