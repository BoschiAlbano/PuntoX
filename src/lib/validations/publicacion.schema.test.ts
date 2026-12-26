/**
 * Schemas de publicaciones y catálogo (SPEC-PROV-004).
 */
import { describe, it, expect } from "vitest";
import {
  accionMasivaPublicacionesSchema,
  catalogoQuerySchema,
  configuracionPublicacionSchema,
  crearPublicacionesSchema,
  editarPublicacionSchema,
  esPatchMasivo,
  listarPublicacionesQuerySchema,
} from "./publicacion.schema";

/** Mensajes de error de un resultado fallido. */
function mensajes(resultado: { success: boolean; error?: { issues: { message: string }[] } }) {
  return resultado.error?.issues.map((i) => i.message) ?? [];
}

describe("configuracionPublicacionSchema", () => {
  it("vacía toma los valores por defecto", () => {
    expect(configuracionPublicacionSchema.parse({})).toEqual({
      visibilidad: "SOLO_CLIENTES",
      nombreUnidadVenta: "Unidad",
      unidadesPorBulto: 1,
      cantidadMinima: 1,
      multiploVenta: 1,
      mostrarStock: "RANGO",
      permitePedirSinStock: false,
    });
  });

  it("acepta una configuración completa", () => {
    const r = configuracionPublicacionSchema.parse({
      visibilidad: "PAUSADA",
      nombreUnidadVenta: "  Caja ",
      unidadesPorBulto: 12,
      cantidadMinima: 2,
      multiploVenta: 2,
      mostrarStock: "EXACTO",
      permitePedirSinStock: true,
      descripcionLarga: "  Caja de 12 botellas  ",
    });
    expect(r.nombreUnidadVenta).toBe("Caja");
    expect(r.descripcionLarga).toBe("Caja de 12 botellas");
    expect(r.unidadesPorBulto).toBe(12);
  });

  it("mínimo 3 con múltiplo 2: mensaje de la spec, en cantidadMinima", () => {
    const r = configuracionPublicacionSchema.safeParse({ cantidadMinima: 3, multiploVenta: 2 });
    expect(r.success).toBe(false);
    expect(mensajes(r)).toEqual(["La cantidad mínima tiene que ser múltiplo de 2"]);
    expect(r.error?.issues[0]?.path).toEqual(["cantidadMinima"]);
  });

  it("múltiplo 2 sin mínimo: el mínimo por defecto (1) no es múltiplo", () => {
    const r = configuracionPublicacionSchema.safeParse({ multiploVenta: 2 });
    expect(mensajes(r)).toEqual(["La cantidad mínima tiene que ser múltiplo de 2"]);
  });

  it("mínimo 2 y múltiplo 2 pasan", () => {
    expect(configuracionPublicacionSchema.safeParse({ cantidadMinima: 2, multiploVenta: 2 }).success).toBe(true);
  });

  it("acepta los bordes 1 y 100.000", () => {
    expect(
      configuracionPublicacionSchema.safeParse({
        unidadesPorBulto: 1,
        cantidadMinima: 1,
        multiploVenta: 1,
      }).success,
    ).toBe(true);
    expect(
      configuracionPublicacionSchema.safeParse({
        unidadesPorBulto: 100_000,
        cantidadMinima: 100_000,
        multiploVenta: 100_000,
      }).success,
    ).toBe(true);
  });

  it.each(["unidadesPorBulto", "cantidadMinima", "multiploVenta"])(
    "%s: rechaza 0, 100.001, decimales y texto",
    (campo) => {
      for (const valor of [0, -1, 100_001, 1.5, "5"]) {
        expect(configuracionPublicacionSchema.safeParse({ [campo]: valor }).success).toBe(false);
      }
    },
  );

  it("mensajes de rango en lenguaje simple", () => {
    expect(mensajes(configuracionPublicacionSchema.safeParse({ unidadesPorBulto: 0 }))).toEqual([
      "Las unidades por bulto tienen que ser al menos 1",
    ]);
    expect(mensajes(configuracionPublicacionSchema.safeParse({ unidadesPorBulto: 100_001 }))).toEqual([
      "Las unidades por bulto no pueden superar 100.000",
    ]);
    expect(mensajes(configuracionPublicacionSchema.safeParse({ cantidadMinima: 1.5 }))).toEqual([
      "La cantidad mínima tiene que ser un número entero",
    ]);
  });

  it("nombre de unidad de 1 a 30 caracteres", () => {
    const ok30 = "a".repeat(30);
    expect(configuracionPublicacionSchema.safeParse({ nombreUnidadVenta: ok30 }).success).toBe(true);
    expect(mensajes(configuracionPublicacionSchema.safeParse({ nombreUnidadVenta: "a".repeat(31) }))).toEqual([
      "El nombre de la unidad no puede exceder los 30 caracteres",
    ]);
    expect(mensajes(configuracionPublicacionSchema.safeParse({ nombreUnidadVenta: "   " }))).toEqual([
      "El nombre de la unidad es obligatorio",
    ]);
  });

  it("descripción larga: hasta 2000, y vacía se vuelve null", () => {
    expect(configuracionPublicacionSchema.safeParse({ descripcionLarga: "a".repeat(2000) }).success).toBe(true);
    expect(configuracionPublicacionSchema.safeParse({ descripcionLarga: "a".repeat(2001) }).success).toBe(false);
    expect(configuracionPublicacionSchema.parse({ descripcionLarga: "  " }).descripcionLarga).toBeNull();
    expect(configuracionPublicacionSchema.parse({ descripcionLarga: null }).descripcionLarga).toBeNull();
  });

  it("acepta visibilidad PUBLICA y rechaza campos de más (tenant)", () => {
    expect(configuracionPublicacionSchema.safeParse({ visibilidad: "PUBLICA" }).success).toBe(true);
    expect(configuracionPublicacionSchema.safeParse({ tenantId: 1 }).success).toBe(false);
  });
});

describe("crearPublicacionesSchema", () => {
  it("acepta ids y arma la configuración por defecto", () => {
    const r = crearPublicacionesSchema.parse({ articuloIds: [1, "2", 3] });
    expect(r.articuloIds).toEqual([1, 2, 3]);
    expect(r.configuracion.nombreUnidadVenta).toBe("Unidad");
    expect(r.configuracion.cantidadMinima).toBe(1);
  });

  it("quita los ids repetidos", () => {
    expect(crearPublicacionesSchema.parse({ articuloIds: [1, 1, 2] }).articuloIds).toEqual([1, 2]);
  });

  it("de 1 a 500 artículos", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(crearPublicacionesSchema.safeParse({ articuloIds: ids(500) }).success).toBe(true);
    expect(crearPublicacionesSchema.safeParse({ articuloIds: ids(501) }).success).toBe(false);
    expect(mensajes(crearPublicacionesSchema.safeParse({ articuloIds: [] }))).toEqual([
      "Elegí al menos un artículo",
    ]);
  });

  it("rechaza ids inválidos y tenantId", () => {
    expect(crearPublicacionesSchema.safeParse({ articuloIds: [0] }).success).toBe(false);
    expect(crearPublicacionesSchema.safeParse({ articuloIds: [-1] }).success).toBe(false);
    expect(crearPublicacionesSchema.safeParse({ articuloIds: ["abc"] }).success).toBe(false);
    expect(crearPublicacionesSchema.safeParse({ articuloIds: [1], tenantId: 5 }).success).toBe(false);
  });

  it("controla el múltiplo dentro de la configuración", () => {
    const r = crearPublicacionesSchema.safeParse({
      articuloIds: [1],
      configuracion: { cantidadMinima: 3, multiploVenta: 2 },
    });
    expect(mensajes(r)).toEqual(["La cantidad mínima tiene que ser múltiplo de 2"]);
  });
});

describe("editarPublicacionSchema", () => {
  it("edita campos sueltos", () => {
    const r = editarPublicacionSchema.parse({ id: "7", visibilidad: "PAUSADA" });
    expect(r).toEqual({ id: 7, visibilidad: "PAUSADA" });
  });

  it("sin ningún campo además del id: nada para cambiar", () => {
    expect(mensajes(editarPublicacionSchema.safeParse({ id: 1 }))).toEqual(["No hay nada para cambiar"]);
  });

  it("controla el múltiplo cuando llegan los dos", () => {
    expect(
      mensajes(editarPublicacionSchema.safeParse({ id: 1, cantidadMinima: 3, multiploVenta: 2 })),
    ).toEqual(["La cantidad mínima tiene que ser múltiplo de 2"]);
  });

  it("si llega uno solo, no controla (lo hace la ruta contra lo guardado)", () => {
    expect(editarPublicacionSchema.safeParse({ id: 1, multiploVenta: 2 }).success).toBe(true);
    expect(editarPublicacionSchema.safeParse({ id: 1, cantidadMinima: 3 }).success).toBe(true);
  });

  it("permite vaciar la descripción larga con null", () => {
    expect(editarPublicacionSchema.parse({ id: 1, descripcionLarga: null }).descripcionLarga).toBeNull();
  });

  it("rechaza id inválido y campos de más", () => {
    expect(editarPublicacionSchema.safeParse({ id: 0, visibilidad: "PAUSADA" }).success).toBe(false);
    expect(editarPublicacionSchema.safeParse({ id: 1, visibilidad: "PAUSADA", tenantId: 3 }).success).toBe(false);
    expect(editarPublicacionSchema.safeParse({ id: 1, articuloId: 3 }).success).toBe(false);
  });
});

describe("accionMasivaPublicacionesSchema", () => {
  const ids = [1, 2, 3];

  it("pausar o reanudar", () => {
    expect(accionMasivaPublicacionesSchema.parse({ ids, cambios: { visibilidad: "PAUSADA" } })).toEqual({
      ids,
      cambios: { tipo: "VISIBILIDAD", visibilidad: "PAUSADA" },
    });
    expect(
      accionMasivaPublicacionesSchema.parse({ ids, cambios: { visibilidad: "SOLO_CLIENTES" } }).cambios,
    ).toEqual({ tipo: "VISIBILIDAD", visibilidad: "SOLO_CLIENTES" });
  });

  it("cambiar mínimo y múltiplo", () => {
    expect(
      accionMasivaPublicacionesSchema.parse({ ids, cambios: { cantidadMinima: 4, multiploVenta: 2 } }).cambios,
    ).toEqual({ tipo: "CANTIDADES", cantidadMinima: 4, multiploVenta: 2 });
  });

  it("mínimo 3 con múltiplo 2 se rechaza", () => {
    const r = accionMasivaPublicacionesSchema.safeParse({
      ids,
      cambios: { cantidadMinima: 3, multiploVenta: 2 },
    });
    expect(mensajes(r)).toEqual(["La cantidad mínima tiene que ser múltiplo de 2"]);
  });

  it("mínimo y múltiplo tienen que ir juntos", () => {
    expect(mensajes(accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { cantidadMinima: 2 } }))).toEqual([
      "Indicá la cantidad mínima y el múltiplo juntos",
    ]);
    expect(mensajes(accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { multiploVenta: 2 } }))).toEqual([
      "Indicá la cantidad mínima y el múltiplo juntos",
    ]);
  });

  it("cambiar unidad", () => {
    expect(
      accionMasivaPublicacionesSchema.parse({
        ids,
        cambios: { nombreUnidadVenta: " Caja ", unidadesPorBulto: 12 },
      }).cambios,
    ).toEqual({ tipo: "UNIDAD", nombreUnidadVenta: "Caja", unidadesPorBulto: 12 });
  });

  it("unidad: nombre y unidades juntos, y con los límites de R5", () => {
    expect(
      mensajes(accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { nombreUnidadVenta: "Caja" } })),
    ).toEqual(["Indicá el nombre de la unidad y las unidades por bulto juntos"]);
    expect(
      accionMasivaPublicacionesSchema.safeParse({
        ids,
        cambios: { nombreUnidadVenta: "a".repeat(31), unidadesPorBulto: 12 },
      }).success,
    ).toBe(false);
    expect(
      accionMasivaPublicacionesSchema.safeParse({
        ids,
        cambios: { nombreUnidadVenta: "Caja", unidadesPorBulto: 100_001 },
      }).success,
    ).toBe(false);
  });

  it("quitar", () => {
    expect(accionMasivaPublicacionesSchema.parse({ ids, cambios: { quitar: true } }).cambios).toEqual({
      tipo: "QUITAR",
    });
    expect(accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { quitar: false } }).success).toBe(false);
  });

  it("exactamente un grupo de cambios", () => {
    expect(mensajes(accionMasivaPublicacionesSchema.safeParse({ ids, cambios: {} }))).toEqual([
      "Elegí qué querés cambiar",
    ]);
    expect(
      mensajes(
        accionMasivaPublicacionesSchema.safeParse({
          ids,
          cambios: { visibilidad: "PAUSADA", quitar: true },
        }),
      ),
    ).toEqual(["Cambiá una sola cosa por vez"]);
    expect(
      accionMasivaPublicacionesSchema.safeParse({
        ids,
        cambios: { visibilidad: "PAUSADA", cantidadMinima: 2, multiploVenta: 2 },
      }).success,
    ).toBe(false);
  });

  it("de 1 a 500 ids, sin repetidos", () => {
    expect(accionMasivaPublicacionesSchema.parse({ ids: [4, 4, 5], cambios: { quitar: true } }).ids).toEqual([4, 5]);
    expect(accionMasivaPublicacionesSchema.safeParse({ ids: [], cambios: { quitar: true } }).success).toBe(false);
    const muchos = Array.from({ length: 501 }, (_, i) => i + 1);
    expect(accionMasivaPublicacionesSchema.safeParse({ ids: muchos, cambios: { quitar: true } }).success).toBe(false);
  });

  it("rechaza campos de más y cambios desconocidos", () => {
    expect(
      accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { quitar: true }, tenantId: 1 }).success,
    ).toBe(false);
    expect(
      accionMasivaPublicacionesSchema.safeParse({ ids, cambios: { mostrarStock: "EXACTO" } }).success,
    ).toBe(false);
  });
});

describe("esPatchMasivo", () => {
  it("masivo si trae ids", () => {
    expect(esPatchMasivo({ ids: [1], cambios: {} })).toBe(true);
    expect(esPatchMasivo({ id: 1 })).toBe(false);
    expect(esPatchMasivo(null)).toBe(false);
    expect(esPatchMasivo("x")).toBe(false);
  });
});

describe("listarPublicacionesQuerySchema", () => {
  it("sin nada: página 1, 10 por página", () => {
    const r = listarPublicacionesQuerySchema.parse({});
    expect(r).toMatchObject({ page: 1, limit: 10 });
    expect(r.q).toBeUndefined();
    expect(r.visibilidad).toBeUndefined();
    expect(r.aviso).toBeUndefined();
    expect(r.incluirQuitadas).toBeUndefined();
  });

  it("parsea los query params (texto)", () => {
    const r = listarPublicacionesQuerySchema.parse({
      q: "  coca ",
      visibilidad: "PAUSADA",
      aviso: "con_avisos",
      incluirQuitadas: "true",
      page: "3",
      limit: "25",
    });
    expect(r).toMatchObject({
      q: "coca",
      visibilidad: "PAUSADA",
      aviso: "con_avisos",
      incluirQuitadas: true,
      page: 3,
      limit: 25,
    });
  });

  it("los parámetros vacíos cuentan como no enviados", () => {
    const r = listarPublicacionesQuerySchema.parse({ q: "", visibilidad: "", aviso: "", incluirQuitadas: "" });
    expect(r.q).toBeUndefined();
    expect(r.visibilidad).toBeUndefined();
    expect(r.aviso).toBeUndefined();
    expect(r.incluirQuitadas).toBeUndefined();
  });

  it("rechaza valores inválidos", () => {
    expect(listarPublicacionesQuerySchema.safeParse({ visibilidad: "OTRA" }).success).toBe(false);
    expect(listarPublicacionesQuerySchema.safeParse({ aviso: "otro" }).success).toBe(false);
    expect(listarPublicacionesQuerySchema.safeParse({ incluirQuitadas: "si" }).success).toBe(false);
    expect(listarPublicacionesQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(listarPublicacionesQuerySchema.safeParse({ limit: "10000" }).success).toBe(false);
  });

  it("deja pasar parámetros que no conoce (como Id)", () => {
    expect(listarPublicacionesQuerySchema.safeParse({ Id: "5" }).success).toBe(true);
  });
});

describe("catalogoQuerySchema", () => {
  it("por defecto: orden A-Z, página 1, 12 por página", () => {
    const r = catalogoQuerySchema.parse({});
    expect(r).toMatchObject({ orden: "az", page: 1, limit: 12 });
    expect(r.proveedorId).toBeUndefined();
  });

  it("parsea filtros y orden", () => {
    const r = catalogoQuerySchema.parse({
      q: "coca",
      proveedorId: "10",
      marcaId: "3",
      rubroId: "4",
      orden: "nuevos",
      page: "2",
      limit: "24",
    });
    expect(r).toEqual({
      q: "coca",
      proveedorId: 10,
      marcaId: 3,
      rubroId: 4,
      orden: "nuevos",
      page: 2,
      limit: 24,
    });
  });

  it("orden vacío vuelve al por defecto", () => {
    expect(catalogoQuerySchema.parse({ orden: "" }).orden).toBe("az");
  });

  it("rechaza orden por precio y ids inválidos", () => {
    expect(catalogoQuerySchema.safeParse({ orden: "precio" }).success).toBe(false);
    expect(catalogoQuerySchema.safeParse({ proveedorId: "0" }).success).toBe(false);
    expect(catalogoQuerySchema.safeParse({ marcaId: "abc" }).success).toBe(false);
    expect(catalogoQuerySchema.safeParse({ rubroId: "-2" }).success).toBe(false);
    expect(catalogoQuerySchema.safeParse({ limit: "49" }).success).toBe(false);
  });
});
