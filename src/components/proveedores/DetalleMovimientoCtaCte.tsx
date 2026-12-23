"use client";

/**
 * Detalle de un movimiento de la cuenta corriente del proveedor (SPEC-PROV-009, D9, §5.4): el texto
 * del movimiento y, si la compra o la nota de crédito vino de un pedido del Marketplace, la marca
 * "Marketplace" con el link al pedido (decisión del 21/12/2026: no hay lista de compras).
 */
import Link from "next/link";
import { Chip } from "@heroui/react";
import { Store } from "lucide-react";

/** Pantalla del pedido de la tienda. */
export const urlPedidoMarketplace = (pedidoId: number) => `/compras/marketplace/pedidos/${pedidoId}`;

/**
 * El texto del movimiento sin la marca interna `[nc:12]` con la que la tienda reconoce una NC ya
 * registrada (queda al final de la observación).
 */
export function textoDetalleMovimiento(detalles: string): string {
  return detalles.replace(/\s*\[nc:\d+\]/g, "").trim();
}

interface Props {
  detalles: string;
  /** Pedido del Marketplace de origen, si lo hay. */
  pedidoB2BId?: number | null;
}

export function DetalleMovimientoCtaCte({ detalles, pedidoB2BId }: Props) {
  const texto = textoDetalleMovimiento(detalles);
  return (
    <div className="flex items-center gap-2">
      <span
        className="block max-w-[200px] truncate whitespace-nowrap text-sm font-medium text-slate-700"
        title={texto}
      >
        {texto}
      </span>
      {pedidoB2BId != null && (
        <Chip
          as={Link}
          href={urlPedidoMarketplace(pedidoB2BId)}
          size="sm"
          variant="flat"
          color="primary"
          startContent={<Store size={12} aria-hidden />}
          aria-label={`Ver el pedido del Marketplace ${pedidoB2BId}`}
          data-testid={`marca-marketplace-${pedidoB2BId}`}
          className="shrink-0 cursor-pointer text-[10px] font-bold"
        >
          Marketplace
        </Chip>
      )}
    </div>
  );
}
