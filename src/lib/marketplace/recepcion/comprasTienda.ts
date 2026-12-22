/**
 * Lecturas de las compras de la PROPIA tienda sobre un pedido (SPEC-PROV-009): compras, pagos al
 * proveedor y NC de proveedor. No son datos del proveedor (para eso está `lectura.ts`, `TIENDA-1`):
 * son comprobantes del comercio de la sesión.
 *
 * Todas exigen `tiendaTenantId` (de la sesión, nunca del body) y filtran siempre por
 * `TenantId = tiendaTenantId`. Hay un test que verifica el filtro de cada consulta.
 */
import type { Prisma } from "../../../../prisma/generated/prisma";
import { TIPO_COMPROBANTE_COMPRA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { redondear2 } from "../importes";

/** Cliente de Prisma (o de una transacción) con lo que leen estas funciones. */
export type DbComprasTienda = Pick<
  Prisma.TransactionClient,
  "comprobante" | "formaPago" | "comprobante_Compra" | "comprobante_CtaCteProveedor"
>;

/** Un importe a centavos enteros. */
const aCentavos = (monto: number): number => Math.round(Number(monto) * 100);

/**
 * D19: una compra de la TIENDA al proveedor local por el mismo total desde `desde`, que no sea la de
 * este pedido. Sin número de factura guardado no se puede detectar la factura duplicada: en su
 * lugar se avisa de esto.
 */
export async function buscarCompraParecida(
  tx: Pick<Prisma.TransactionClient, "comprobante">,
  params: {
    tiendaTenantId: bigint | number;
    proveedorLocalId: bigint | number;
    pedidoId: bigint | number;
    total: number;
    desde: Date;
  },
): Promise<{ id: number; fecha: Date; total: number } | null> {
  const compra = await tx.comprobante.findFirst({
    where: {
      TenantId: BigInt(params.tiendaTenantId),
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
      EstaEliminado: false,
      Total: params.total,
      Fecha: { gte: params.desde },
      Comprobante_Compra: {
        is: {
          ProveedorId: BigInt(params.proveedorLocalId),
          // Lo que ya vino de este mismo pedido no cuenta
          OR: [{ PedidoB2BId: null }, { PedidoB2BId: { not: BigInt(params.pedidoId) } }],
        },
      },
    },
    orderBy: { Fecha: "desc" },
    select: { Id: true, Fecha: true, Total: true },
  });
  return compra ? { id: Number(compra.Id), fecha: compra.Fecha, total: redondear2(Number(compra.Total)) } : null;
}

/**
 * Lo que la tienda pagó al confirmar la compra del pedido: las formas de pago que no son cuenta
 * corriente (D21). En pesos, a centavos.
 */
export async function leerPagadoEnLaCompra(
  tx: Pick<Prisma.TransactionClient, "formaPago">,
  params: { tiendaTenantId: bigint | number; compraId: bigint | number },
): Promise<number> {
  const formas = await tx.formaPago.findMany({
    where: {
      TenantId: BigInt(params.tiendaTenantId),
      ComprobanteId: BigInt(params.compraId),
      EstaEliminado: false,
      TipoPago: { not: TIPO_PAGO.CUENTA_CORRIENTE },
    },
    select: { Monto: true },
  });
  return formas.reduce((suma, f) => suma + aCentavos(Number(f.Monto)), 0) / 100;
}

/**
 * Lo que la tienda pagó después al proveedor por ese pedido: los pagos tipo 9 con ese
 * `PedidoB2BId` (D21). En pesos, a centavos.
 */
export async function leerPagosAlProveedorDelPedido(
  tx: Pick<Prisma.TransactionClient, "comprobante_CtaCteProveedor">,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number },
): Promise<number> {
  const pagos = await tx.comprobante_CtaCteProveedor.findMany({
    where: {
      PedidoB2BId: BigInt(params.pedidoId),
      Comprobante: {
        TenantId: BigInt(params.tiendaTenantId),
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
      },
    },
    select: { Comprobante: { select: { Total: true } } },
  });
  return pagos.reduce((suma, p) => suma + aCentavos(Number(p.Comprobante.Total)), 0) / 100;
}

/**
 * Las observaciones de las NC de proveedor que la tienda registró para ese pedido (tipo 13).
 * Quien llama lee la marca `[nc:{id}]` con `ncIdDeObservacion()` (`pendientes.ts`).
 */
export async function leerObservacionesNcDelPedido(
  tx: Pick<Prisma.TransactionClient, "comprobante_Compra">,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number },
): Promise<(string | null)[]> {
  const ncs = await tx.comprobante_Compra.findMany({
    where: {
      PedidoB2BId: BigInt(params.pedidoId),
      Comprobante: {
        TenantId: BigInt(params.tiendaTenantId),
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
      },
    },
    select: { Observacion: true },
  });
  return ncs.map((nc) => nc.Observacion);
}
