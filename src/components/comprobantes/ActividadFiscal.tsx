"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Pagination, Skeleton } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, RefreshCw } from "lucide-react";
import LoteFiscalProgreso from "@/components/caja/LoteFiscalProgreso";
import { COMPROBANTES_QUERY_KEY, pedirJson, useParametrosUrl } from "@/hooks/useComprobantes";
import { TIPO_COMPROBANTE_VENTA_LABELS } from "@/lib/constants/comprobantes";
import { permisosFiscalesDe } from "@/lib/facturacion/accionesFiscales";
import type { LoteDeLista } from "@/lib/facturacion/lotes";
import { useUserStore } from "@/store/useUserStore";

const TIPO_LOTE: Record<string, string> = {
  SOLICITUD_MASIVA: "Autorización en lote",
  REPROCESO_MASIVO: "Reproceso en lote",
  VERIFICACION_MASIVA: "Verificación en lote",
};
const ESTADO_LOTE: Record<string, string> = {
  PENDIENTE: "En cola",
  PROCESANDO: "En curso",
  FINALIZADO: "Terminado",
  CANCELADO: "Cancelado",
};
const ACCION: Record<string, string> = {
  SOLICITUD_INICIAL: "Autorización",
  REPROCESO: "Reproceso",
  RECUPERACION: "Recuperación",
  RESOLUCION_SUPERVISADA: "Resolución supervisada",
  VERIFICACION: "Consulta en ARCA",
};
const RESULTADO: Record<string, string> = {
  AUTORIZADO: "Autorizado",
  RECHAZO_ARCA_CONFIRMADO: "Rechazado por ARCA",
  RESULTADO_INCIERTO: "Por verificar",
  INCONSISTENTE: "Inconsistente",
  SOLICITANDO: "En curso",
  ERROR_PREVALIDACION: "No se envió",
  COINCIDE: "Figura autorizado",
  DISTINTO: "Figura con otros datos",
  NO_FIGURA: "No figura en ARCA",
  ERROR_CONSULTA: "No se pudo consultar",
  NO_CONCLUYENTE: "No concluyente",
};

interface AccionReciente {
  id: string;
  accion: string;
  esConsulta: boolean;
  resultado: string | null;
  mensaje: string | null;
  usuario: string | null;
  fecha: string;
  comprobante: { id: number; numero: number | null; tipoComprobante: number; sucursal: string | null };
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires",
  });

/** "100 comprobantes: 72 autorizados, 5 rechazados…". Nunca resume un resultado mixto como éxito. */
export function desgloseLote(p: LoteDeLista["progreso"]): string {
  const partes = [
    [p.autorizados, "autorizados"],
    [p.verificados, "verificados"],
    [p.rechazados, "rechazados"],
    [p.porVerificar, "por verificar"],
    [p.omitidos, "omitidos"],
    [p.cancelados, "cancelados"],
    [p.pendientes, "pendientes"],
  ].filter(([n]) => Number(n) > 0);
  return `${p.total} comprobantes: ${partes.map(([n, t]) => `${n} ${t}`).join(", ")}`;
}

function Fallo({ texto, reintentar }: { texto: string; reintentar: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 p-4 text-sm text-red-700">
      {texto}
      <Button size="sm" variant="flat" startContent={<RefreshCw size={14} aria-hidden />} onPress={reintentar}>
        Reintentar
      </Button>
    </div>
  );
}

const TARJETA = "rounded-xl border border-slate-200 bg-white";

/** Lotes y acciones fiscales individuales recientes (SPEC-FISC-004, §6.2). */
export default function ActividadFiscal() {
  const queryClient = useQueryClient();
  const { params, cambiar } = useParametrosUrl();
  const abierto = Number(params.get("lote")) || null;
  const [pagina, setPagina] = useState(1);
  const { isAdministrador, isSuperAdmin, permissions } = useUserStore();
  const permisos = permisosFiscalesDe({ isAdministrador, isSuperAdmin, permissions });

  const lotes = useQuery({
    queryKey: ["lotes-fiscales", pagina],
    queryFn: () =>
      pedirJson<{ data: LoteDeLista[]; pagination: { totalPages: number } }>(
        `/api/facturacion/lotes?page=${pagina}`,
        "No se pudieron cargar los lotes",
      ),
    staleTime: 0,
  });
  const actividad = useQuery({
    queryKey: ["actividad-fiscal"],
    queryFn: () =>
      pedirJson<{ data: AccionReciente[] }>("/api/facturacion/actividad", "No se pudo cargar la actividad"),
    staleTime: 0,
  });

  const progreso = (id: number, tipoAccion?: string) => (
    <LoteFiscalProgreso
      key={id}
      loteId={id}
      detalleCompleto
      puedeCancelar={tipoAccion === "VERIFICACION_MASIVA" ? permisos.puedeLeer : permisos.puedeEscribir}
      onCerrado={() => {
        void queryClient.invalidateQueries({ queryKey: ["lotes-fiscales"] });
        void queryClient.invalidateQueries({ queryKey: [COMPROBANTES_QUERY_KEY] });
      }}
    />
  );
  const enPagina = lotes.data?.data.some((l) => l.id === abierto);

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="titulo-lotes" className="flex flex-col gap-2">
        <h2 id="titulo-lotes" className="text-lg font-bold text-slate-900">Lotes</h2>
        {/* Un lote que llegó por la dirección y no está en esta página */}
        {abierto && lotes.data && !enPagina && <div className={`${TARJETA} p-4`}>{progreso(abierto)}</div>}
        <div className={TARJETA}>
          {lotes.isLoading ? (
            <Skeleton className="m-4 h-16 rounded-lg" />
          ) : lotes.isError ? (
            <Fallo texto="No se pudieron cargar los lotes." reintentar={() => lotes.refetch()} />
          ) : lotes.data?.data.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Todavía no hay lotes.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {lotes.data?.data.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    aria-expanded={abierto === l.id}
                    onClick={() => cambiar({ lote: abierto === l.id ? null : l.id })}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-semibold text-slate-800">
                        {TIPO_LOTE[l.tipoAccion] ?? "Lote"} #{l.id}
                        <span className="ml-2 font-normal text-slate-500">
                          {ESTADO_LOTE[l.estadoGeneral] ?? l.estadoGeneral}
                        </span>
                      </span>
                      <span className="text-sm text-slate-700">{desgloseLote(l.progreso)}</span>
                      <span className="text-xs text-slate-500">
                        {fechaHora(l.fechaCreacion)}
                        {l.fechaFinalizacion && ` a ${fechaHora(l.fechaFinalizacion)}`} · {l.usuario ?? "Usuario eliminado"}
                      </span>
                    </span>
                    <ChevronDown size={18} aria-hidden
                      className={`shrink-0 text-slate-400 transition-transform ${abierto === l.id ? "rotate-180" : ""}`} />
                  </button>
                  {abierto === l.id && <div className="border-t border-slate-100 p-4">{progreso(l.id, l.tipoAccion)}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {(lotes.data?.pagination.totalPages ?? 0) > 1 && (
          <Pagination showControls size="sm" className="self-center" page={pagina}
            total={lotes.data!.pagination.totalPages} onChange={setPagina} />
        )}
      </section>

      <section aria-labelledby="titulo-individual" className="flex flex-col gap-2">
        <h2 id="titulo-individual" className="text-lg font-bold text-slate-900">Acciones individuales recientes</h2>
        <div className={TARJETA}>
          {actividad.isLoading ? (
            <Skeleton className="m-4 h-16 rounded-lg" />
          ) : actividad.isError ? (
            <Fallo texto="No se pudo cargar la actividad." reintentar={() => actividad.refetch()} />
          ) : actividad.data?.data.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Todavía no hay acciones fiscales.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {actividad.data?.data.map((a) => (
                <li key={a.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm">
                  <span className="text-slate-800">
                    <strong>{ACCION[a.accion] ?? a.accion}</strong>
                    {a.resultado && ` · ${RESULTADO[a.resultado] ?? a.resultado}`}
                    {" · "}
                    <Link href={`/comprobantes/${a.comprobante.id}`} className="font-semibold text-[#0066FF] hover:underline">
                      {TIPO_COMPROBANTE_VENTA_LABELS[a.comprobante.tipoComprobante] ?? "Comprobante"} #
                      {String(a.comprobante.numero ?? 0).padStart(8, "0")}
                    </Link>
                  </span>
                  {a.mensaje && <span className="text-slate-600">{a.mensaje}</span>}
                  <span className="text-xs text-slate-500">
                    {fechaHora(a.fecha)} · {a.usuario ?? "Proceso automático"}
                    {a.comprobante.sucursal && ` · ${a.comprobante.sucursal}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
