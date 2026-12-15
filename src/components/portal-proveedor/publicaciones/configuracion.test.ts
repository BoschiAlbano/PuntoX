/**
 * Validación del formulario de configuración de una publicación (SPEC-PROV-004, D4, R5, T07).
 */
import { describe, it, expect } from "vitest";
import {
  CONFIGURACION_INICIAL,
  aConfiguracionApi,
  erroresConfiguracion,
  hayErrores,
  valoresDeFila,
  type ValoresConfiguracion,
} from "./configuracion";
import type { PublicacionFila } from "./usePublicaciones";

const con = (cambios: Partial<ValoresConfiguracion>): ValoresConfiguracion => ({
  ...CONFIGURACION_INICIAL,
  ...cambios,
});

describe("erroresConfiguracion", () => {
  it("los valores por defecto son válidos", () => {
    expect(hayErrores(erroresConfiguracion(CONFIGURACION_INICIAL))).toBe(false);
  });

  it("mínimo 3 y múltiplo 2: 'La cantidad mínima tiene que ser múltiplo de 2'", () => {
    const e = erroresConfiguracion(con({ cantidadMinima: "3", multiploVenta: "2" }));
    expect(e.cantidadMinima).toBe("La cantidad mínima tiene que ser múltiplo de 2");
    expect(e.multiploVenta).toBeUndefined();
  });

  it("mínimo 6 y múltiplo 3 está bien (el múltiplo no se marca por ser mayor que 1)", () => {
    expect(hayErrores(erroresConfiguracion(con({ cantidadMinima: "6", multiploVenta: "3" })))).toBe(false);
  });

  it("marca cada cantidad fuera de rango, vacía o con decimales por separado", () => {
    const e = erroresConfiguracion(con({ cantidadMinima: "0", multiploVenta: "100001" }));
    expect(e.cantidadMinima).toMatch(/entero entre 1 y 100\.000/);
    expect(e.multiploVenta).toMatch(/múltiplo de venta tiene que ser un número entero entre 1 y 100\.000/);

    const vacio = erroresConfiguracion(con({ cantidadMinima: "", multiploVenta: "2.5" }));
    expect(vacio.cantidadMinima).toBeDefined();
    expect(vacio.multiploVenta).toBeDefined();
  });

  it("acepta los bordes 1 y 100.000", () => {
    expect(
      hayErrores(
        erroresConfiguracion(
          con({ cantidadMinima: "100000", multiploVenta: "100000", unidadesPorBulto: "100000" }),
        ),
      ),
    ).toBe(false);
  });

  it("controla el nombre de la unidad (1 a 30 caracteres) y las unidades por bulto", () => {
    expect(erroresConfiguracion(con({ nombreUnidadVenta: "   " })).nombreUnidadVenta).toBe(
      "El nombre de la unidad es obligatorio",
    );
    expect(erroresConfiguracion(con({ nombreUnidadVenta: "x".repeat(31) })).nombreUnidadVenta).toMatch(
      /no puede exceder los 30 caracteres/,
    );
    expect(hayErrores(erroresConfiguracion(con({ nombreUnidadVenta: "x".repeat(30) })))).toBe(false);
    expect(erroresConfiguracion(con({ unidadesPorBulto: "0" })).unidadesPorBulto).toMatch(/entre 1 y 100\.000/);
  });

  it("solo controla los bloques pedidos", () => {
    const valores = con({ cantidadMinima: "3", multiploVenta: "2", nombreUnidadVenta: "" });
    expect(erroresConfiguracion(valores, ["unidad"])).toEqual({
      nombreUnidadVenta: "El nombre de la unidad es obligatorio",
    });
    expect(Object.keys(erroresConfiguracion(valores, ["cantidades"]))).toEqual(["cantidadMinima"]);
  });

  it("la descripción larga no puede pasar de 2000 caracteres", () => {
    expect(
      erroresConfiguracion(con({ descripcionLarga: "x".repeat(2001) }), ["descripcion"]).descripcionLarga,
    ).toMatch(/2000/);
  });
});

describe("aConfiguracionApi", () => {
  it("convierte los números y recorta el nombre", () => {
    expect(
      aConfiguracionApi(
        con({ nombreUnidadVenta: " Caja ", unidadesPorBulto: "12", cantidadMinima: "2", multiploVenta: "2" }),
      ),
    ).toEqual({
      visibilidad: "SOLO_CLIENTES",
      nombreUnidadVenta: "Caja",
      unidadesPorBulto: 12,
      cantidadMinima: 2,
      multiploVenta: 2,
      mostrarStock: "RANGO",
      permitePedirSinStock: false,
    });
  });

  it("incluye la descripción larga solo si se pide; vacía va como null", () => {
    expect(aConfiguracionApi(con({ descripcionLarga: " hola " }))).not.toHaveProperty("descripcionLarga");
    expect(aConfiguracionApi(con({ descripcionLarga: " hola " }), true).descripcionLarga).toBe("hola");
    expect(aConfiguracionApi(con({ descripcionLarga: "  " }), true).descripcionLarga).toBeNull();
  });
});

describe("valoresDeFila", () => {
  it("pasa la publicación guardada a los valores del formulario", () => {
    const fila = {
      visibilidad: "PAUSADA",
      nombreUnidadVenta: "Pack",
      unidadesPorBulto: 6,
      cantidadMinima: 4,
      multiploVenta: 2,
      mostrarStock: "EXACTO",
      permitePedirSinStock: true,
      descripcionLarga: null,
    } as PublicacionFila;
    expect(valoresDeFila(fila)).toEqual({
      visibilidad: "PAUSADA",
      nombreUnidadVenta: "Pack",
      unidadesPorBulto: "6",
      cantidadMinima: "4",
      multiploVenta: "2",
      mostrarStock: "EXACTO",
      permitePedirSinStock: true,
      descripcionLarga: "",
    });
  });
});
