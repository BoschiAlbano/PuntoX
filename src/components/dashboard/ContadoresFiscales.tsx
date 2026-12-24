"use client";

import Link from "next/link";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import type { SlugEstadoFiscal } from "@/lib/validations/listadoComprobantes.schema";

/**
 * Comprobantes de la sucursal por estado fiscal (SPEC-FISC-004 §8.2). Los tres que necesitan
 * que alguien actúe se destacan solo si hay alguno; `No` es neutral: no es un error.
 */
const CONTADORES: {
  estado: EstadoVisibleFiscal;
  slug: SlugEstadoFiscal;
  titulo: string;
  detalle: string;
  /** Clases cuando hay al menos uno; sin esto, siempre neutral. */
  alerta?: string;
}[] = [
  { estado: "No", slug: "no", titulo: "Sin solicitar", detalle: "No se pidió CAE" },
  { estado: "Pendiente", slug: "pendiente", titulo: "Pendientes", detalle: "Esperan su turno" },
  { estado: "Procesando", slug: "procesando", titulo: "Procesando", detalle: "En ARCA ahora" },
  {
    estado: "Rechazada",
    slug: "rechazada",
    titulo: "Rechazadas",
    detalle: "Con error de ARCA",
    alerta: "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
  },
  {
    estado: "Por verificar",
    slug: "por-verificar",
    titulo: "Por verificar",
    detalle: "Sin respuesta segura",
    alerta: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
  },
  {
    estado: "Inconsistente",
    slug: "inconsistente",
    titulo: "Inconsistentes",
    detalle: "No coinciden con ARCA",
    alerta: "border-[#FDBA74] bg-[#FFEDD5] text-[#9A3412]",
  },
];

export interface ContadoresFiscalesProps {
  porEstado: Record<EstadoVisibleFiscal, number>;
  sucursalId?: string | number | null;
  /** Si el usuario puede entrar al listado de comprobantes. */
  conEnlaces: boolean;
}

export default function ContadoresFiscales({
  porEstado,
  sucursalId,
  conEnlaces,
}: ContadoresFiscalesProps) {
  return (
    <ul
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
      aria-label="Comprobantes por estado fiscal"
    >
      {CONTADORES.map(({ estado, slug, titulo, detalle, alerta }) => {
        const cantidad = porEstado[estado] ?? 0;
        const clases = `flex h-full flex-col gap-0.5 rounded-xl border px-3 py-2.5 ${
          alerta && cantidad > 0 ? alerta : "border-slate-200 bg-slate-50 text-slate-700"
        }`;
        const contenido = (
          <>
            <span className="text-xs font-semibold">{titulo}</span>
            <span className="text-2xl font-bold tabular-nums">{cantidad}</span>
            <span className="text-xs">{detalle}</span>
          </>
        );
        const query = new URLSearchParams({ estado: slug });
        if (sucursalId) query.set("sucursalId", String(sucursalId));
        return (
          <li key={estado} data-testid={`contador-fiscal-${slug}`}>
            {conEnlaces ? (
              <Link
                href={`/comprobantes?${query}`}
                aria-label={`${titulo}: ${cantidad}. Ver en Comprobantes`}
                className={`${clases} transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF]`}
              >
                {contenido}
              </Link>
            ) : (
              <div className={clases}>{contenido}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
