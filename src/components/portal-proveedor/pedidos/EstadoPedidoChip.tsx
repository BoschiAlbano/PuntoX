"use client";

import { Chip } from "@heroui/react";
import { COLOR_ESTADO, type EstadoPedido } from "./tipos";

/** Texto corto del estado para la tabla (el largo, "En revisión del proveedor", es de la tienda). */
const TEXTO_CORTO: Record<EstadoPedido, string> = {
  EN_REVISION: "En revisión",
  PENDIENTE: "Pendiente",
  FACTURADO: "Facturado",
  RECHAZADO: "Rechazado",
  CANCELADO: "Cancelado",
  EN_REPARTO: "En reparto",
  ENTREGADO: "Entregado",
  ENTREGADO_PARCIAL: "Entregado parcial",
  NO_ENTREGADO: "No entregado",
  ANULADO: "Anulado",
};

/** Chip con el estado de un pedido. */
export function EstadoPedidoChip({ estado }: { estado: EstadoPedido }) {
  return (
    <Chip size="sm" variant="flat" color={COLOR_ESTADO[estado]}>
      {TEXTO_CORTO[estado]}
    </Chip>
  );
}
