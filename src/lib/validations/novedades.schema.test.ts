import { describe, expect, it } from "vitest";
import { accionNovedadSchema, listarNovedadesQuerySchema } from "./novedades.schema";

describe("listarNovedadesQuerySchema", () => {
  it("convierte los filtros y pone la paginación por defecto", () => {
    const r = listarNovedadesQuerySchema.parse({ proveedorId: "7", tipo: "AVISO", sinLeer: "true" });
    expect(r).toMatchObject({ proveedorId: 7, tipo: "AVISO", sinLeer: true, page: 1 });
    expect(r.limit).toBeGreaterThan(0);
  });

  it("los filtros vacíos no filtran", () => {
    const r = listarNovedadesQuerySchema.parse({ proveedorId: "", tipo: "", sinLeer: "" });
    expect([r.proveedorId, r.tipo, r.sinLeer]).toEqual([undefined, undefined, undefined]);
  });

  it.each([{ tipo: "OTRO" }, { proveedorId: "0" }, { Id: "abc" }, { Id: "" }, { sinLeer: "si" }, { page: "0" }])(
    "rechaza %o",
    (q) => expect(listarNovedadesQuerySchema.safeParse(q).success).toBe(false),
  );
});

describe("accionNovedadSchema", () => {
  it.each(["LEER", "CLIC"])("acepta %s", (accion) =>
    expect(accionNovedadSchema.parse({ comunicadoId: 5, accion })).toEqual({ comunicadoId: 5, accion }),
  );

  it.each([null, {}, { comunicadoId: 5 }, { comunicadoId: 0, accion: "LEER" }, { comunicadoId: 5, accion: "BORRAR" }, { comunicadoId: 5, accion: "LEER", tenantId: 9 }])(
    "rechaza %o",
    (body) => expect(accionNovedadSchema.safeParse(body).success).toBe(false),
  );
});
