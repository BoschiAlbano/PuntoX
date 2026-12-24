"use client";

/**
 * La NC (o la devolución) que emitió una anulación o un pendiente para la caja, con lo que dijo
 * ARCA (SPEC-PROV-008, D7, D15; SPEC-FISC-003): el número, el total, el estado fiscal y su aviso.
 * La operación comercial ya está confirmada: ARCA es un aviso, nunca una falla.
 */
import { FileText } from "lucide-react";
import EstadoFiscalChip from "@/components/comprobantes/EstadoFiscalChip";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import { formatearPesos } from "@/lib/pedidos/numero";
import type { FiscalNotaCreditoPedido } from "./tipos";

const TONO = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-red-200 bg-red-50 text-red-900",
  default: "border-slate-200 bg-slate-50 text-slate-900",
} as const;

export interface NotaCreditoEmitida {
  id: number;
  numero: number;
  total: number;
  esDevolucion: boolean;
  fiscal?: FiscalNotaCreditoPedido;
}

export function ResultadoNotaCredito({ nc, testId = "resultado-nc" }: { nc: NotaCreditoEmitida; testId?: string }) {
  const aviso = avisoFiscalDe(nc.fiscal);
  return (
    <div
      data-testid={testId}
      className={`flex flex-col gap-2 rounded-xl border p-3 text-sm ${TONO[aviso?.tono ?? "success"]}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <FileText size={16} aria-hidden />
        <span className="font-semibold">
          {nc.esDevolucion ? "Devolución" : "Nota de crédito"} N.º {nc.numero} por {formatearPesos(nc.total)}
        </span>
        {nc.fiscal?.estadoVisible && <EstadoFiscalChip estado={nc.fiscal.estadoVisible} />}
      </div>
      {aviso && <p data-testid={`${testId}-arca`}>{aviso.mensaje}</p>}
    </div>
  );
}
