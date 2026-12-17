/**
 * Fecha de entrega de un pedido tal como la ven las pantallas (SPEC-PROV-007, D8, D11).
 *
 * Una sola forma para la bandeja y el detalle del proveedor y para "Mis pedidos" de la tienda:
 * `{ fecha, zonaId, zonaNombre, texto }`. El texto sale de `textoPedido()` (R1: nada se calcula
 * acá). Sin fecha (proveedor sin zonas, R6) todo va en `null`.
 */
import type { FormaEntregaPedido } from "../../../prisma/generated/prisma";
import { fechaDeDb } from "@/lib/reparto/contexto";
import { textoPedido } from "@/lib/reparto/fechaEntrega";

/** Lo que hay que leer del pedido (`select`) para armar su entrega. */
export const SELECT_ENTREGA_PEDIDO = {
  FechaEntregaEstimada: true,
  ZonaRepartoId: true,
  ZonaReparto: { select: { Nombre: true } },
} as const;

export interface EntregaPedido {
  /** "AAAA-MM-DD" o `null` si el pedido no tiene fecha. */
  fecha: string | null;
  zonaId: number | null;
  zonaNombre: string | null;
  /** "Entrega estimada: viernes 11/12", "Para retirar desde el martes 15/12", "… (aproximada)". */
  texto: string | null;
}

/** La entrega de un pedido a partir de lo que guarda (`SELECT_ENTREGA_PEDIDO` + la forma de entrega). */
export function entregaDelPedido(p: {
  FormaEntrega: FormaEntregaPedido;
  FechaEntregaEstimada?: Date | null;
  ZonaRepartoId?: bigint | null;
  ZonaReparto?: { Nombre: string } | null;
}): EntregaPedido {
  const fecha = fechaDeDb(p.FechaEntregaEstimada ?? null);
  const zonaId = p.ZonaRepartoId === null || p.ZonaRepartoId === undefined ? null : Number(p.ZonaRepartoId);
  return {
    fecha,
    zonaId,
    zonaNombre: p.ZonaReparto?.Nombre ?? null,
    texto: textoPedido({ fecha, formaEntrega: p.FormaEntrega, zonaId }),
  };
}
