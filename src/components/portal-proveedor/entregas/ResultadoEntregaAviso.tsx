"use client";

/**
 * Lo que pasó al marcar una parada o entregar en el local (SPEC-PROV-008, D6, D8, D15): el estado
 * del pedido, el cobro (y lo que quedó a cuenta), la NC con el resultado de ARCA, lo que quedó
 * pendiente para la caja y si la carga se cerró sola.
 */
import { CheckCircle2, Clock, FileText } from "lucide-react";
import EstadoFiscalChip from "@/components/comprobantes/EstadoFiscalChip";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import { formatearPesos } from "@/lib/pedidos/numero";
import { EstadoPedidoChip } from "@/components/portal-proveedor/pedidos/EstadoPedidoChip";
import type { EstadoPedido } from "@/components/portal-proveedor/pedidos/tipos";
import { plural, textoCobroRegistrado, textosPendientes, type ResultadoEntrega } from "./tipos";

const TONO = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-red-200 bg-red-50 text-red-900",
  default: "border-slate-200 bg-slate-50 text-slate-900",
} as const;

export function ResultadoEntregaAviso({ resultado }: { resultado: ResultadoEntrega }) {
  const nc = resultado.notaCredito;
  const aviso = nc ? avisoFiscalDe(nc.fiscal) : null;
  const pendientes = textosPendientes(resultado.pendientes);

  return (
    <div role="status" data-testid="resultado-entrega" className="flex flex-col gap-3 text-sm">
      <div className="flex items-center gap-2 text-slate-700">
        <CheckCircle2 size={18} className="text-emerald-600" aria-hidden />
        <span className="font-semibold">El pedido quedó</span>
        <EstadoPedidoChip estado={resultado.estadoPedido as EstadoPedido} />
      </div>

      {resultado.cobro && (
        <p data-testid="resultado-cobro" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
          {textoCobroRegistrado(resultado.cobro)}
        </p>
      )}

      {nc && (
        <div
          data-testid="resultado-nc"
          className={`flex flex-col gap-2 rounded-xl border p-3 ${TONO[aviso?.tono ?? "success"]}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <FileText size={16} aria-hidden />
            <span className="font-semibold">
              {nc.esDevolucion ? "Devolución" : "Nota de crédito"} N.º {nc.numero} por {formatearPesos(nc.total)}
            </span>
            {nc.fiscal?.estadoVisible && <EstadoFiscalChip estado={nc.fiscal.estadoVisible} />}
          </div>
          {aviso && <p data-testid="resultado-arca">{aviso.mensaje}</p>}
        </div>
      )}

      {pendientes.length > 0 && (
        <ul data-testid="resultado-pendientes" className="flex flex-col gap-1.5">
          {pendientes.map((texto) => (
            <li
              key={texto}
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900"
            >
              <Clock size={16} className="mt-0.5 shrink-0" aria-hidden />
              {texto}
            </li>
          ))}
        </ul>
      )}

      {resultado.bajas > 0 && (
        <p className="text-slate-600">
          Se registraron {plural(resultado.bajas, "baja", "bajas")} de stock por rotura o vencido.
        </p>
      )}
      {resultado.cargaCerrada && (
        <p className="font-semibold text-emerald-700">
          La carga se cerró: todas las paradas tienen resultado.
        </p>
      )}
    </div>
  );
}
