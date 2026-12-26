import { describe, expect, it } from "vitest";
import {
  calcularAlcance,
  detallesDeResolucion,
  estadoCategoriaDeRubro,
  mensajeCategoriaNoDisponible,
  mensajeQuitarCategoriaConPublicas,
  mensajeRubroSinCategoria,
  mensajeRubrosSinCategoria,
  MENSAJE_CAMBIO_EN_CURSO,
  RUTA_CATEGORIAS,
  tieneCategoriaValida,
  visibleParaQuienExplora,
  whereArticuloConCategoriaValida,
} from "./categorias";

const ok = { categoriaEliminada: false, rubroEliminado: false };

describe("estadoCategoriaDeRubro (A2)", () => {
  it("VALIDA con relación y nada eliminado", () => {
    expect(estadoCategoriaDeRubro(ok)).toBe("VALIDA");
  });
  it("SIN_CATEGORIA si no hay relación (null o undefined)", () => {
    expect(estadoCategoriaDeRubro(null)).toBe("SIN_CATEGORIA");
    expect(estadoCategoriaDeRubro(undefined)).toBe("SIN_CATEGORIA");
  });
  it("CATEGORIA_DESHABILITADA si la categoría está eliminada", () => {
    expect(estadoCategoriaDeRubro({ categoriaEliminada: true, rubroEliminado: false })).toBe("CATEGORIA_DESHABILITADA");
  });
  it("RUBRO_ELIMINADO si el rubro está eliminado", () => {
    expect(estadoCategoriaDeRubro({ categoriaEliminada: false, rubroEliminado: true })).toBe("RUBRO_ELIMINADO");
  });
  it("con ambos eliminados prevalece RUBRO_ELIMINADO", () => {
    expect(estadoCategoriaDeRubro({ categoriaEliminada: true, rubroEliminado: true })).toBe("RUBRO_ELIMINADO");
  });
});

describe("tieneCategoriaValida", () => {
  it("solo es true para VALIDA", () => {
    expect(tieneCategoriaValida(ok)).toBe(true);
    expect(tieneCategoriaValida(null)).toBe(false);
    expect(tieneCategoriaValida(undefined)).toBe(false);
    expect(tieneCategoriaValida({ categoriaEliminada: true, rubroEliminado: false })).toBe(false);
    expect(tieneCategoriaValida({ categoriaEliminada: false, rubroEliminado: true })).toBe(false);
  });
});

describe("visibleParaQuienExplora (F3)", () => {
  it("PUBLICA con categoría válida es visible", () => {
    expect(visibleParaQuienExplora({ visibilidad: "PUBLICA", relacion: ok })).toBe(true);
  });
  it.each(["SOLO_CLIENTES", "PAUSADA", ""])("%j nunca es visible para quien explora", (visibilidad) => {
    expect(visibleParaQuienExplora({ visibilidad, relacion: ok })).toBe(false);
  });
  it("PUBLICA sin categoría válida no es visible, por cada causa", () => {
    expect(visibleParaQuienExplora({ visibilidad: "PUBLICA", relacion: null })).toBe(false);
    expect(visibleParaQuienExplora({ visibilidad: "PUBLICA", relacion: undefined })).toBe(false);
    expect(
      visibleParaQuienExplora({ visibilidad: "PUBLICA", relacion: { categoriaEliminada: true, rubroEliminado: false } }),
    ).toBe(false);
    expect(
      visibleParaQuienExplora({ visibilidad: "PUBLICA", relacion: { categoriaEliminada: false, rubroEliminado: true } }),
    ).toBe(false);
  });
});

describe("whereArticuloConCategoriaValida", () => {
  it("filtra por rubro vigente con categoría habilitada del mismo comercio", () => {
    expect(whereArticuloConCategoriaValida(10)).toEqual({
      Rubro: {
        is: {
          EstaEliminado: false,
          CategoriaMarketplace: { some: { TenantId: 10n, Categoria: { is: { EstaEliminado: false } } } },
        },
      },
    });
  });
  it("acepta bigint", () => {
    expect(JSON.stringify(whereArticuloConCategoriaValida(5n), (_, v) => (typeof v === "bigint" ? `n${v}` : v))).toContain(
      '"TenantId":"n5"',
    );
  });
});

describe("mensajes con la forma de resolverlo", () => {
  it("la ruta de resolución es la pantalla de categorías del portal", () => {
    expect(RUTA_CATEGORIAS).toBe("/portal-proveedor/categorias");
  });

  it("rubro sin categoría nombra el rubro y a dónde ir", () => {
    const m = mensajeRubroSinCategoria("Bebidas");
    expect(m).toContain("«Bebidas»");
    expect(m).toContain("Portal → Categorías");
  });

  it("masivo con un rubro usa el mensaje singular", () => {
    expect(mensajeRubrosSinCategoria(["Bebidas"])).toBe(mensajeRubroSinCategoria("Bebidas"));
  });

  it("masivo con varios rubros los lista todos", () => {
    const m = mensajeRubrosSinCategoria(["Bebidas", "Limpieza", "Kiosco"]);
    expect(m).toContain("«Bebidas», «Limpieza», «Kiosco»");
    expect(m).toContain("los rubros");
    expect(m).toContain("Portal → Categorías");
  });

  it("quitar categoría con públicas: singular y plural", () => {
    expect(mensajeQuitarCategoriaConPublicas("Bebidas", 1)).toContain("1 publicación pública.");
    const plural = mensajeQuitarCategoriaConPublicas("Bebidas", 3);
    expect(plural).toContain("3 publicaciones públicas.");
    expect(plural).toContain("«Bebidas»");
    expect(plural).toContain("«Solo clientes»");
  });

  it("categoría no disponible y cambio en curso tienen texto", () => {
    expect(mensajeCategoriaNoDisponible()).toMatch(/no existe o está deshabilitada/);
    expect(MENSAJE_CAMBIO_EN_CURSO).toMatch(/otro cambio de categorías en curso/);
  });

  it("detallesDeResolucion incluye la ruta y mezcla extras", () => {
    expect(detallesDeResolucion()).toEqual({ ruta: RUTA_CATEGORIAS });
    expect(detallesDeResolucion({ rubros: ["a"] })).toEqual({ ruta: RUTA_CATEGORIAS, rubros: ["a"] });
  });
});

describe("calcularAlcance (A1)", () => {
  it("sin relaciones: todo en cero", () => {
    expect(calcularAlcance([])).toEqual({ rubros: 0, comercios: 0, publicacionesPublicas: 0 });
  });

  it("cuenta rubros, comercios distintos y suma publicaciones públicas", () => {
    expect(
      calcularAlcance([
        { tenantId: 1, rubroId: 10, publicacionesPublicas: 3 },
        { tenantId: 1, rubroId: 11, publicacionesPublicas: 0 },
        { tenantId: 2, rubroId: 20, publicacionesPublicas: 5 },
      ]),
    ).toEqual({ rubros: 3, comercios: 2, publicacionesPublicas: 8 });
  });

  it("mismo comercio como number y bigint cuenta una vez", () => {
    expect(
      calcularAlcance([
        { tenantId: 1, rubroId: 10, publicacionesPublicas: 1 },
        { tenantId: 1n, rubroId: 11, publicacionesPublicas: 1 },
      ]).comercios,
    ).toBe(1);
  });
});
