"use client";

/**
 * "Enviar a entregas" en el detalle de una venta del POS (SPEC-PROV-008, D13, PD10): crea un pedido
 * `INTERNO` ya facturado con esta factura, presupuesto o remito, para que entre en "Para entregar" y
 * en una carga. Solo lo ofrece la pantalla a un proveedor con `entregas:set`. Si el comprobante ya
 * tiene pedido, la API responde 409 con el número y se avisa.
 */
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, addToast } from "@heroui/react";
import { Truck } from "lucide-react";
import { PEDIDOS_QUERY_KEY } from "@/components/portal-proveedor/pedidos/claves";

export const URL_PEDIDO_DESDE_FACTURA = "/api/portal-proveedor/pedidos/desde-factura";

/** Lo que devuelve la API al crear el pedido (201). */
export interface PedidoDesdeFactura {
  id: number;
  numero: number;
  numeroTexto: string;
}

async function enviarAEntregas(comprobanteId: number): Promise<PedidoDesdeFactura> {
  const res = await fetch(URL_PEDIDO_DESDE_FACTURA, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comprobanteId }),
  });
  const cuerpo = await res.json().catch(() => null);
  if (!res.ok) {
    const error = cuerpo && typeof cuerpo === "object" ? cuerpo.error : null;
    const mensaje =
      (typeof error?.details?.issues?.[0]?.message === "string" && error.details.issues[0].message) ||
      (typeof error?.message === "string" && error.message) ||
      "No se pudo enviar a entregas";
    throw Object.assign(new Error(mensaje), { status: res.status });
  }
  return cuerpo.pedido as PedidoDesdeFactura;
}

export function EnviarAEntregasBoton({ comprobanteId }: { comprobanteId: number }) {
  const queryClient = useQueryClient();
  const [pedido, setPedido] = useState<PedidoDesdeFactura | null>(null);

  const enviar = useMutation({
    mutationFn: () => enviarAEntregas(comprobanteId),
    onSuccess: (creado) => {
      setPedido(creado);
      void queryClient.invalidateQueries({ queryKey: [PEDIDOS_QUERY_KEY] });
      addToast({
        title: "Enviado a entregas",
        description: `${creado.numeroTexto} ya está en "Para entregar".`,
        color: "success",
      });
    },
    onError: (e: Error & { status?: number }) => {
      addToast({
        title: e.status === 409 ? "Ya está en entregas" : "No se pudo enviar a entregas",
        description: e.message,
        color: e.status === 409 ? "warning" : "danger",
      });
    },
  });

  if (pedido) {
    return (
      <Button
        as={Link}
        href={`/portal-proveedor/pedidos/${pedido.id}`}
        size="sm"
        variant="bordered"
        data-testid="ver-pedido-entregas"
        className="bg-white border-slate-300 text-slate-700 font-bold px-3 sm:px-5 h-9 sm:h-11 rounded-xl shadow-sm cursor-pointer"
        startContent={<Truck size={16} strokeWidth={2.5} />}
      >
        Ver {pedido.numeroTexto}
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="bordered"
      aria-label="Enviar a entregas"
      data-testid="enviar-a-entregas"
      isLoading={enviar.isPending}
      onPress={() => enviar.mutate()}
      className="bg-white border-slate-300 text-slate-700 font-bold px-3 sm:px-5 h-9 sm:h-11 rounded-xl shadow-sm cursor-pointer"
      startContent={!enviar.isPending && <Truck size={16} strokeWidth={2.5} />}
    >
      Enviar a entregas
    </Button>
  );
}
