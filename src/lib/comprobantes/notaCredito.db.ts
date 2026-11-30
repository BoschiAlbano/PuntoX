/** Lectura desde Prisma de lo que necesita el cálculo de notas de crédito. */
import type { CantidadArticulo, LineaFactura } from "./notaCredito";

/** Campos de un renglón de factura. */
export const SELECT_LINEA = {
  Id: true,
  ArticuloId: true,
  Codigo: true,
  Descripcion: true,
  Cantidad: true,
  Precio: true,
  SubTotal: true,
  Iva: true,
  Costo: true,
} as const;

/** Cantidades de cada nota de crédito ya emitida sobre una factura. */
export const SELECT_ACREDITADO = {
  Comprobante_Comprobante_NotaCredito_IdToComprobante: {
    select: {
      DetalleComprobante: {
        where: { EstaEliminado: false },
        select: { ArticuloId: true, Cantidad: true },
      },
    },
  },
} as const;

type Numerico = number | string | { toString(): string };

export function aLineaFactura(d: {
  Id: bigint | number;
  ArticuloId: bigint | number | null;
  Codigo: string;
  Descripcion: string;
  Cantidad: Numerico;
  Precio: Numerico;
  SubTotal: Numerico;
  Iva: Numerico;
  Costo: Numerico;
}): LineaFactura {
  return {
    detalleId: Number(d.Id),
    articuloId: Number(d.ArticuloId),
    codigo: d.Codigo,
    descripcion: d.Descripcion,
    cantidad: Number(d.Cantidad),
    precio: Number(d.Precio),
    subtotal: Number(d.SubTotal),
    iva: Number(d.Iva),
    costo: Number(d.Costo),
  };
}

export function acreditadoDe(
  notas: {
    Comprobante_Comprobante_NotaCredito_IdToComprobante: {
      DetalleComprobante: { ArticuloId: bigint | number | null; Cantidad: Numerico }[];
    };
  }[],
): CantidadArticulo[] {
  return notas.flatMap((n) =>
    n.Comprobante_Comprobante_NotaCredito_IdToComprobante.DetalleComprobante.map(
      (d) => ({ articuloId: Number(d.ArticuloId), cantidad: Number(d.Cantidad) }),
    ),
  );
}
