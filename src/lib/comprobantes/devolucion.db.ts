/**
 * Lectura desde Prisma de lo ya devuelto de un presupuesto o remito
 * (SPEC-COMP-003). Es el espejo de `SELECT_ACREDITADO` / `acreditadoDe()` de la
 * Nota de Crédito: la devolución cuenta lo devuelto por artículo, igual que ella.
 */
import type { CantidadArticulo } from "./notaCredito";

/** Cantidades de cada devolución ya emitida sobre un presupuesto o remito. */
export const SELECT_DEVUELTO = {
  Comprobante_Comprobante_Devolucion_IdToComprobante: {
    select: {
      DetalleComprobante: {
        where: { EstaEliminado: false },
        select: { ArticuloId: true, Cantidad: true },
      },
    },
  },
} as const;

type Numerico = number | string | { toString(): string };

/** Cantidades devueltas, por artículo, de las devoluciones leídas con `SELECT_DEVUELTO`. */
export function devueltoDe(
  devoluciones: {
    Comprobante_Comprobante_Devolucion_IdToComprobante: {
      DetalleComprobante: { ArticuloId: bigint | number | null; Cantidad: Numerico }[];
    };
  }[],
): CantidadArticulo[] {
  return devoluciones.flatMap((d) =>
    d.Comprobante_Comprobante_Devolucion_IdToComprobante.DetalleComprobante.map((r) => ({
      articuloId: Number(r.ArticuloId),
      cantidad: Number(r.Cantidad),
    })),
  );
}
