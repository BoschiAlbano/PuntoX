/**
 * Ventas netas de un período: la única definición que usan Analíticas, el
 * Dashboard y el resumen diario, para que muestren los mismos números.
 *
 *   ingresos = ventas + Notas de Débito − (Notas de Crédito + Devoluciones)
 *
 * - Ventas: Facturas A/B/C, Presupuestos y Remitos.
 * - `Comprobante.Total` ya trae el descuento aplicado: no se vuelve a restar.
 * - No cuentan las compras ni los cobros de cuenta corriente (el cobro de una
 *   venta a cuenta corriente no es otra venta).
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPOS_CREDITO_VENTA,
} from "@/lib/constants/comprobantes";

export const TIPOS_VENTA: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
];

/** Ventas más las notas y devoluciones que las corrigen. */
export const TIPOS_VENTA_NETA: number[] = [
  ...TIPOS_VENTA,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
  ...TIPOS_CREDITO_VENTA,
];

/** +1 suma (ventas y Notas de Débito), −1 resta (Notas de Crédito y Devoluciones). */
export const signoVenta = (tipoComprobante: number): 1 | -1 =>
  TIPOS_CREDITO_VENTA.includes(tipoComprobante) ? -1 : 1;

export interface ResumenVentas {
  /** Ventas + ND − NC − devoluciones (con IVA y con el descuento ya aplicado). */
  ingresos: number;
  /** Descuentos de las ventas. */
  descuentos: number;
  /** IVA de ventas + ND − NC − devoluciones. */
  iva: number;
  /** Cantidad de ventas (sin notas). */
  tickets: number;
  notasCredito: number;
  /** Devoluciones no fiscales (aparte de las Notas de Crédito). */
  devoluciones: number;
  notasDebito: number;
  /** Ingresos − (costo de lo vendido − costo de lo devuelto con NC o devolución). */
  margen: number;
}

export interface TotalesPorTipo {
  TipoComprobante: number;
  _sum: {
    Total: unknown;
    Descuento: unknown;
    Iva21: unknown;
    Iva105: unknown;
  };
  _count: { Id: number };
}

const n = (v: unknown) => Number(v ?? 0);
const centavos = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Combina los totales por tipo de comprobante (sin base de datos). */
export function combinarResumen(
  grupos: TotalesPorTipo[],
  costoVendido: number,
  costoDevuelto: number,
): ResumenVentas {
  let ingresos = 0;
  let descuentos = 0;
  let iva = 0;
  let tickets = 0;
  let notasCredito = 0;
  let devoluciones = 0;
  let notasDebito = 0;

  for (const g of grupos) {
    const tipo = g.TipoComprobante;
    if (!TIPOS_VENTA_NETA.includes(tipo)) continue;
    const signo = signoVenta(tipo);
    ingresos += signo * n(g._sum.Total);
    iva += signo * (n(g._sum.Iva21) + n(g._sum.Iva105));
    if (tipo === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO) {
      notasCredito += g._count.Id;
    } else if (tipo === TIPO_COMPROBANTE_VENTA.DEVOLUCION) {
      devoluciones += g._count.Id;
    } else if (tipo === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO) {
      notasDebito += g._count.Id;
    } else {
      descuentos += n(g._sum.Descuento);
      tickets += g._count.Id;
    }
  }

  return {
    ingresos: centavos(ingresos),
    descuentos: centavos(descuentos),
    iva: centavos(iva),
    tickets,
    notasCredito,
    devoluciones,
    notasDebito,
    margen: centavos(ingresos - (costoVendido - costoDevuelto)),
  };
}

/** Resumen de ventas netas del comercio (y sucursal, si se pasa) en `fecha`. */
export async function resumenVentas(params: {
  tenantId: bigint;
  fecha: Prisma.DateTimeFilter;
  sucursalId?: bigint;
}): Promise<ResumenVentas> {
  const comprobante = {
    TenantId: params.tenantId,
    EstaEliminado: false,
    Fecha: params.fecha,
    ...(params.sucursalId !== undefined && { SucursalId: params.sucursalId }),
  };
  const costoDe = (tipos: number[]) =>
    prisma.detalleComprobante.aggregate({
      where: {
        TenantId: params.tenantId,
        EstaEliminado: false,
        Comprobante: { ...comprobante, TipoComprobante: { in: tipos } },
      },
      _sum: { Costo: true },
    });

  const [grupos, vendido, devuelto] = await Promise.all([
    prisma.comprobante.groupBy({
      by: ["TipoComprobante"],
      where: { ...comprobante, TipoComprobante: { in: TIPOS_VENTA_NETA } },
      _sum: { Total: true, Descuento: true, Iva21: true, Iva105: true },
      _count: { Id: true },
    }),
    costoDe(TIPOS_VENTA),
    costoDe([...TIPOS_CREDITO_VENTA]),
  ]);

  return combinarResumen(
    grupos as unknown as TotalesPorTipo[],
    n(vendido._sum.Costo),
    n(devuelto._sum.Costo),
  );
}

/** Lo vendido a un cliente: mismo criterio que `resumenVentas()`. */
export interface VentasDeCliente {
  clienteId: number;
  /** Ventas + ND − NC − devoluciones. */
  vendido: number;
  /** Cantidad de ventas (sin notas). */
  ventas: number;
  /** Fecha de su última venta en el período; `null` si solo tuvo notas. */
  ultimaVenta: Date | null;
}

/**
 * Ventas netas por cliente, en una sola consulta (SPEC-CALLE-001 PD10). Las notas y devoluciones
 * no guardan el cliente: se llega por el comprobante que corrigen (y, si una Nota de Crédito
 * corrige una Nota de Débito, por el de esta). `desde` inclusive, `hasta` exclusivo.
 */
export async function ventasPorCliente(params: {
  tenantId: bigint;
  desde?: Date;
  hasta?: Date;
}): Promise<VentasDeCliente[]> {
  const desde = params.desde ?? new Date(0);
  const hasta = params.hasta ?? new Date("9999-01-01T00:00:00Z");
  const filas = await prisma.$queryRaw<
    { ClienteId: bigint; Vendido: unknown; Ventas: number; UltimaVenta: Date | null }[]
  >`
    SELECT x."ClienteId",
           SUM(CASE WHEN x."TipoComprobante" = ANY(${[...TIPOS_CREDITO_VENTA]}::int[])
                    THEN -x."Total" ELSE x."Total" END) AS "Vendido",
           (COUNT(*) FILTER (WHERE x."TipoComprobante" = ANY(${TIPOS_VENTA}::int[])))::int AS "Ventas",
           MAX(x."Fecha") FILTER (WHERE x."TipoComprobante" = ANY(${TIPOS_VENTA}::int[])) AS "UltimaVenta"
    FROM (
      SELECT c."TipoComprobante", c."Total", c."Fecha",
             COALESCE(f."ClienteId", p."ClienteId", r."ClienteId") AS "ClienteId"
      FROM "Comprobante" c
      LEFT JOIN "Comprobante_NotaCredito" nc ON nc."Id" = c."Id"
      LEFT JOIN "Comprobante_Devolucion" dv ON dv."Id" = c."Id"
      LEFT JOIN "Comprobante_NotaDebito" nd
        ON nd."Id" = COALESCE(nc."ComprobanteId", dv."ComprobanteId", c."Id")
      LEFT JOIN "Comprobante_Factura" f
        ON f."Id" = COALESCE(nd."ComprobanteId", nc."ComprobanteId", dv."ComprobanteId", c."Id")
      LEFT JOIN "Comprobante_Presupuesto" p
        ON p."Id" = COALESCE(nd."ComprobanteId", nc."ComprobanteId", dv."ComprobanteId", c."Id")
      LEFT JOIN "Comprobante_Remito" r
        ON r."Id" = COALESCE(nd."ComprobanteId", nc."ComprobanteId", dv."ComprobanteId", c."Id")
      WHERE c."TenantId" = ${params.tenantId}
        AND c."EstaEliminado" = false
        AND c."TipoComprobante" = ANY(${TIPOS_VENTA_NETA}::int[])
        AND c."Fecha" >= ${desde} AND c."Fecha" < ${hasta}
    ) x
    WHERE x."ClienteId" IS NOT NULL
    GROUP BY x."ClienteId"`;
  return filas.map((f) => ({
    clienteId: Number(f.ClienteId),
    vendido: centavos(n(f.Vendido)),
    ventas: f.Ventas,
    ultimaVenta: f.UltimaVenta,
  }));
}
