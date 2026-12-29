import { describe, expect, it } from "vitest";
import { preferenciasSeguimientoSchema, TIPOS_SILENCIABLES } from "./comunicados.schema";

const valido = (v: unknown) => preferenciasSeguimientoSchema.safeParse(v).success;

describe("preferenciasSeguimientoSchema (SPEC-PROV-012 D2)", () => {
  it("se silencia todo menos REPOSICION; las visitas, desde SPEC-CALLE-002 D11", () => {
    expect([...TIPOS_SILENCIABLES]).toEqual(["NUEVO_PRODUCTO", "PROMOCION", "CAMBIO_PRECIO", "AVISO", "VISITA"]);
  });

  it.each([
    [{ silenciado: true }],
    [{ silenciado: false }],
    [{ tiposSilenciados: [] }],
    [{ tiposSilenciados: [...TIPOS_SILENCIABLES] }],
    [{ silenciado: false, tiposSilenciados: ["AVISO"] }],
  ])("acepta %j", (v) => expect(valido(v)).toBe(true));

  it.each([
    [null],
    [{}],
    [{ silenciado: "true" }],
    [{ tiposSilenciados: ["REPOSICION"] }],
    [{ tiposSilenciados: ["AVISO", "AVISO"] }],
    [{ silenciado: true, tiendaTenantId: 9 }],
  ])("rechaza %j", (v) => expect(valido(v)).toBe(false));
});
