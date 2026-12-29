"use client";

/**
 * Tarjeta "Entrega" del detalle del pedido del proveedor (SPEC-PROV-008, D5 a D8, D15, D18): la
 * carga en la que salió, cómo terminó la entrega, la nota de crédito, el cobro y lo que quedó
 * pendiente para la caja ("NC por emitir", "Cobro por registrar"). Los hechos salen de la línea de
 * tiempo del pedido; los pendientes, de la caja de la sucursal activa.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { Chip } from "@heroui/react";
import { Clock, ExternalLink } from "lucide-react";
import {
  TITULO_PENDIENTE,
  resumenEntregaDePedido,
  textoDePendiente,
  type HechoEntrega,
  type PendienteCajaDto,
} from "./entrega";
import { formatearFechaHora, type EventoPedido, type PedidoDetalle } from "./tipos";

function Fila({ etiqueta, children, testId }: { etiqueta: string; children: ReactNode; testId?: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{etiqueta}</p>
      <div className="mt-0.5 break-words text-sm font-medium text-slate-700">{children}</div>
    </div>
  );
}

const cuando = (h: HechoEntrega) => `${formatearFechaHora(h.fecha)}${h.usuario ? ` · ${h.usuario}` : ""}`;

interface Props {
  eventos: EventoPedido[];
  /** Pendientes para la caja de este pedido (los de la sucursal activa). */
  pendientes: PendienteCajaDto[];
  /** La marcó el repartidor con el teléfono (SPEC-CALLE-003 D6). */
  enLaCalle?: PedidoDetalle["entregaEnLaCalle"];
}

/** Devuelve `null` si el pedido todavía no tiene nada de entrega que mostrar. */
export function EntregaDelPedido({ eventos, pendientes, enLaCalle }: Props) {
  const resumen = resumenEntregaDePedido(eventos);
  if (!resumen.hayDatos && pendientes.length === 0) return null;

  return (
    <section data-testid="entrega-del-pedido" className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">Entrega y cobro</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {resumen.repartoId !== null && (
          <Fila etiqueta="Carga" testId="entrega-carga">
            <Link
              href={`/portal-proveedor/entregas/cargas/${resumen.repartoId}`}
              className="inline-flex items-center gap-1 font-bold text-[#0066FF] hover:underline"
            >
              Ver la carga <ExternalLink size={13} aria-hidden />
            </Link>
            {resumen.salio && <span className="block text-xs text-slate-400">Salió el {cuando(resumen.salio)}</span>}
          </Fila>
        )}
        {resumen.resultado && (
          <Fila etiqueta="Resultado" testId="entrega-resultado">
            <span className="font-bold text-slate-800">{resumen.resultado.texto}</span>
            <span className="block text-xs text-slate-400">{cuando(resumen.resultado)}</span>
            {resumen.resultado.detalle && (
              <span className="block text-sm font-normal text-slate-600">{resumen.resultado.detalle}</span>
            )}
            {enLaCalle && (
              <span className="block text-sm font-normal text-slate-600">
                Marcada {enLaCalle.por ? `por ${enLaCalle.por} ` : ""}desde la calle
                {enLaCalle.foto && (
                  <>
                    {" · "}
                    <a
                      href={enLaCalle.foto}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#0066FF] hover:underline"
                    >
                      Ver foto o firma
                    </a>
                  </>
                )}
              </span>
            )}
          </Fila>
        )}
        {resumen.ncEmitidas.length > 0 && (
          <Fila etiqueta="Nota de crédito" testId="entrega-nc">
            {resumen.ncEmitidas.map((nc) => (
              <span key={nc.id} className="block">
                {nc.detalle ?? "Nota de crédito emitida"}
                <span className="block text-xs text-slate-400">{cuando(nc)}</span>
              </span>
            ))}
          </Fila>
        )}
        {resumen.cobros.length > 0 && (
          <Fila etiqueta="Cobro" testId="entrega-cobro">
            {resumen.cobros.map((c) => (
              <span key={c.id} className="block">
                {c.detalle ?? "Cobro registrado"}
                <span className="block text-xs text-slate-400">{cuando(c)}</span>
              </span>
            ))}
          </Fila>
        )}
      </div>

      {pendientes.length > 0 && (
        <ul data-testid="pendientes-del-pedido" className="mt-4 flex flex-col gap-2">
          {pendientes.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            >
              <Clock size={16} className="mt-0.5 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {TITULO_PENDIENTE[p.tipo]} · para la caja
                  {p.esperaArca && (
                    <Chip size="sm" variant="flat" color="warning" className="ml-2 align-middle">
                      Esperando ARCA
                    </Chip>
                  )}
                </p>
                <p>{textoDePendiente(p)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {pendientes.length > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Lo resuelve quien tenga la caja del depósito abierta, en Caja › Cobros › Pendientes de entregas.
        </p>
      )}
    </section>
  );
}
