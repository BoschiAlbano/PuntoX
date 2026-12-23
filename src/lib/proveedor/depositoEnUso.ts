/**
 * Depósito de pedidos en uso (SPEC-PROV-005, D16, PD6, `STOCK-12`).
 *
 * El depósito de pedidos no se puede cambiar mientras tenga pedidos abiertos, y
 * la pantalla de sucursales no deja desactivar la sucursal que es el depósito.
 * Una sola función para las dos pantallas.
 */
import type { EstadoPedidoB2B, Prisma } from "../../../prisma/generated/prisma";

/** Cliente de Prisma (o de una transacción) con lo que usa esta función. */
export type DbDepositoEnUso = Pick<Prisma.TransactionClient, "pedidoB2B" | "sucursal">;

/**
 * Estados finales de un pedido. Un pedido está **abierto** si no está en uno de
 * estos: `EN_REVISION`, `PENDIENTE`, `FACTURADO`, `EN_REPARTO` y `NO_ENTREGADO`
 * (este último vuelve a salir) siguen abiertos. Los estados que sumen otras specs
 * se agregan acá según sean finales o no (SPEC-PROV-008, spec 11).
 */
export const ESTADOS_PEDIDO_CERRADOS: EstadoPedidoB2B[] = [
  "CANCELADO",
  "RECHAZADO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
  "ANULADO",
];

/** D16: texto al intentar dar de baja la sucursal que es el depósito de pedidos. */
export const MENSAJE_DEPOSITO_NO_SE_DESACTIVA =
  "Es el depósito de pedidos: cambialo antes en el perfil";

/** D16: texto al intentar cambiar el depósito con pedidos abiertos. */
export function mensajeDepositoEnUso(
  pedidosAbiertos: number,
  nombreSucursal: string,
): string {
  const pedidos =
    pedidosAbiertos === 1
      ? "1 pedido sin entregar"
      : `${pedidosAbiertos} pedidos sin entregar`;
  return `Hay ${pedidos} en ${nombreSucursal}: terminalos antes de cambiar el depósito`;
}

export type DepositoEnUso = {
  enUso: boolean;
  /** Pedidos abiertos (los que no están en `ESTADOS_PEDIDO_CERRADOS`). */
  pedidosAbiertos: number;
  /** Texto de D16 para el perfil; solo si `enUso`. */
  mensaje?: string;
};

/**
 * ¿La sucursal es el depósito de pedidos de algún pedido abierto del proveedor?
 * Siempre filtra por el comercio (`ProveedorTenantId`).
 */
export async function depositoEnUso(
  db: DbDepositoEnUso,
  tenantId: number | bigint,
  sucursalId: number | bigint,
): Promise<DepositoEnUso> {
  const pedidosAbiertos = await db.pedidoB2B.count({
    where: {
      ProveedorTenantId: BigInt(tenantId),
      DepositoId: BigInt(sucursalId),
      Estado: { notIn: ESTADOS_PEDIDO_CERRADOS },
    },
  });
  if (pedidosAbiertos === 0) return { enUso: false, pedidosAbiertos: 0 };

  const sucursal = await db.sucursal.findFirst({
    where: { Id: BigInt(sucursalId), TenantId: BigInt(tenantId) },
    select: { Nombre: true },
  });
  return {
    enUso: true,
    pedidosAbiertos,
    mensaje: mensajeDepositoEnUso(pedidosAbiertos, sucursal?.Nombre ?? "el depósito"),
  };
}
