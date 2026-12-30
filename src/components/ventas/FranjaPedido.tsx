"use client";

import { Button } from "@heroui/react";
import { AlertTriangle, ClipboardList, Lock, LogOut } from "lucide-react";
import type { PedidoEnVenta } from "@/store/ventaStore";
import { TEXTO_CONDICION_PEDIDO } from "./modoPedido";

interface FranjaPedidoProps {
  pedido: PedidoEnVenta;
  /** `true` si la sucursal activa no es el depósito del pedido (D1). */
  sucursalDistinta: boolean;
  onSalir: () => void;
}

/**
 * Franja del POS en modo pedido (PD6): qué pedido se factura, de quién y con
 * qué condición, el aviso de sucursal y "Salir del pedido".
 */
export default function FranjaPedido({
  pedido,
  sucursalDistinta,
  onSalir,
}: FranjaPedidoProps) {
  return (
    <div className="shrink-0 flex flex-col gap-0" data-testid="franja-pedido">
      <div className="flex items-center gap-3 px-3 py-2 sm:px-4 bg-[#EFF6FF] border-b border-[#DBEAFE]">
        <div className="p-1.5 rounded-lg bg-white border border-[#DBEAFE] text-[#0050cb] shrink-0">
          <ClipboardList size={14} strokeWidth={2.5} />
        </div>
        <p className="flex-1 min-w-0 text-xs sm:text-sm font-semibold text-slate-700 leading-snug">
          Facturando el pedido <b>{pedido.numeroTexto}</b> de{" "}
          <b>{pedido.tiendaNombre}</b> ·{" "}
          {TEXTO_CONDICION_PEDIDO[pedido.condicionPago]}
        </p>
        <Button
          size="sm"
          variant="bordered"
          onPress={onSalir}
          startContent={<LogOut size={14} />}
          className="shrink-0 bg-white border-slate-300 text-slate-700 font-bold rounded-lg cursor-pointer"
        >
          Salir del pedido
        </Button>
      </div>
      {pedido.entregado && (
        <div
          role="note"
          className="flex items-start gap-2 px-3 py-2 sm:px-4 bg-white border-b border-[#DBEAFE] text-xs sm:text-sm text-slate-600"
        >
          <Lock size={14} className="mt-0.5 shrink-0 text-slate-400" />
          <span>
            <b>Ya está entregado:</b> el cliente tiene el remito, así que se factura lo que recibió, sin cambiar
            artículos, cantidades ni precios. Si algo está mal, facturalo y corregilo con una nota de crédito.
          </span>
        </div>
      )}
      {sucursalDistinta && (
        <div
          role="alert"
          className="flex items-center gap-2 px-3 py-2 sm:px-4 bg-amber-50 border-b border-amber-200 text-xs sm:text-sm font-semibold text-amber-800"
        >
          <AlertTriangle size={15} className="shrink-0" />
          <span>
            Este pedido se factura desde {pedido.depositoNombre}. Cambiá de
            sucursal
          </span>
        </div>
      )}
    </div>
  );
}
