import { describe, it, expect } from "vitest";
import { listarProveedoresDirectorioQuerySchema as schema } from "./directorio.schema";

describe("listarProveedoresDirectorioQuerySchema", () => {
  it("sin parámetros usa 24 por página y la página 1", () => {
    expect(schema.parse({})).toEqual({ page: 1, limit: 24 });
  });

  it("acepta los filtros y los convierte", () => {
    expect(schema.parse({ q: "  sur  ", categoriaId: "4", soloMiZona: "true", page: "2", limit: "100" })).toEqual({
      q: "sur",
      categoriaId: 4,
      soloMiZona: true,
      page: 2,
      limit: 100,
    });
  });

  it("los vacíos cuentan como no enviados", () => {
    expect(schema.parse({ q: "", categoriaId: "", soloMiZona: "", page: "", limit: "" })).toEqual({
      page: 1,
      limit: 24,
    });
  });

  it.each([
    { q: "a" },
    { q: " a " },
    { q: "x".repeat(101) },
    { limit: "101" },
    { limit: "0" },
    { page: "0" },
    { page: "1.5" },
    { categoriaId: "0" },
    { categoriaId: "-1" },
    { categoriaId: "abc" },
    { soloMiZona: "si" },
  ])("rechaza %j", (entrada) => {
    expect(schema.safeParse(entrada).success).toBe(false);
  });
});
