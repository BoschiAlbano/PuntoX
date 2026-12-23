"use client";

/**
 * "Entregar en el local" (SPEC-PROV-008, D18): el formulario de una parada sin carga, con "Retiró".
 * Los renglones del pedido (para un parcial) vienen en la fila de "Para retirar" (así alcanza con
 * el permiso de entregas) o del detalle del pedido.
 */
import { FormularioEntregaModal, type DestinoEntrega } from "./FormularioEntrega";
import type { FilaParaEntregar } from "./tipos";

/** Lo que necesita el formulario: lo dan la fila de "Para retirar" y el detalle del pedido. */
export type PedidoParaEntregarEnLocal = Pick<
  FilaParaEntregar,
  "pedidoId" | "numero" | "condicionPago" | "montoACobrar" | "renglones"
> & { cliente: { nombre: string } };

interface Props {
  /** El pedido a entregar; `null` cierra el modal. */
  pedido: PedidoParaEntregarEnLocal | null;
  onClose: () => void;
}

export function EntregarEnLocalModal({ pedido, onClose }: Props) {
  const destino: DestinoEntrega | null = pedido
    ? {
        tipo: "LOCAL",
        pedidoId: pedido.pedidoId,
        numero: pedido.numero,
        cliente: pedido.cliente.nombre,
        condicionPago: pedido.condicionPago,
        montoACobrar: pedido.montoACobrar,
      }
    : null;

  return (
    <FormularioEntregaModal
      destino={destino}
      renglones={pedido?.renglones}
      renglonesEstado="listo"
      onClose={onClose}
    />
  );
}
