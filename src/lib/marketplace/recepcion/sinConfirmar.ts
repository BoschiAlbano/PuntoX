/**
 * Pedidos entregados que la tienda todavía no confirmó (SPEC-PROV-009, D12, T10).
 * Es liviano a propósito: lo usan la lista de "Mis pedidos" (el número del menú) y la tarea diaria
 * del recordatorio, y no arrastra nada de compras ni de cuentas corrientes.
 */
import prisma from "@/DB/prisma";
import type { EstadoPedidoB2B } from "../../../../prisma/generated/prisma";

/** Estados en los que el pedido ya se entregó y corresponde que la tienda confirme (D12). */
export const ESTADOS_ENTREGADOS: EstadoPedidoB2B[] = ["ENTREGADO", "ENTREGADO_PARCIAL"];

/**
 * Cuántos pedidos de la tienda están entregados y sin confirmar la recepción. El comercio sale de
 * la sesión: filtra siempre por `TiendaTenantId`.
 */
export async function contarPedidosSinConfirmar(tiendaTenantId: bigint | number): Promise<number> {
  return prisma.pedidoB2B.count({
    where: {
      TiendaTenantId: BigInt(tiendaTenantId),
      Estado: { in: ESTADOS_ENTREGADOS },
      RecepcionConfirmada: false,
    },
  });
}
