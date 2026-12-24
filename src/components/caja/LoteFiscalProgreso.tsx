"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Progress, Skeleton, addToast } from "@heroui/react";
import { AlertTriangle, Ban, RefreshCw } from "lucide-react";
import { esSerieAguardandoVerificacion } from "@/lib/facturacion/accionesFiscales";

/** Estados de un lote que todavía se está procesando (hay que seguir consultando). */
const ESTADOS_ABIERTOS = ["PENDIENTE", "PROCESANDO"];

/** Cada cuánto se consulta el progreso mientras el lote está abierto. */
export const INTERVALO_SONDEO_LOTE_MS = 2000;

/** Forma de `GET/PATCH /api/facturacion/lotes/[id]` (lo que usa la pantalla). */
export interface LoteFiscalRespuesta {
  lote: {
    id: number;
    tipoAccion: string;
    estadoGeneral: string;
    fechaCreacion: string;
    fechaFinalizacion: string | null;
  };
  progreso: {
    total: number;
    elegibles: number;
    excluidos: number;
    procesados: number;
    autorizados: number;
    rechazados: number;
    porVerificar: number;
    /** Consultados por una verificación masiva. */
    verificados?: number;
    omitidos: number;
    cancelados: number;
    pendientes: number;
    porcentaje: number;
  };
  items: {
    comprobanteId: number;
    numero: number | null;
    tipoComprobante: number | null;
    orden: number;
    estado: string;
    motivo: string | null;
    resultadoVerificacion?: string | null;
  }[];
  retomado?: boolean;
  canceladas?: number;
}

/** Lo que devuelve `POST .../bulk-reprocesar` al crear el lote (202). */
export interface LoteFiscalCreado {
  loteId: number;
  estadoGeneral: string;
  resumen: { total: number; elegibles: number; excluidos: number; noEncontrados: number };
  excluidos: { comprobanteId: number; motivo: string }[];
  noEncontrados: number[];
}

/** Clave de TanStack Query del progreso de un lote. */
export const loteFiscalKey = (loteId: number) => ["lote-fiscal", loteId] as const;

/** ¿El lote sigue abierto? (sin dato todavía se asume que sí). */
export const loteAbierto = (data: LoteFiscalRespuesta | undefined) =>
  !data || ESTADOS_ABIERTOS.includes(data.lote.estadoGeneral);

const ESTADO_LOTE: Record<string, string> = {
  PENDIENTE: "En cola",
  PROCESANDO: "Procesando",
  FINALIZADO: "Finalizado",
  CANCELADO: "Cancelado",
};

const ESTADO_ITEM: Record<string, { label: string; clases: string }> = {
  AUTORIZADO: { label: "Autorizado", clases: "bg-[#ECFDF5] text-[#047857]" },
  RECHAZADO: { label: "Rechazado", clases: "bg-[#FEF2F2] text-[#B91C1C]" },
  POR_VERIFICAR: { label: "Por verificar", clases: "bg-[#FFFBEB] text-[#B45309]" },
  OMITIDO: { label: "Omitido", clases: "bg-[#F1F5F9] text-[#475569]" },
  VERIFICADO: { label: "Verificado", clases: "bg-[#ECFDF5] text-[#047857]" },
  CANCELADO: { label: "Cancelado", clases: "bg-[#F8FAFC] text-[#64748B]" },
  PENDIENTE: { label: "Pendiente", clases: "bg-[#F0F9FF] text-[#0369A1]" },
  PROCESANDO: { label: "Procesando", clases: "bg-[#EFF6FF] text-[#1D4ED8]" },
};

/** Qué respondió ARCA en una verificación masiva: no es un cambio de estado de la factura. */
const RESULTADO_VERIFICACION: Record<string, { label: string; clases: string }> = {
  VIGENTE: { label: "Vigente en ARCA", clases: "bg-[#ECFDF5] text-[#047857]" },
  NO_FIGURA: { label: "No consta en ARCA", clases: "bg-[#FFFBEB] text-[#B45309]" },
  DISTINTO_EN_ARCA: { label: "Figura con otros datos", clases: "bg-[#FFEDD5] text-[#9A3412]" },
  NO_CONCLUYENTE: { label: "No concluyente", clases: "bg-[#FFFBEB] text-[#B45309]" },
  ERROR_CONSULTA: { label: "Error temporal de consulta", clases: "bg-[#F1F5F9] text-[#475569]" },
  // Coincide, pero acá todavía no está consolidado: hace falta Recuperar
  AUTORIZADO_EN_ARCA_COINCIDE: { label: "Autorizado en ARCA, sin consolidar", clases: "bg-[#FFFBEB] text-[#B45309]" },
};

const etiquetaDeItem = (item: LoteFiscalRespuesta["items"][number]) =>
  (item.resultadoVerificacion && RESULTADO_VERIFICACION[item.resultadoVerificacion]) ||
  ESTADO_ITEM[item.estado];

async function mensajeDeError(res: Response, porDefecto: string) {
  try {
    const body = await res.json();
    const e = body?.error;
    return (typeof e === "string" ? e : e?.message) || porDefecto;
  } catch {
    return porDefecto;
  }
}

function Contador({ valor, label, clases }: { valor: number; label: string; clases: string }) {
  return (
    <div
      data-testid={`lote-contador-${label}`}
      className={`flex flex-col items-center rounded-xl px-2 py-2 ${clases}`}
    >
      <span className="text-lg font-black leading-none">{valor}</span>
      <span className="mt-1 text-[11px] font-semibold">{label}</span>
    </div>
  );
}

export interface LoteFiscalProgresoProps {
  loteId: number;
  /** Lo que respondió el alta del lote (de ahí salen los comprobantes que no se encontraron). */
  creado?: LoteFiscalCreado | null;
  /** `comprobantes:set`: habilita "Cancelar lote". */
  puedeCancelar: boolean;
  /** Se llama una sola vez cuando el lote cierra (finalizado o cancelado). */
  onCerrado?: (lote: LoteFiscalRespuesta) => void;
  /** Muestra todos los comprobantes, no solo los que tienen una observación. */
  detalleCompleto?: boolean;
  /** Intervalo del sondeo (para tests). */
  intervaloMs?: number;
}

/**
 * Progreso de un lote de autorización fiscal (SPEC-FISC-003 T12): barra, contadores por
 * estado, ítems excluidos u omitidos con su motivo y botón para cancelar lo que todavía no
 * se procesó. Sondea `GET /api/facturacion/lotes/[id]` mientras el lote esté abierto.
 */
export default function LoteFiscalProgreso({
  loteId,
  creado,
  puedeCancelar,
  onCerrado,
  detalleCompleto = false,
  intervaloMs = INTERVALO_SONDEO_LOTE_MS,
}: LoteFiscalProgresoProps) {
  const queryClient = useQueryClient();
  const avisado = useRef(false);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: loteFiscalKey(loteId),
    queryFn: async (): Promise<LoteFiscalRespuesta> => {
      const res = await fetch(`/api/facturacion/lotes/${loteId}`);
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo consultar el lote"));
      return res.json();
    },
    staleTime: 0,
    refetchInterval: (query) => (loteAbierto(query.state.data) ? intervaloMs : false),
  });

  const cancelar = useMutation({
    mutationFn: async (): Promise<LoteFiscalRespuesta> => {
      const res = await fetch(`/api/facturacion/lotes/${loteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "cancelar" }),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo cancelar el lote"));
      return res.json();
    },
    onSuccess: (r) => {
      queryClient.setQueryData(loteFiscalKey(loteId), r);
      const n = r.canceladas ?? 0;
      addToast({
        title: "Lote cancelado",
        description:
          n > 0
            ? `Se cancelaron ${n} comprobante(s) que todavía no se habían enviado. Lo que ya se estaba procesando sigue su curso.`
            : "No quedaban comprobantes pendientes para cancelar.",
        color: "primary",
      });
    },
    onError: (error: Error) => {
      addToast({ title: "No se pudo cancelar", description: error.message, color: "danger" });
    },
  });

  // Aviso único de cierre: lo usa la pantalla para refrescar la caja
  useEffect(() => {
    if (data && !loteAbierto(data) && !avisado.current) {
      avisado.current = true;
      onCerrado?.(data);
    }
  }, [data, onCerrado]);

  if (isLoading && !data) {
    return (
      <div className="flex flex-col gap-3" data-testid="lote-cargando">
        <Skeleton className="h-4 w-1/2 rounded-lg" />
        <Skeleton className="h-3 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (isError && !data) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/60 px-4 py-3"
      >
        <p className="text-sm text-red-700">No se pudo consultar el progreso del lote.</p>
        <Button
          size="sm"
          variant="flat"
          startContent={<RefreshCw size={14} />}
          isLoading={isFetching}
          onPress={() => refetch()}
        >
          Reintentar
        </Button>
      </div>
    );
  }

  const progreso = data?.progreso;
  const abierto = loteAbierto(data);
  const itemsConMotivo = (data?.items ?? []).filter(
    (i) => i.motivo && i.estado !== "AUTORIZADO",
  );
  const itemsVisibles = detalleCompleto ? (data?.items ?? []) : itemsConMotivo;
  const esVerificacion = data?.lote.tipoAccion === "VERIFICACION_MASIVA";
  const serieBloqueada = itemsConMotivo.some((i) => esSerieAguardandoVerificacion(i.motivo));
  const hayPendientes = (progreso?.pendientes ?? 0) > 0;

  return (
    <div className="flex flex-col gap-4" data-testid="lote-progreso">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-700">
          Lote #{loteId}
          {data && (
            <span
              data-testid="lote-estado"
              className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                abierto ? "bg-[#EFF6FF] text-[#1D4ED8]" : "bg-[#F1F5F9] text-[#475569]"
              }`}
            >
              {ESTADO_LOTE[data.lote.estadoGeneral] ?? data.lote.estadoGeneral}
            </span>
          )}
        </p>
        {progreso && (
          <span className="text-xs font-medium text-slate-500">
            {progreso.procesados + progreso.cancelados} de {progreso.elegibles} resueltos
          </span>
        )}
      </div>

      <Progress
        aria-label="Progreso del lote"
        value={progreso?.porcentaje ?? 0}
        size="sm"
        color="primary"
        classNames={{ indicator: "bg-[#0066FF]" }}
        isIndeterminate={!progreso && isLoading}
      />

      {progreso && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {esVerificacion ? (
            <Contador valor={progreso.verificados ?? 0} label="Verificados" clases="bg-[#ECFDF5] text-[#047857]" />
          ) : (
            <>
              <Contador valor={progreso.autorizados} label="Autorizados" clases="bg-[#ECFDF5] text-[#047857]" />
              <Contador valor={progreso.rechazados} label="Rechazados" clases="bg-[#FEF2F2] text-[#B91C1C]" />
              <Contador valor={progreso.porVerificar} label="Por verificar" clases="bg-[#FFFBEB] text-[#B45309]" />
            </>
          )}
          <Contador valor={progreso.pendientes} label="Pendientes" clases="bg-[#F0F9FF] text-[#0369A1]" />
          <Contador valor={progreso.omitidos} label="Omitidos" clases="bg-[#F1F5F9] text-[#475569]" />
          <Contador valor={progreso.cancelados} label="Cancelados" clases="bg-[#F8FAFC] text-[#64748B]" />
        </div>
      )}

      {serieBloqueada && (
        <div
          role="alert"
          className="flex gap-2 rounded-xl border border-[#FF6100]/30 bg-[#FFEDD5] p-3"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#9A3412]" aria-hidden />
          <div>
            <p className="text-xs font-bold text-[#9A3412]">Serie aguardando verificación</p>
            <p className="mt-0.5 text-xs text-[#9A3412]">
              Hay un comprobante de esta serie que quedó por verificar en ARCA. Verificalo o
              recuperalo desde Caja y después volvé a autorizar los omitidos.
            </p>
          </div>
        </div>
      )}

      {itemsVisibles.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {detalleCompleto ? "Comprobantes del lote" : "Excluidos y observaciones"}
          </p>
          <ul className="flex max-h-48 flex-col gap-1.5 overflow-auto">
            {itemsVisibles.map((item) => {
              const estado = etiquetaDeItem(item);
              return (
                <li
                  key={item.comprobanteId}
                  data-testid="lote-item-motivo"
                  className="flex flex-col gap-0.5 rounded-lg border border-slate-200 bg-white px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/comprobantes/${item.comprobanteId}`}
                      className="text-xs font-bold text-slate-700 hover:underline"
                    >
                      Comprobante{" "}
                      {item.numero != null
                        ? `#${String(item.numero).padStart(8, "0")}`
                        : `(id ${item.comprobanteId})`}
                    </Link>
                    {estado && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${estado.clases}`}>
                        {estado.label}
                      </span>
                    )}
                  </div>
                  {item.motivo && <span className="text-xs text-slate-600">{item.motivo}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {creado && creado.noEncontrados.length > 0 && (
        <p className="text-xs text-slate-500">
          {creado.noEncontrados.length} comprobante(s) seleccionado(s) no se encontraron y no
          entraron al lote.
        </p>
      )}

      {abierto && puedeCancelar && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Podés cerrar esta ventana: el lote sigue procesándose.
          </p>
          <Button
            size="sm"
            variant="bordered"
            className="border-slate-300 bg-white font-semibold text-slate-700"
            startContent={<Ban size={14} />}
            isLoading={cancelar.isPending}
            isDisabled={!hayPendientes}
            onPress={() => cancelar.mutate()}
          >
            Cancelar lote
          </Button>
        </div>
      )}
    </div>
  );
}
