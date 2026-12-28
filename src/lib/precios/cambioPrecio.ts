import type {
  TipoAjustePrecio,
  TipoObjetivo,
  TipoRedondeo,
} from "@/lib/validations/actualizar-precios.schema";
import { aplicarRedondeo } from "@/lib/precios/redondeo";

/**
 * Cálculo de un cambio masivo de precios (SPEC-PREC-001, PD3).
 * Funciones puras: las usan el servidor y la vista previa del navegador, así
 * que acá no puede entrar Prisma ni ningún import de servidor.
 */

/** Regla de ajuste. El valor siempre es positivo; el tipo indica la dirección. */
export interface ReglaCambioPrecio {
  objetivo: TipoObjetivo;
  /** Solo para `lista_especifica`. Sin valor, no se filtra por lista. */
  listaPrecioId?: number | null;
  tipo: TipoAjustePrecio;
  valor: number;
  redondear: boolean;
  redondeoTipo: TipoRedondeo;
}

export interface ArticuloParaCambio<Id extends bigint | number> {
  id: Id;
  costo: number;
  /** Precios vigentes en las listas activas del artículo. */
  listas: { listaPrecioId: Id; porcentaje: number; precio: number }[];
}

export interface RenglonCambioPrecio<Id extends bigint | number> {
  articuloId: Id;
  /** `null` = el renglón es el costo del artículo. */
  listaPrecioId: Id | null;
  precioAnterior: number;
  precioNuevo: number;
  /** Porcentajes de ganancia; `null` en el renglón del costo. */
  porcentajeAnterior: number | null;
  porcentajeNuevo: number | null;
}

export interface ResultadoCambioPrecio<Id extends bigint | number> {
  /** Todos los renglones calculados, también los que quedan igual. */
  renglones: RenglonCambioPrecio<Id>[];
  advertencias: string[];
}

/** Aplica el ajuste sobre una base; `null` si el resultado es negativo. */
function ajustar(
  tipo: TipoAjustePrecio,
  valor: number,
  base: number,
): number | null {
  let nuevo: number;

  switch (tipo) {
    case "incremento_porcentaje":
      nuevo = base * (1 + valor / 100);
      break;
    case "decremento_porcentaje":
      nuevo = base * (1 - valor / 100);
      break;
    case "incremento_fijo":
      nuevo = base + valor;
      break;
    case "decremento_fijo":
      nuevo = base - valor;
      break;
    default:
      return null;
  }

  return nuevo < 0 ? null : nuevo;
}

/**
 * Calcula los precios nuevos de cada artículo según la regla.
 * - Costo: ajusta el costo y recalcula las listas con su mismo % de ganancia.
 * - Listas: ajusta el % de ganancia y recalcula el precio desde el costo; sin
 *   costo, el artículo se omite y se informa.
 */
export function calcularCambio<Id extends bigint | number>({
  articulos,
  regla,
}: {
  articulos: ArticuloParaCambio<Id>[];
  regla: ReglaCambioPrecio;
}): ResultadoCambioPrecio<Id> {
  const renglones: RenglonCambioPrecio<Id>[] = [];
  const advertencias: string[] = [];
  const redondear = (precio: number) =>
    aplicarRedondeo(precio, regla.redondear ? regla.redondeoTipo : "none");

  for (const { id, costo, listas } of articulos) {
    if (regla.objetivo === "costo") {
      const costoCrudo = ajustar(regla.tipo, regla.valor, costo);
      if (costoCrudo === null || costoCrudo <= 0) {
        advertencias.push(
          `Artículo Id=${id}: el costo resultante sería inválido (${costoCrudo})`,
        );
        continue;
      }

      const costoNuevo = redondear(costoCrudo);
      if (costoNuevo <= 0) {
        advertencias.push(
          `Artículo Id=${id}: el costo resultante sería inválido (${costoNuevo})`,
        );
        continue;
      }
      renglones.push({
        articuloId: id,
        listaPrecioId: null,
        precioAnterior: costo,
        precioNuevo: costoNuevo,
        porcentajeAnterior: null,
        porcentajeNuevo: null,
      });

      for (const { listaPrecioId, porcentaje, precio } of listas) {
        const precioCrudo = costoNuevo * (1 + porcentaje / 100);
        if (precioCrudo < 0) continue;
        renglones.push({
          articuloId: id,
          listaPrecioId,
          precioAnterior: precio,
          precioNuevo: redondear(precioCrudo),
          porcentajeAnterior: porcentaje,
          porcentajeNuevo: porcentaje, // mantiene el mismo markup
        });
      }
      continue;
    }

    if (!(costo > 0)) {
      advertencias.push(
        `Artículo Id=${id}: sin precio de costo, no se puede recalcular el precio desde el % de ganancia`,
      );
      continue;
    }

    for (const { listaPrecioId, porcentaje, precio } of listas) {
      if (
        regla.objetivo === "lista_especifica" &&
        regla.listaPrecioId != null &&
        Number(listaPrecioId) !== regla.listaPrecioId
      ) {
        continue;
      }

      const porcentajeCrudo = ajustar(regla.tipo, regla.valor, porcentaje);
      if (porcentajeCrudo === null) {
        advertencias.push(
          `Artículo Id=${id} / Lista Id=${listaPrecioId}: el porcentaje resultante sería inválido (${porcentajeCrudo})`,
        );
        continue;
      }

      const porcentajeNuevo = Math.round(porcentajeCrudo * 100) / 100;
      renglones.push({
        articuloId: id,
        listaPrecioId,
        precioAnterior: precio,
        precioNuevo: redondear(costo * (1 + porcentajeNuevo / 100)),
        porcentajeAnterior: porcentaje,
        porcentajeNuevo,
      });
    }
  }

  return { renglones, advertencias };
}

/** Deja solo los renglones que cambian el precio o el % de ganancia. */
export function renglonesConCambio<Id extends bigint | number>(
  renglones: RenglonCambioPrecio<Id>[],
): RenglonCambioPrecio<Id>[] {
  return renglones.filter(
    (r) =>
      r.precioNuevo !== r.precioAnterior ||
      r.porcentajeNuevo !== r.porcentajeAnterior,
  );
}
