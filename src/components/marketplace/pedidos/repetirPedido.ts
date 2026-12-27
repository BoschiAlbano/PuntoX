/**
 * Cuentas de "Repetir pedido" (SPEC-PROV-005, D21, Q10, Q11). Funciones puras: no copian
 * precios; toman lo que devolvió `POST /api/marketplace/carrito/validar` con las cantidades
 * del pedido y dejan el carrito listo para que la tienda revise y envíe.
 */
import { CANTIDAD_MAXIMA_CARRITO } from "@/store/useCarritoB2BStore";

/** Lo que usa de un renglón validado (`RenglonCarritoValidadoDto` del hook). */
export interface RenglonParaAjustar {
  articuloId: number;
  descripcion: string;
  cantidad: number;
  cantidadMinima: number;
  multiploVenta: number;
  error: { codigo: string; texto: string } | null;
}

export interface RenglonRepetido {
  articuloId: number;
  cantidad: number;
}

export interface ResultadoAjuste {
  /** Renglones que quedan en el carrito, con las cantidades ya ajustadas. */
  renglones: RenglonRepetido[];
  /** "Coca-Cola: ajustado al múltiplo de 6" (solo de lo que venía del pedido). */
  ajustes: string[];
  /** Descripción de lo que ya no se puede pedir. */
  noDisponibles: string[];
}

/**
 * Qué se repite de un pedido (D10, D21): lo que la tienda pidió (`cantidad`), aunque se haya
 * facturado menos. Los renglones que agregó el proveedor al facturar (pedido 0) no se repiten.
 * Un artículo que pasó el tope de su promoción tiene dos renglones: vuelve como uno solo, con las
 * cantidades sumadas (SPEC-PROV-013).
 */
export function renglonesParaRepetir(
  renglones: ReadonlyArray<{ articuloId: number; cantidad: number }>,
): RenglonRepetido[] {
  return mezclarRenglones([], renglones.filter((r) => r.cantidad > 0));
}

/** La cantidad válida más cercana por arriba: desde el mínimo y de a múltiplo. */
export function cantidadAjustada(cantidad: number, minimo: number, multiplo: number): number {
  const paso = Math.max(Math.trunc(multiplo) || 1, 1);
  const desde = Math.max(Math.trunc(cantidad) || 0, Math.max(Math.trunc(minimo) || 1, 1));
  return Math.ceil(desde / paso) * paso;
}

/** Suma las cantidades de los renglones que se repiten (mismo artículo). */
export function mezclarRenglones(
  base: ReadonlyArray<RenglonRepetido>,
  nuevos: ReadonlyArray<RenglonRepetido>,
): RenglonRepetido[] {
  const mapa = new Map<number, number>();
  for (const r of [...base, ...nuevos]) {
    mapa.set(r.articuloId, Math.min((mapa.get(r.articuloId) ?? 0) + r.cantidad, CANTIDAD_MAXIMA_CARRITO));
  }
  return [...mapa].map(([articuloId, cantidad]) => ({ articuloId, cantidad }));
}

/**
 * D21: sobre el carrito validado, sube a la cantidad válida lo que no cumple el mínimo o
 * el múltiplo de hoy (con su aviso) y saca lo que ya no está publicado. El resto
 * (por ejemplo, sin stock) se queda con su error para que la tienda lo resuelva.
 */
export function ajustarRepeticion(
  validados: ReadonlyArray<RenglonParaAjustar>,
  idsDelPedido: ReadonlySet<number>,
): ResultadoAjuste {
  const renglones: RenglonRepetido[] = [];
  const ajustes: string[] = [];
  const noDisponibles: string[] = [];

  for (const r of validados) {
    const codigo = r.error?.codigo;
    if (codigo === "NO_DISPONIBLE") {
      noDisponibles.push(r.descripcion);
      continue;
    }
    if (codigo === "MINIMO" || codigo === "MULTIPLO") {
      const nueva = cantidadAjustada(r.cantidad, r.cantidadMinima, r.multiploVenta);
      if (idsDelPedido.has(r.articuloId)) {
        const porMinimo = r.cantidad < r.cantidadMinima && nueva === r.cantidadMinima;
        ajustes.push(
          `${r.descripcion}: ajustado al ${porMinimo ? "mínimo" : "múltiplo"} de ${
            porMinimo ? r.cantidadMinima : r.multiploVenta
          }`,
        );
      }
      renglones.push({ articuloId: r.articuloId, cantidad: nueva });
      continue;
    }
    renglones.push({ articuloId: r.articuloId, cantidad: r.cantidad });
  }
  return { renglones, ajustes, noDisponibles };
}

/** "2 artículos ya no están disponibles: A, B". */
export function textoNoDisponibles(nombres: ReadonlyArray<string>): string {
  const n = nombres.length;
  const frase = n === 1 ? "1 artículo ya no está disponible" : `${n} artículos ya no están disponibles`;
  return `${frase}: ${nombres.join(", ")}`;
}
