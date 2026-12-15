/**
 * Valores y validación del formulario de configuración de una publicación
 * (SPEC-PROV-004, D3, D4, R5). Los límites y los textos salen de
 * `@/lib/marketplace/publicacion`: una sola fuente, la misma que usa la API.
 */
import {
  CANTIDAD_MAXIMA,
  DESCRIPCION_LARGA_MAXIMA,
  NOMBRE_UNIDAD_MAXIMO,
  validarCantidades,
} from "@/lib/marketplace/publicacion";
import type {
  ConfiguracionPublicacionApi,
  ModoMostrarStock,
  PublicacionFila,
  VisibilidadPublicacion,
} from "./usePublicaciones";

/** Lo que se edita en el formulario: los números van como texto, así se puede borrar el campo. */
export interface ValoresConfiguracion {
  visibilidad: VisibilidadPublicacion;
  nombreUnidadVenta: string;
  unidadesPorBulto: string;
  cantidadMinima: string;
  multiploVenta: string;
  mostrarStock: ModoMostrarStock;
  permitePedirSinStock: boolean;
  descripcionLarga: string;
}

/** Los mismos valores por defecto que la base: "Unidad", 1, 1, 1, rango y sin pedir sin stock. */
export const CONFIGURACION_INICIAL: ValoresConfiguracion = {
  visibilidad: "SOLO_CLIENTES",
  nombreUnidadVenta: "Unidad",
  unidadesPorBulto: "1",
  cantidadMinima: "1",
  multiploVenta: "1",
  mostrarStock: "RANGO",
  permitePedirSinStock: false,
  descripcionLarga: "",
};

export type CampoConfiguracion = "visibilidad" | "unidad" | "cantidades" | "stock" | "descripcion";

export type ErroresConfiguracion = Partial<
  Record<
    "nombreUnidadVenta" | "unidadesPorBulto" | "cantidadMinima" | "multiploVenta" | "descripcionLarga",
    string
  >
>;

/** Texto → número; vacío o no numérico da `NaN` (que la validación marca como inválido). */
export function aNumero(texto: string): number {
  return texto.trim() === "" ? Number.NaN : Number(texto);
}

/** Entero de 1 a 100.000 (R5). */
const enRango = (n: number) => Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA;

/** Valores del formulario a partir de una publicación guardada. */
export function valoresDeFila(fila: PublicacionFila): ValoresConfiguracion {
  return {
    visibilidad: fila.visibilidad,
    nombreUnidadVenta: fila.nombreUnidadVenta,
    unidadesPorBulto: String(fila.unidadesPorBulto),
    cantidadMinima: String(fila.cantidadMinima),
    multiploVenta: String(fila.multiploVenta),
    mostrarStock: fila.mostrarStock,
    permitePedirSinStock: fila.permitePedirSinStock,
    descripcionLarga: fila.descripcionLarga ?? "",
  };
}

/**
 * Errores a mostrar al lado de cada campo (R5). El mínimo y el múltiplo se controlan
 * cada uno por su lado y, si los dos están bien, que el mínimo sea múltiplo del múltiplo.
 */
export function erroresConfiguracion(
  valores: ValoresConfiguracion,
  campos: readonly CampoConfiguracion[] = ["unidad", "cantidades", "descripcion"],
): ErroresConfiguracion {
  const errores: ErroresConfiguracion = {};

  if (campos.includes("unidad")) {
    const nombre = valores.nombreUnidadVenta.trim();
    if (nombre.length < 1) {
      errores.nombreUnidadVenta = "El nombre de la unidad es obligatorio";
    } else if (nombre.length > NOMBRE_UNIDAD_MAXIMO) {
      errores.nombreUnidadVenta = `El nombre de la unidad no puede exceder los ${NOMBRE_UNIDAD_MAXIMO} caracteres`;
    }
    const unidades = aNumero(valores.unidadesPorBulto);
    if (!enRango(unidades)) {
      errores.unidadesPorBulto =
        "Las unidades por bulto tienen que ser un número entero entre 1 y 100.000";
    }
  }

  if (campos.includes("cantidades")) {
    const cantidadMinima = aNumero(valores.cantidadMinima);
    const multiploVenta = aNumero(valores.multiploVenta);
    // Cada uno se controla solo (entero de 1 a 100.000); con el otro en 1, `validarCantidades`
    // devuelve el mensaje de rango del que está mal, y el del múltiplo solo si este es válido.
    const errorMinimo = enRango(cantidadMinima)
      ? null
      : validarCantidades({ cantidadMinima, multiploVenta: 1 });
    const errorMultiplo = enRango(multiploVenta)
      ? null
      : validarCantidades({ cantidadMinima: 1, multiploVenta });
    if (errorMinimo) errores.cantidadMinima = errorMinimo;
    if (errorMultiplo) errores.multiploVenta = errorMultiplo;
    if (!errorMinimo && !errorMultiplo) {
      const errorConjunto = validarCantidades({ cantidadMinima, multiploVenta });
      if (errorConjunto) errores.cantidadMinima = errorConjunto;
    }
  }

  if (campos.includes("descripcion") && valores.descripcionLarga.length > DESCRIPCION_LARGA_MAXIMA) {
    errores.descripcionLarga = `La descripción no puede exceder los ${DESCRIPCION_LARGA_MAXIMA} caracteres`;
  }

  return errores;
}

export const hayErrores = (errores: ErroresConfiguracion) => Object.keys(errores).length > 0;

/**
 * Cuerpo de la configuración para la API. Con `incluirDescripcionLarga` manda también
 * la descripción (vacía = `null`, se muestra el detalle del artículo).
 */
export function aConfiguracionApi(
  valores: ValoresConfiguracion,
  incluirDescripcionLarga = false,
): ConfiguracionPublicacionApi {
  return {
    visibilidad: valores.visibilidad,
    nombreUnidadVenta: valores.nombreUnidadVenta.trim(),
    unidadesPorBulto: aNumero(valores.unidadesPorBulto),
    cantidadMinima: aNumero(valores.cantidadMinima),
    multiploVenta: aNumero(valores.multiploVenta),
    mostrarStock: valores.mostrarStock,
    permitePedirSinStock: valores.permitePedirSinStock,
    ...(incluirDescripcionLarga
      ? { descripcionLarga: valores.descripcionLarga.trim() || null }
      : {}),
  };
}
