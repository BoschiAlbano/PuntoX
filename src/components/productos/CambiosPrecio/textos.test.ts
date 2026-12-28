import { describe, expect, it } from "vitest";
import type { CambioDelHistorial } from "@/lib/precios/cambios";
import { cambio } from "./fixtures-tests";
import { accionesDe, estadoVisible, textoRegla, textoResultados, textosConfirmacion } from "./textos";

const regla = (r: Partial<CambioDelHistorial["regla"]>) => textoRegla({ ...cambio().regla, ...r });

describe("textoRegla", () => {
  it.each([
    [{ redondear: true, redondeoTipo: "ceil_99" }, "+8 % al costo, redondeo a $99"],
    [{ redondear: true, redondeoTipo: "ceil" }, "+8 % al costo, redondeo al peso de arriba"],
    [{ redondear: true, redondeoTipo: "floor" }, "+8 % al costo, redondeo al peso de abajo"],
    [{ redondear: true, redondeoTipo: "none" }, "+8 % al costo"],
    // Con el redondeo apagado, el tipo elegido no cuenta
    [{ redondear: false, redondeoTipo: "ceil_99" }, "+8 % al costo"],
    [{ tipo: "decremento_fijo", valor: 50 }, "-$50 al costo"],
    [{ tipo: "incremento_fijo", valor: 12.5 }, "+$12,50 al costo"],
    [{ tipo: "decremento_porcentaje", valor: 2.5 }, "-2,5 % al costo"],
    [{ objetivo: "todas_las_listas", valor: 10 }, "+10 % sobre la ganancia de todas las listas"],
    [
      { objetivo: "lista_especifica", listaNombre: "Mayorista", tipo: "incremento_fijo", valor: 5 },
      "+5 puntos de ganancia en Mayorista",
    ],
    [
      { objetivo: "todas_las_listas", tipo: "decremento_fijo", valor: 1 },
      "-1 punto de ganancia en todas las listas",
    ],
    [
      { objetivo: "lista_especifica", listaNombre: null, valor: 10 },
      "+10 % sobre la ganancia de una lista que ya no existe",
    ],
  ] as [Partial<CambioDelHistorial["regla"]>, string][])("%o", (r, texto) => {
    expect(regla(r)).toBe(texto);
  });
});

describe("resultados y acciones", () => {
  it("cuenta los que habían cambiado y los omitidos, recién al terminar", () => {
    const aplicado = { estado: "APLICADO" } as const;
    expect(textoResultados(cambio({ ...aplicado, habiaCambiado: 3, omitidos: 1 }))).toBe(
      "3 habían cambiado · 1 omitido",
    );
    expect(textoResultados(cambio({ ...aplicado, habiaCambiado: 1 }))).toBe("1 había cambiado");
    expect(textoResultados(cambio(aplicado))).toBe("Todos aplicados");
    expect(textoResultados(cambio())).toBeNull();
  });

  it("solo lo programado tiene acciones, y a medio aplicar no se cancela", () => {
    expect(accionesDe(cambio())).toEqual(["APLICAR_AHORA", "CANCELAR"]);
    expect(accionesDe(cambio({ enCurso: true }))).toEqual(["APLICAR_AHORA"]);
    expect(estadoVisible(cambio({ enCurso: true }))).toBe("Aplicándose");
    expect(accionesDe(cambio({ estado: "APLICADO" }))).toEqual([]);
    expect(accionesDe(cambio({ estado: "CANCELADO" }))).toEqual([]);
  });

  it("recuerda la fecha avisada solo si se adelanta", () => {
    const avisado = cambio({ avisado: true, fecha: "2026-12-07" });
    expect(textosConfirmacion("APLICAR_AHORA", avisado, "2026-12-02").aviso).toBe(
      "Avisaste que regía desde el 07/12 y se va a aplicar hoy.",
    );
    expect(textosConfirmacion("APLICAR_AHORA", avisado, "2026-12-07").aviso).toBeNull();
    expect(textosConfirmacion("CANCELAR", cambio(), "2026-12-02").aviso).toBeNull();
  });
});
