import prisma from "@/DB/prisma";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPOS_CREDITO_VENTA,
} from "@/lib/constants/comprobantes";

/** Tipos de comprobante que entran en la ganancia de ventas de una caja. */
const TIPOS_GANANCIA = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.REMITO,
  ...TIPOS_CREDITO_VENTA,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
];

/** Aporte de un comprobante a la ganancia: total − costo, con signo negativo en la Nota de Crédito y la Devolución. */
function aporteComprobante(comp: {
  Total: unknown;
  TipoComprobante: number;
  DetalleComprobante: { Costo: unknown }[];
}): number {
  const costoComprobante = comp.DetalleComprobante.reduce(
    (sum, det) => sum + Number(det.Costo || 0),
    0,
  );
  const ingreso = Number(comp.Total) - costoComprobante;
  return TIPOS_CREDITO_VENTA.includes(comp.TipoComprobante)
    ? -ingreso
    : ingreso;
}

/**
 * Calcula la ganancia de ventas de una caja iterando por sus comprobantes asociados.
 */
export async function calcularGananciaVentasCaja(cajaId: bigint): Promise<number> {
  const comprobantes = await prisma.comprobante.findMany({
    where: {
      Movimiento: { some: { CajaId: cajaId } },
      TipoComprobante: { in: TIPOS_GANANCIA },
      EstaEliminado: false,
    },
    include: {
      DetalleComprobante: { select: { Costo: true } },
    },
  });

  let gananciaVentas = 0;
  for (const comp of comprobantes) {
    gananciaVentas += aporteComprobante(comp);
  }

  return gananciaVentas;
}

/**
 * Ganancia de ventas de varias cajas con UNA sola consulta (el listado de
 * cajas no hace una consulta por fila). Da el mismo valor que
 * `calcularGananciaVentasCaja` para cada caja: un comprobante suma una vez a
 * cada caja en la que tiene movimientos. Toda caja pedida figura en el mapa
 * (0 si no tiene comprobantes).
 */
export async function calcularGananciaVentasCajas(
  cajaIds: bigint[],
): Promise<Map<bigint, number>> {
  const ganancias = new Map<bigint, number>(cajaIds.map((id) => [id, 0]));
  if (cajaIds.length === 0) return ganancias;

  const comprobantes = await prisma.comprobante.findMany({
    where: {
      Movimiento: { some: { CajaId: { in: cajaIds } } },
      TipoComprobante: { in: TIPOS_GANANCIA },
      EstaEliminado: false,
    },
    include: {
      DetalleComprobante: { select: { Costo: true } },
      // Solo las cajas pedidas: de acá sale a qué caja suma cada comprobante.
      Movimiento: {
        where: { CajaId: { in: cajaIds } },
        select: { CajaId: true },
      },
    },
  });

  for (const comp of comprobantes) {
    const aporte = aporteComprobante(comp);
    // Varios movimientos de un comprobante en la misma caja cuentan una vez.
    const cajasDelComprobante = new Set(comp.Movimiento.map((m) => m.CajaId));
    for (const cajaId of cajasDelComprobante) {
      ganancias.set(cajaId, (ganancias.get(cajaId) ?? 0) + aporte);
    }
  }

  return ganancias;
}
