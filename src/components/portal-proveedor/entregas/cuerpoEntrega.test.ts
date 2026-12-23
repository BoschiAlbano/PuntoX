/**
 * Cuerpo de una entrega a partir del formulario (SPEC-PROV-008, T11, D6 a D8).
 */
import { describe, expect, it } from "vitest";
import { armarEntrega, lineasPrecargadas, totalCobrado, type EntradaFormulario } from "./cuerpoEntrega";
import type { RenglonParada } from "./tipos";

const COCA: RenglonParada = { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 5 };
const SPRITE: RenglonParada = { detalleId: 12, articuloId: 2, descripcion: "Sprite", unidad: "Caja", cantidadFacturada: 3 };

const base = (cambios: Partial<EntradaFormulario> = {}): EntradaFormulario => ({
  resultado: "ENTREGADO",
  renglones: [COCA, SPRITE],
  lineas: {},
  motivoNoEntrega: "",
  detalle: "",
  condicionPago: "CONTRA_ENTREGA",
  cobrar: false,
  efectivo: "",
  transferencia: "",
  cheque: "",
  ...cambios,
});

describe("armarEntrega: entregado", () => {
  it("sin cobro no manda renglones ni cobro", () => {
    expect(armarEntrega(base())).toEqual({ ok: true, resultado: "ENTREGADO" });
  });

  it("con cobro en efectivo y transferencia suma el monto", () => {
    const r = armarEntrega(base({ cobrar: true, efectivo: "100000,50", transferencia: "24629.5" }));
    expect(r).toEqual({
      ok: true,
      resultado: "ENTREGADO",
      cobro: {
        monto: 124630,
        formasPago: [
          { tipoPago: 1, monto: 100000.5 },
          { tipoPago: 5, monto: 24629.5 },
        ],
      },
    });
  });

  it("con cheque, solo o con otro medio", () => {
    const r = armarEntrega(base({ cobrar: true, efectivo: "1000", cheque: "150000" }));
    expect(r).toMatchObject({
      ok: true,
      cobro: { monto: 151000, formasPago: [{ tipoPago: 1, monto: 1000 }, { tipoPago: 3, monto: 150000 }] },
    });
    expect(armarEntrega(base({ cobrar: true, cheque: "abc" }))).toEqual({
      ok: false,
      error: "El monto en cheque no es un número válido",
    });
  });

  it("con cobro marcado pero sin monto pide cargarlo", () => {
    expect(armarEntrega(base({ cobrar: true }))).toEqual({
      ok: false,
      error: 'Cargá cuánto se cobró, o marcá "No cobrado"',
    });
  });

  it("un monto que no es número da error", () => {
    expect(armarEntrega(base({ cobrar: true, efectivo: "mucho" }))).toMatchObject({ ok: false });
  });

  it("con pago anticipado no manda cobro aunque esté marcado", () => {
    expect(armarEntrega(base({ condicionPago: "ANTICIPADO", cobrar: true, efectivo: "10" }))).toEqual({
      ok: true,
      resultado: "ENTREGADO",
    });
  });
});

describe("armarEntrega: entregado parcial", () => {
  const parcial = (cambios: Partial<EntradaFormulario> = {}) => base({ resultado: "ENTREGADO_PARCIAL", ...cambios });

  it("manda solo los renglones con diferencia, con su motivo", () => {
    const r = armarEntrega(parcial({ lineas: { 11: { cantidad: "3", motivo: "ROTURA" } } }));
    expect(r).toEqual({
      ok: true,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 11, cantidadEntregada: 3, motivo: "ROTURA" }],
    });
  });

  it("una diferencia sin motivo da error", () => {
    expect(armarEntrega(parcial({ lineas: { 11: { cantidad: "3", motivo: "" } } }))).toEqual({
      ok: false,
      error: 'Falta el motivo de la diferencia de "Coca-Cola"',
    });
  });

  it("sin ninguna diferencia no es un parcial", () => {
    expect(armarEntrega(parcial())).toMatchObject({ ok: false });
  });

  it("no se entrega más de lo facturado", () => {
    expect(armarEntrega(parcial({ lineas: { 11: { cantidad: "6", motivo: "OTRO" } } }))).toEqual({
      ok: false,
      error: 'De "Coca-Cola" no se puede entregar más de lo facturado',
    });
  });

  it("una cantidad inválida o negativa da error", () => {
    expect(armarEntrega(parcial({ lineas: { 11: { cantidad: "x", motivo: "OTRO" } } }))).toMatchObject({ ok: false });
    expect(armarEntrega(parcial({ lineas: { 11: { cantidad: "-1", motivo: "OTRO" } } }))).toMatchObject({ ok: false });
  });

  it("acepta decimales con coma", () => {
    const r = armarEntrega(parcial({ lineas: { 12: { cantidad: "2,5", motivo: "FALTANTE" } } }));
    expect(r).toMatchObject({ ok: true, renglones: [{ detalleId: 12, cantidadEntregada: 2.5, motivo: "FALTANTE" }] });
  });
});

describe("armarEntrega: no entregado", () => {
  it("pide el motivo", () => {
    expect(armarEntrega(base({ resultado: "NO_ENTREGADO" }))).toEqual({ ok: false, error: "Indicá por qué no se entregó" });
  });

  it("manda el motivo y el detalle, sin cobro", () => {
    expect(
      armarEntrega(base({ resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO", detalle: " Local cerrado ", cobrar: true, efectivo: "5" })),
    ).toEqual({ ok: true, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO", detalle: "Local cerrado" });
  });
});

describe("totalCobrado", () => {
  it("suma lo escrito y da 0 si no es válido", () => {
    expect(totalCobrado({ efectivo: "100", transferencia: "50,5", cheque: "" })).toBe(150.5);
    expect(totalCobrado({ efectivo: "abc", transferencia: "", cheque: "" })).toBe(0);
  });
});

describe("lineasPrecargadas (SPEC-PROV-009, D22)", () => {
  const recepcion = (...r: { detalleId: number; cantidadRecibida: number; motivo?: "ROTURA" | null }[]) => ({
    fecha: null,
    renglones: r.map((x) => ({ motivo: null, ...x })),
  });

  it("precarga solo los renglones donde la tienda contó menos, con su motivo", () => {
    const lineas = lineasPrecargadas(
      [COCA, SPRITE],
      recepcion({ detalleId: 11, cantidadRecibida: 4, motivo: "ROTURA" }, { detalleId: 12, cantidadRecibida: 3 }),
    );
    expect(lineas).toEqual({ 11: { cantidad: "4", motivo: "ROTURA" } });
  });

  it("si la tienda no dijo el motivo, queda vacío para elegir", () => {
    expect(lineasPrecargadas([COCA], recepcion({ detalleId: 11, cantidadRecibida: 0 }))).toEqual({
      11: { cantidad: "0", motivo: "" },
    });
  });

  it("sin recepción, o con renglones que la tienda no contó, no precarga nada", () => {
    expect(lineasPrecargadas([COCA, SPRITE], undefined)).toEqual({});
    expect(lineasPrecargadas([COCA, SPRITE], recepcion())).toEqual({});
  });

  it("lo que contó de más no se precarga: no se puede entregar más de lo facturado", () => {
    expect(lineasPrecargadas([COCA], recepcion({ detalleId: 11, cantidadRecibida: 6 }))).toEqual({});
  });

  it("lo precargado arma el parcial sin que el proveedor cargue nada más", () => {
    const lineas = lineasPrecargadas([COCA, SPRITE], recepcion({ detalleId: 11, cantidadRecibida: 4, motivo: "ROTURA" }));
    expect(armarEntrega(base({ resultado: "ENTREGADO_PARCIAL", lineas }))).toEqual({
      ok: true,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 11, cantidadEntregada: 4, motivo: "ROTURA" }],
    });
  });
});

describe("cantidades con 3 decimales (SPEC-STOCK-002, A7)", () => {
  const QUESO: RenglonParada = { detalleId: 13, articuloId: 3, descripcion: "Queso", unidad: "Kilo", cantidadFacturada: 0.355 };
  const parcial = (cantidad: string) =>
    base({ resultado: "ENTREGADO_PARCIAL", renglones: [QUESO], lineas: { 13: { cantidad, motivo: "FALTANTE" } } });

  it("0,355 de 0,355 no es una diferencia", () => {
    expect(armarEntrega(parcial("0,355"))).toEqual({
      ok: false,
      error: "Un entregado parcial necesita al menos un renglón con diferencia: marcalo como entregado",
    });
  });

  it("0,350 manda la diferencia", () => {
    expect(armarEntrega(parcial("0,350"))).toMatchObject({
      ok: true,
      renglones: [{ detalleId: 13, cantidadEntregada: 0.35, motivo: "FALTANTE" }],
    });
  });

  it("0,356 es más de lo facturado", () => {
    expect(armarEntrega(parcial("0,356"))).toEqual({
      ok: false,
      error: 'De "Queso" no se puede entregar más de lo facturado',
    });
  });

  it("precarga lo que contó la tienda si faltan 0,001", () => {
    const contado = (cantidadRecibida: number) => ({
      fecha: null,
      renglones: [{ detalleId: 13, cantidadRecibida, motivo: null }],
    });
    expect(lineasPrecargadas([QUESO], contado(0.354))).toEqual({ 13: { cantidad: "0.354", motivo: "" } });
    expect(lineasPrecargadas([QUESO], contado(0.355))).toEqual({});
  });
});
