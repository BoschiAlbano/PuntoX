import { describe, expect, it } from "vitest";
import {
  armarPropuesta,
  proponerIva,
  proponerReferencia,
  proponerRubro,
  type EntradaParaCopiar,
} from "./copia";

const GOLOSINAS = { Id: 3, Nombre: "Golosinas y kiosco" };

describe("proponerReferencia", () => {
  const marcas = [
    { Id: 1, Descripcion: "Oreo", EstaEliminado: false },
    { Id: 2, Descripcion: "Terrabusi", EstaEliminado: true },
  ];

  it.each(["Oreo", "  OREO ", "Oreó"])("«%s» encuentra la marca Oreo", (nombre) => {
    expect(proponerReferencia(nombre, marcas)).toEqual({ tipo: "EXISTENTE", id: 1, nombre: "Oreo" });
  });

  it("si no existe, propone crearla con el nombre limpio", () => {
    expect(proponerReferencia("  La   Serenísima ", marcas)).toEqual({
      tipo: "CREAR",
      nombre: "La Serenísima",
    });
  });

  it("no confunde un nombre que solo contiene al otro", () => {
    expect(proponerReferencia("Oreo Mini", marcas).tipo).toBe("CREAR");
  });

  it("si solo hay una desactivada, avisa y no propone crearla", () => {
    expect(proponerReferencia("terrabusi", marcas)).toEqual({ tipo: "DESACTIVADA", nombre: "Terrabusi" });
  });

  it("si hay una desactivada y una activa, usa la activa", () => {
    const opciones = [...marcas, { Id: 5, Descripcion: "TERRABUSI" }];
    expect(proponerReferencia("Terrabusi", opciones)).toMatchObject({ tipo: "EXISTENTE", id: 5 });
  });

  it.each([null, undefined, "", "   "])("sin nombre (%s) no propone nada", (nombre) => {
    expect(proponerReferencia(nombre, marcas)).toEqual({ tipo: "SIN_DATO" });
  });
});

describe("proponerRubro", () => {
  const porNombre = { Id: 10, Descripcion: "golosinas y kiosco" };

  it("gana el único relacionado, aunque otro tenga el mismo nombre", () => {
    const rubros = [porNombre, { Id: 11, Descripcion: "Dulces", CategoriaId: 3 }];
    expect(proponerRubro(GOLOSINAS, rubros)).toMatchObject({ tipo: "EXISTENTE", id: 11 });
  });

  it("con dos relacionados, el de igual nombre", () => {
    const rubros = [
      { Id: 11, Descripcion: "Dulces", CategoriaId: 3 },
      { Id: 12, Descripcion: "Galletitas", CategoriaId: 3 },
      porNombre,
    ];
    expect(proponerRubro(GOLOSINAS, rubros)).toMatchObject({ tipo: "EXISTENTE", id: 10 });
  });

  it("un relacionado desactivado no cuenta", () => {
    const rubros = [
      { Id: 11, Descripcion: "Dulces", CategoriaId: 3, EstaEliminado: true },
      { Id: 12, Descripcion: "Galletitas", CategoriaId: 3 },
    ];
    expect(proponerRubro(GOLOSINAS, rubros)).toMatchObject({ tipo: "EXISTENTE", id: 12 });
  });

  it("si no hay ninguno, ofrece crearlo", () => {
    const rubros = [{ Id: 11, Descripcion: "Limpieza", CategoriaId: 8 }];
    expect(proponerRubro(GOLOSINAS, rubros)).toEqual({ tipo: "CREAR", nombre: "Golosinas y kiosco" });
  });

  it("sin categoría no propone nada, aunque haya rubros sin relacionar", () => {
    expect(proponerRubro(null, [{ Id: 1, Descripcion: "Varios", CategoriaId: null }])).toEqual({
      tipo: "SIN_DATO",
    });
  });
});

describe("proponerIva", () => {
  const ivas = [
    { Id: 1, Porcentaje: "21" },
    { Id: 2, Porcentaje: "10.5" },
  ];

  it("busca por porcentaje, venga como número o como texto", () => {
    expect(proponerIva("21.00", ivas)).toBe(1);
    expect(proponerIva(10.5, ivas)).toBe(2);
  });

  it("no sugiere si no hay coincidencia, si hay más de una o si está desactivado", () => {
    expect(proponerIva(27, ivas)).toBeNull();
    expect(proponerIva(21, [...ivas, { Id: 3, Porcentaje: 21 }])).toBeNull();
    expect(proponerIva(21, [{ Id: 1, Porcentaje: 21, EstaEliminado: true }])).toBeNull();
  });

  it("sin dato no lo confunde con 0 %", () => {
    const exento = [{ Id: 4, Porcentaje: 0 }];
    expect(proponerIva(null, exento)).toBeNull();
    expect(proponerIva("", exento)).toBeNull();
    expect(proponerIva(0, exento)).toBe(4);
  });
});

describe("armarPropuesta", () => {
  const catalogos = {
    marcas: [{ Id: 1, Descripcion: "Oreo" }],
    rubros: [{ Id: 10, Descripcion: "Dulces", CategoriaId: 3 }],
    unidades: [{ Id: 20, Descripcion: "Unidad" }],
    ivas: [{ Id: 1, Porcentaje: "21" }],
  };
  const entrada: EntradaParaCopiar = {
    CodigoBarra: "4006381333931",
    Descripcion: "Galletitas Oreo 118 g",
    Marca: "OREO",
    Categoria: GOLOSINAS,
    IvaPorcentaje: "21",
    TipoVenta: "UNIDAD",
    UnidadMedida: "unidad",
    Revisado: false,
  };

  it("completa todo y pide confirmar el IVA si está sin revisar", () => {
    expect(armarPropuesta(entrada, catalogos)).toEqual({
      codigoBarra: "4006381333931",
      descripcion: "Galletitas Oreo 118 g",
      tipoVenta: "UNIDAD",
      marca: { tipo: "EXISTENTE", id: 1, nombre: "Oreo" },
      rubro: { tipo: "EXISTENTE", id: 10, nombre: "Dulces" },
      unidad: { tipo: "EXISTENTE", id: 20, nombre: "Unidad" },
      ivaId: 1,
      confirmarIva: true,
    });
  });

  it("una revisada no pide confirmar el IVA", () => {
    expect(armarPropuesta({ ...entrada, Revisado: true }, catalogos).confirmarIva).toBe(false);
  });

  it("una entrada vieja, solo con descripción y foto, no inventa el resto", () => {
    const vieja: EntradaParaCopiar = {
      ...entrada,
      Marca: null,
      Categoria: null,
      IvaPorcentaje: null,
      TipoVenta: null,
      UnidadMedida: null,
    };
    expect(armarPropuesta(vieja, catalogos)).toMatchObject({
      tipoVenta: null,
      marca: { tipo: "SIN_DATO" },
      rubro: { tipo: "SIN_DATO" },
      unidad: { tipo: "SIN_DATO" },
      ivaId: null,
      confirmarIva: false,
    });
  });
});
