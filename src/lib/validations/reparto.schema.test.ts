/**
 * Tests de las validaciones del reparto (SPEC-PROV-007, D1, D2, D9).
 */
import { describe, it, expect } from "vitest";
import {
  configuracionRepartoSchema,
  crearZonaSchema,
  editarZonaSchema,
  listarZonasQuerySchema,
  vistaPreviaQuerySchema,
} from "./reparto.schema";

describe("crearZonaSchema", () => {
  const valido = { nombre: "Centro", diasReparto: [5, 2], localidadIds: [11, 12] };

  it("acepta un cuerpo válido y ordena los días", () => {
    const r = crearZonaSchema.parse(valido);
    expect(r).toEqual({ nombre: "Centro", diasReparto: [2, 5], localidadIds: [11, 12] });
  });

  it("recorta el nombre y acepta ids como texto", () => {
    const r = crearZonaSchema.parse({ ...valido, nombre: "  Sur  ", localidadIds: ["4", 5] });
    expect(r.nombre).toBe("Sur");
    expect(r.localidadIds).toEqual([4, 5]);
  });

  it("acepta una zona sin localidades", () => {
    expect(crearZonaSchema.safeParse({ ...valido, localidadIds: [] }).success).toBe(true);
  });

  it.each([
    ["nombre vacío", { ...valido, nombre: " " }],
    ["nombre de más de 100", { ...valido, nombre: "x".repeat(101) }],
    ["sin días", { ...valido, diasReparto: [] }],
    ["día 0", { ...valido, diasReparto: [0] }],
    ["día 8", { ...valido, diasReparto: [8] }],
    ["día decimal", { ...valido, diasReparto: [1.5] }],
    ["días repetidos", { ...valido, diasReparto: [3, 3] }],
    ["localidad repetida", { ...valido, localidadIds: [1, 1] }],
    ["localidad no numérica", { ...valido, localidadIds: ["abc"] }],
    ["localidad en cero", { ...valido, localidadIds: [0] }],
    ["más de 500 localidades", { ...valido, localidadIds: Array.from({ length: 501 }, (_, i) => i + 1) }],
    ["campo de más (tenant)", { ...valido, TenantId: 5 }],
  ])("rechaza: %s", (_caso, body) => {
    expect(crearZonaSchema.safeParse(body).success).toBe(false);
  });
});

describe("editarZonaSchema", () => {
  it("pide el id", () => {
    const base = { nombre: "Centro", diasReparto: [1], localidadIds: [] };
    expect(editarZonaSchema.safeParse(base).success).toBe(false);
    expect(editarZonaSchema.parse({ ...base, id: "3" }).id).toBe(3);
  });
});

describe("listarZonasQuerySchema", () => {
  it("usa los valores por defecto y ignora parámetros desconocidos", () => {
    const r = listarZonasQuerySchema.parse({ sortBy: "Nombre", sortOrder: "asc" });
    expect(r).toMatchObject({ page: 1, limit: 10, incluirInactivos: false });
    expect(r.q).toBeUndefined();
    expect(r.Id).toBeUndefined();
  });

  it("lee los filtros", () => {
    const r = listarZonasQuerySchema.parse({
      q: "  quil ",
      page: "2",
      limit: "9999",
      incluirInactivos: "true",
      localidades: "ocupadas",
      excluirZonaId: "3",
      Id: "8",
    });
    expect(r).toMatchObject({
      q: "quil",
      page: 2,
      limit: 9999,
      incluirInactivos: true,
      localidades: "ocupadas",
      excluirZonaId: 3,
      Id: 8,
    });
  });

  it("los valores vacíos cuentan como no enviados", () => {
    const r = listarZonasQuerySchema.parse({ q: "", Id: "", localidades: "", incluirInactivos: "" });
    expect(r.q).toBeUndefined();
    expect(r.Id).toBeUndefined();
    expect(r.localidades).toBeUndefined();
    expect(r.incluirInactivos).toBe(false);
  });

  it.each([
    ["Id", "abc"],
    ["localidades", "libres"],
    ["page", "0"],
    ["limit", "10000"],
    ["incluirInactivos", "si"],
  ])("rechaza %s=%s", (clave, valor) => {
    expect(listarZonasQuerySchema.safeParse({ [clave]: valor }).success).toBe(false);
  });
});

describe("configuracionRepartoSchema", () => {
  const valido = {
    horarioCorte: "18:00",
    diasPreparacion: 1,
    diasEntregaFueraZona: null,
    fechasSinReparto: [{ fecha: "2026-12-25", motivo: "  Navidad " }, { fecha: "2026-12-31" }],
  };

  it("acepta un cuerpo válido y normaliza motivos", () => {
    const r = configuracionRepartoSchema.parse(valido);
    expect(r.horarioCorte).toBe("18:00");
    expect(r.diasEntregaFueraZona).toBeNull();
    expect(r.fechasSinReparto).toEqual([
      { fecha: "2026-12-25", motivo: "Navidad" },
      { fecha: "2026-12-31", motivo: null },
    ]);
  });

  it("el corte vacío o null significa sin corte", () => {
    expect(configuracionRepartoSchema.parse({ ...valido, horarioCorte: "" }).horarioCorte).toBeNull();
    expect(configuracionRepartoSchema.parse({ ...valido, horarioCorte: null }).horarioCorte).toBeNull();
  });

  it("acepta los extremos: corte 00:00 y 23:59, preparación 0 y 30, fuera de zona 0 (en el día), 1 y 60", () => {
    for (const horarioCorte of ["00:00", "23:59"]) {
      expect(configuracionRepartoSchema.safeParse({ ...valido, horarioCorte }).success).toBe(true);
    }
    for (const diasPreparacion of [0, 30]) {
      expect(configuracionRepartoSchema.safeParse({ ...valido, diasPreparacion }).success).toBe(true);
    }
    for (const diasEntregaFueraZona of [0, 1, 60]) {
      expect(
        configuracionRepartoSchema.safeParse({ ...valido, diasEntregaFueraZona }).success,
      ).toBe(true);
    }
  });

  it.each([
    ["corte 24:00", { horarioCorte: "24:00" }],
    ["corte 18:60", { horarioCorte: "18:60" }],
    ["corte sin ceros", { horarioCorte: "8:00" }],
    ["preparación -1", { diasPreparacion: -1 }],
    ["preparación 31", { diasPreparacion: 31 }],
    ["preparación decimal", { diasPreparacion: 0.5 }],
    ["fuera de zona -1", { diasEntregaFueraZona: -1 }],
    ["fuera de zona decimal", { diasEntregaFueraZona: 1.5 }],
    ["fuera de zona 61", { diasEntregaFueraZona: 61 }],
    ["fecha en otro formato", { fechasSinReparto: [{ fecha: "25/12/2026" }] }],
    ["fecha inexistente", { fechasSinReparto: [{ fecha: "2026-02-30" }] }],
    ["motivo largo", { fechasSinReparto: [{ fecha: "2026-12-25", motivo: "x".repeat(101) }] }],
    ["campo de más en la fecha", { fechasSinReparto: [{ fecha: "2026-12-25", tenant: 1 }] }],
    ["campo de más (tenant)", { TenantId: 4 }],
  ])("rechaza: %s", (_caso, cambio) => {
    expect(configuracionRepartoSchema.safeParse({ ...valido, ...cambio }).success).toBe(false);
  });

  it("rechaza las fechas repetidas y dice cuáles", () => {
    const r = configuracionRepartoSchema.safeParse({
      ...valido,
      fechasSinReparto: [{ fecha: "2026-12-25" }, { fecha: "2026-12-25" }],
    });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("2026-12-25");
  });

  it("exige la lista de fechas y los días de preparación", () => {
    const { fechasSinReparto: _f, ...sinFechas } = valido;
    void _f;
    expect(configuracionRepartoSchema.safeParse(sinFechas).success).toBe(false);
    const { diasPreparacion: _d, ...sinPreparacion } = valido;
    void _d;
    expect(configuracionRepartoSchema.safeParse(sinPreparacion).success).toBe(false);
  });
});

describe("vistaPreviaQuerySchema", () => {
  it("el reparto pide la localidad", () => {
    expect(vistaPreviaQuerySchema.safeParse({}).success).toBe(false);
    const r = vistaPreviaQuerySchema.parse({ localidadId: "11" });
    expect(r).toMatchObject({ localidadId: 11, formaEntrega: "REPARTO" });
    expect(r.momento).toBeUndefined();
  });

  it("el retiro no pide la localidad", () => {
    const r = vistaPreviaQuerySchema.parse({ formaEntrega: "RETIRO" });
    expect(r.formaEntrega).toBe("RETIRO");
  });

  it("interpreta el momento ISO con zona horaria", () => {
    const r = vistaPreviaQuerySchema.parse({
      localidadId: "11",
      momento: "2026-12-10T19:00:00-03:00",
    });
    expect(r.momento?.toISOString()).toBe("2026-12-10T22:00:00.000Z");
  });

  it.each([
    "2026-12-10T19:00:00",
    "2026-12-10",
    "mañana",
    "2026-13-45T10:00:00Z",
  ])("rechaza el momento %s", (momento) => {
    expect(vistaPreviaQuerySchema.safeParse({ localidadId: "11", momento }).success).toBe(false);
  });

  it("rechaza una forma de entrega desconocida", () => {
    expect(
      vistaPreviaQuerySchema.safeParse({ localidadId: "11", formaEntrega: "DRON" }).success,
    ).toBe(false);
  });
});
