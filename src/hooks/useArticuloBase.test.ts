import { describe, it, expect } from "vitest";
import { aplicarPropuesta, esCodigo, hayDatosEscritos } from "./useArticuloBase";
import type { PropuestaCopia } from "@/lib/articulosBase/copia";

const SIN = { tipo: "SIN_DATO" } as const;
const propuesta = (extra: Partial<PropuestaCopia> = {}): PropuestaCopia => ({
  codigoBarra: "7790040133501",
  descripcion: "Oreo 118 g",
  tipoVenta: "UNIDAD",
  marca: { tipo: "EXISTENTE", id: 4, nombre: "Oreo" },
  rubro: { tipo: "CREAR", nombre: "Golosinas" },
  unidad: SIN,
  ivaId: 2,
  confirmarIva: false,
  ...extra,
});

describe("hayDatosEscritos", () => {
  it("el código solo no cuenta, y lo que dejó la copia tampoco", () => {
    expect(hayDatosEscritos({ CodigoBarra: "779", Codigo: 5, PrecioCosto: 10 }, {})).toBe(false);
    expect(hayDatosEscritos({ Descripcion: "Oreo" }, { Descripcion: "Oreo" })).toBe(false);
    expect(hayDatosEscritos({ Descripcion: "Oreo x3" }, { Descripcion: "Oreo" })).toBe(true);
    expect(hayDatosEscritos({ RubroId: 3 }, {})).toBe(true);
  });
});

describe("aplicarPropuesta", () => {
  it("completa los datos y no toca costo, precio ni stock", () => {
    const previo = { Codigo: 9, PrecioCosto: 100, Stock: 7, PreciosLista: [{ ListaPrecioId: 1 }] as never };
    const r = aplicarPropuesta(previo, propuesta(), {});
    expect(r).toMatchObject({
      ...previo,
      CodigoBarra: "7790040133501",
      CodigoBarraGenerado: false,
      Descripcion: "Oreo 118 g",
      MarcaId: 4,
      MarcaNueva: undefined,
      RubroId: 0,
      RubroNuevo: "Golosinas",
      IvaId: 2,
    });
  });

  it("lo que la entrada no trae: conserva lo escrito y vacía lo de una copia anterior", () => {
    const vacia = propuesta({ descripcion: null, marca: SIN, rubro: SIN, ivaId: null, tipoVenta: null });
    const previo = { Descripcion: "Mía", MarcaId: 4, RubroNuevo: "Viejo", IvaId: 2, TipoVenta: "PESO" as const };
    const r = aplicarPropuesta(previo, vacia, { Descripcion: "Otra", MarcaId: 4, IvaId: 2, TipoVenta: "PESO" });
    expect(r).toMatchObject({ Descripcion: "Mía", MarcaId: 0, RubroNuevo: undefined, IvaId: 0, TipoVenta: "UNIDAD" });
  });

  it("una marca desactivada no se elige ni se crea", () => {
    const r = aplicarPropuesta({ MarcaId: 0 }, propuesta({ marca: { tipo: "DESACTIVADA", nombre: "Oreo" } }), {});
    expect(r.MarcaId).toBe(0);
    expect(r.MarcaNueva).toBeUndefined();
  });
});

it("esCodigo: solo dígitos y desde 8", () => {
  expect([esCodigo("7790040133501"), esCodigo("500"), esCodigo("oreo 12345678")]).toEqual([true, false, false]);
});
