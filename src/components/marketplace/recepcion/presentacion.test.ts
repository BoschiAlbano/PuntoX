/**
 * Helpers puros de la pantalla de recepción (SPEC-PROV-009, T11): números escritos a mano, recálculo del
 * renglón, resumen de avisos, validación del pago y cuerpo que se manda al servidor.
 */
import { describe, it, expect } from "vitest";
import {
  borradorInicial,
  calcularRenglon,
  cambiarArticuloCompleto,
  leerNumero,
  renglonesParaEnviar,
  resumirRecepcion,
  textoBajan,
  textoEntran,
  textoSuben,
  tituloDeLaFactura,
  validarPago,
} from "./presentacion";
import { pantallaRecepcion, renglonRecepcion, renglonSinAsociar } from "./fixtures-recepcion";

describe("leerNumero", () => {
  it("acepta coma y punto, y devuelve null si está vacío o no es un número", () => {
    expect(leerNumero("2,5")).toBe(2.5);
    expect(leerNumero(" 12 ")).toBe(12);
    expect(leerNumero("")).toBeNull();
    expect(leerNumero("abc")).toBeNull();
  });
});

describe("calcularRenglon", () => {
  it("el ejemplo de la spec: 3 cajas x 12 a $12.000 son 36 unidades a $1.000", () => {
    const r = renglonRecepcion();
    const c = calcularRenglon(r, borradorInicial(r));
    expect(c.unidades).toBe(36);
    expect(c.costoNuevo).toBe(1000);
    expect(c.avisoCosto).toBeNull();
    expect(c.hayErrores).toBe(false);
    expect(c.precios[0].precioNuevo).toBe(1500);
  });

  it("factor por kilo: 2 hormas con factor 5 son 10 kg", () => {
    const r = renglonRecepcion(1, { facturado: 2, entregado: 2, recibido: 2, tope: 2, subtotalFacturado: 20000 });
    const c = calcularRenglon(r, { ...borradorInicial(r), factor: "5" });
    expect(c.unidades).toBe(10);
    expect(c.costoNuevo).toBe(2000);
  });

  it("aviso de costo: pasar de $1.000 a $1.180 sube 18 %", () => {
    const r = renglonRecepcion(1, { subtotalFacturado: 42480, costoNuevo: 1180 });
    const c = calcularRenglon(r, borradorInicial(r));
    expect(c.costoNuevo).toBe(1180);
    expect(c.avisoCosto).toMatchObject({ tipo: "SUBE", texto: "Sube 18 %" });
  });

  it("un artículo sin costo anterior no tiene aviso de costo", () => {
    const r = renglonRecepcion(1, { subtotalFacturado: 42480, costoNuevo: 1180 });
    const b = borradorInicial(r);
    const c = calcularRenglon(r, { ...b, articulo: { ...b.articulo!, precioCosto: 0 } });
    expect(c.avisoCosto).toBeNull();
  });

  it("menos que el tope pide motivo; más que el tope o negativo es un error", () => {
    const r = renglonRecepcion();
    const b = borradorInicial(r);
    expect(calcularRenglon(r, { ...b, recibido: "2" }).falta.motivo).toBe(true);
    expect(calcularRenglon(r, { ...b, recibido: "2", motivo: "ROTURA" }).hayErrores).toBe(false);
    expect(calcularRenglon(r, { ...b, recibido: "4" }).errorRecibido).toBe("No podés recibir más de 3");
    expect(calcularRenglon(r, { ...b, recibido: "-1" }).errorRecibido).toBe("Lo recibido no puede ser negativo");
    expect(calcularRenglon(r, { ...b, recibido: "" }).errorRecibido).toBe("Escribí lo que recibiste");
  });

  it("el factor tiene que ser mayor que 0 y de hasta 3 decimales", () => {
    const r = renglonRecepcion();
    const b = borradorInicial(r);
    expect(calcularRenglon(r, { ...b, factor: "0" }).errorFactor).toBe("El factor tiene que ser mayor a 0");
    expect(calcularRenglon(r, { ...b, factor: "4,5355" }).errorFactor).toBe("El factor puede tener hasta 3 decimales");
    expect(calcularRenglon(r, { ...b, factor: "4,535" }).errorFactor).toBeNull();
    expect(calcularRenglon(r, { ...b, factor: "1,1" }).errorFactor).toBeNull();
    expect(calcularRenglon(r, { ...b, factor: "0,5" }).errorFactor).toBeNull();
  });

  it("un renglón sin asociar se marca y calcula con el factor sugerido", () => {
    const r = renglonSinAsociar();
    const c = calcularRenglon(r, borradorInicial(r));
    expect(c.sinAsociar).toBe(true);
    expect(c.costoNuevo).toBe(1000);
    expect(c.precios).toEqual([]);
  });

  it("el porcentaje de una lista cambia su precio nuevo; uno negativo es un error", () => {
    const r = renglonRecepcion();
    const b = borradorInicial(r);
    expect(calcularRenglon(r, { ...b, porcentajes: { 1: "100" } }).precios[0].precioNuevo).toBe(2000);
    expect(calcularRenglon(r, { ...b, porcentajes: { 1: "-5" } }).hayErrores).toBe(true);
  });
});

describe("resumirRecepcion", () => {
  it("cuenta los que suben, los sin asociar y las unidades", () => {
    const sube = renglonRecepcion(1, { subtotalFacturado: 42480, costoNuevo: 1180 });
    const sin = renglonSinAsociar(2);
    const renglones = [sube, sin];
    const calculos = Object.fromEntries(renglones.map((r) => [r.detalleId, calcularRenglon(r, borradorInicial(r))]));
    expect(resumirRecepcion(renglones, calculos)).toMatchObject({
      renglones: 2,
      sinAsociar: 1,
      unidadesQueEntran: 72,
      suben: 1,
      bajan: 0,
    });
  });
});

describe("textos", () => {
  it("'artículo sube' en singular y plural", () => {
    expect(textoSuben(0)).toBeNull();
    expect(textoSuben(1)).toBe("1 artículo sube más del 10 %");
    expect(textoSuben(3)).toBe("3 artículos suben más del 10 %");
    expect(textoBajan(2)).toBe("2 artículos bajan más del 10 %");
  });

  it("'Entran 36 unidades'", () => {
    expect(textoEntran(36)).toBe("Entran 36 unidades");
    expect(textoEntran(1)).toBe("Entra 1 unidad");
    expect(textoEntran(2.5)).toBe("Entran 2,5 unidades");
  });

  it("el título de la factura o del presupuesto", () => {
    const factura = pantallaRecepcion().factura!;
    expect(tituloDeLaFactura(factura)).toBe("Factura A 0003-00004567");
    expect(tituloDeLaFactura({ ...factura, tipoTexto: "Remito", esFiscal: false, numeroTexto: "00000120" })).toBe(
      "Remito N.º 120",
    );
  });
});

describe("validarPago", () => {
  it("tiene que sumar el total, a centavos", () => {
    expect(validarPago([{ tipoPago: 4, monto: "36000" }], 36000).ok).toBe(true);
    expect(validarPago([{ tipoPago: 1, monto: "10000,10" }, { tipoPago: 4, monto: "25999,9" }], 36000).ok).toBe(true);
    const falta = validarPago([{ tipoPago: 1, monto: "30000" }], 36000);
    expect(falta).toMatchObject({ ok: false, diferencia: 6000 });
    expect(validarPago([{ tipoPago: 1, monto: "40000" }], 36000).diferencia).toBe(-4000);
  });

  it("sin medios o con un monto vacío no es válido", () => {
    expect(validarPago([], 36000).error).toBe("Elegí cómo se paga la compra");
    expect(validarPago([{ tipoPago: 1, monto: "" }], 36000).error).toMatch(/monto mayor a 0/);
  });
});

describe("renglonesParaEnviar", () => {
  it("manda lo contado, el artículo y el factor; el motivo solo si llegó menos", () => {
    const r = renglonRecepcion();
    const b = { ...borradorInicial(r), recibido: "2", motivo: "ROTURA" as const, comentario: " Una caja mojada " };
    const c = calcularRenglon(r, b);
    expect(renglonesParaEnviar([r], { 1: b }, { 1: c })).toEqual([
      {
        detalleId: 1,
        articuloId: 901,
        factor: 12,
        cantidadRecibida: 2,
        motivo: "ROTURA",
        comentario: "Una caja mojada",
      },
    ]);
  });

  it("si llegó todo, no manda el motivo aunque haya quedado elegido", () => {
    const r = renglonRecepcion();
    const b = { ...borradorInicial(r), motivo: "ROTURA" as const };
    const [enviado] = renglonesParaEnviar([r], { 1: b }, { 1: calcularRenglon(r, b) });
    expect(enviado.motivo).toBeNull();
  });

  it("sin artículo manda articuloId y factor en null; los porcentajes solo si cambiaron", () => {
    const sin = renglonSinAsociar();
    const bSin = borradorInicial(sin);
    expect(renglonesParaEnviar([sin], { 1: bSin }, { 1: calcularRenglon(sin, bSin) })[0]).toMatchObject({
      articuloId: null,
      factor: null,
    });

    const r = renglonRecepcion();
    const igual = { ...borradorInicial(r), porcentajes: { 1: "50" } };
    expect(renglonesParaEnviar([r], { 1: igual }, { 1: calcularRenglon(r, igual) })[0].preciosLista).toBeUndefined();
    const cambiado = { ...borradorInicial(r), porcentajes: { 1: "80" } };
    expect(renglonesParaEnviar([r], { 1: cambiado }, { 1: calcularRenglon(r, cambiado) })[0].preciosLista).toEqual([
      { listaPrecioId: 1, porcentajeGanancia: 80 },
    ]);
  });
});

describe("dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  const mismo = renglonRecepcion().articuloProveedor;

  it("con el factor que vino usa el costo del servidor; con otro factor, recalcula", () => {
    // 1 de 3 a un total de $100: la parte redondeada daría 33,34 y el promedio es 33,33
    const r = renglonRecepcion(1, { facturado: 1, subtotalFacturado: 33.34, factor: 1, costoNuevo: 33.33 });
    const b = borradorInicial(r);
    expect(calcularRenglon(r, b).costoNuevo).toBe(33.33);
    expect(calcularRenglon(r, { ...b, factor: "2" }).costoNuevo).toBe(16.67);
    expect(calcularRenglon(r, { ...b, factor: "" }).costoNuevo).toBe(0);
  });

  it("cambia los renglones del artículo y no toca los de otro", () => {
    const renglones = [
      renglonRecepcion(1),
      renglonRecepcion(2, { articuloProveedor: mismo }),
      renglonRecepcion(3),
    ];
    const antes = Object.fromEntries(renglones.map((r) => [r.detalleId, borradorInicial(r)]));
    const despues = cambiarArticuloCompleto(renglones, antes, 2, (b) => ({ ...b, factor: "6" }));
    expect([1, 2, 3].map((id) => despues[id].factor)).toEqual(["6", "6", "12"]);
  });

  it("el resumen cuenta el artículo una sola vez", () => {
    const renglones = [1, 2].map((id) =>
      renglonSinAsociar(id, { articuloProveedor: mismo }),
    );
    const calculos = Object.fromEntries(renglones.map((r) => [r.detalleId, calcularRenglon(r, borradorInicial(r))]));
    expect(resumirRecepcion(renglones, calculos)).toMatchObject({ renglones: 2, sinAsociar: 1, unidadesQueEntran: 72 });
  });
});
