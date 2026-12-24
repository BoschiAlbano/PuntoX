"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Skeleton, addToast } from "@heroui/react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  RefreshCw,
  SearchCheck,
} from "lucide-react";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

/** Evento de un intento (verificación, respuesta tardía, etc.). */
export interface EventoFiscal {
  id: number;
  tipo: string;
  resultado: string | null;
  mensaje: string | null;
  evidencia: unknown;
  usuarioId: number | null;
  /** Nombre de quien actuó; `null` si fue un proceso automático. */
  usuario?: string | null;
  creadoEn: string;
}

/** Intento fiscal tal como lo devuelve `GET /api/facturacion/electronica/[id]/intentos`. */
export interface IntentoFiscal {
  id: number;
  intentoNumero: number;
  tipoAccion: string;
  /** `true` en recuperaciones y resoluciones: son una acción realizada, no una solicitud a ARCA. */
  esRegistroAccion: boolean;
  /** `null` en los registros de acción. */
  estadoIntento: string | null;
  puntoVenta: number | null;
  cbteTipo: number | null;
  cbteNumero: number | null;
  cbteFch: string | null;
  resultado: string | null;
  codigosError: string | null;
  mensaje: string | null;
  evidencia: unknown;
  motivo: string | null;
  usuarioId: number | null;
  /** Nombre de quien actuó; `null` si fue un proceso automático. */
  usuario?: string | null;
  procesoOrigen: string;
  loteId: number | null;
  creadoEn: string;
  eventos: EventoFiscal[];
}

export interface HistorialFiscalRespuesta {
  comprobanteId: number;
  estadoVisible: EstadoVisibleFiscal;
  intentos: IntentoFiscal[];
  /** Fecha y hora que informó ARCA; `null` si no consta (nunca se inventa). */
  fechaAutorizacionArca?: string | null;
  /** Cuándo PuntoX recuperó la autorización, si no la recibió en el momento. */
  fechaRegistroRecuperacionArca?: string | null;
  /** En `No`: la fecha está por vencer o ARCA ya no la acepta (SPEC-FISC-005). */
  avisoFecha?: string | null;
  /** Lo que eligió el operador al emitir la nota, si pudo elegir (SPEC-FISC-005). */
  decision?: {
    decision: "SOLICITAR" | "DELEGAR";
    usuarioId: number | null;
    usuario: string | null;
    /** `AAAA-MM-DD`: la original, aunque después se haya corregido. */
    fechaComprobante: string;
    creadoEn: string;
  } | null;
}

const TIPO_ACCION: Record<string, string> = {
  SOLICITUD_INICIAL: "Solicitud inicial",
  NUEVO_INTENTO: "Nuevo intento",
  VERIFICACION: "Verificación",
  RECUPERACION: "Recuperación de autorización",
  REPROCESO: "Reproceso",
  RESOLUCION_SUPERVISADA: "Resolución supervisada",
};

const ESTADO_INTENTO: Record<string, { label: string; clases: string }> = {
  SOLICITANDO: { label: "Solicitando", clases: "bg-[#EFF6FF] text-[#1D4ED8]" },
  RESULTADO_INCIERTO: { label: "Por verificar", clases: "bg-[#F5F3FF] text-[#6D28D9]" },
  AUTORIZADO: { label: "Autorizado", clases: "bg-[#ECFDF5] text-[#047857]" },
  RECHAZO_ARCA_CONFIRMADO: { label: "Rechazado por ARCA", clases: "bg-[#FEF2F2] text-[#B91C1C]" },
  INCONSISTENTE: { label: "Inconsistente", clases: "bg-[#FFEDD5] text-[#9A3412]" },
  ERROR_PREVALIDACION: { label: "Error de validación previa", clases: "bg-[#F1F5F9] text-[#475569]" },
};

const TIPO_EVENTO: Record<string, string> = {
  RESPUESTA_TARDIA: "Respuesta tardía",
  VERIFICACION: "Verificación en ARCA",
  RECUPERACION: "Recuperación",
  OBSERVACION: "Observación",
};

/** Estados en los que tiene sentido consultar a ARCA desde acá. */
const ESTADOS_VERIFICABLES: EstadoVisibleFiscal[] = ["Por verificar", "Inconsistente"];

/** Quién hizo la acción. Si el usuario se borró no queda su id: se ve como automático. */
const quienActuo = (r: { usuarioId: number | null; usuario?: string | null }) =>
  r.usuario ?? (r.usuarioId != null ? `Usuario #${r.usuarioId}` : "Proceso automático");

const formatFecha = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Saca el mensaje de un error de la API (`{ error: { message } }` o texto). */
async function mensajeDeError(res: Response, porDefecto: string) {
  try {
    const body = await res.json();
    const e = body?.error;
    return (typeof e === "string" ? e : e?.message) || porDefecto;
  } catch {
    return porDefecto;
  }
}

/** Clave de TanStack Query del historial de un comprobante. */
export const historialFiscalKey = (comprobanteId: number) =>
  ["historial-fiscal", comprobanteId] as const;

function Evidencia({ valor }: { valor: unknown }) {
  if (valor == null) return null;
  return (
    <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px] leading-snug text-slate-600">
      {JSON.stringify(valor, null, 2)}
    </pre>
  );
}

function FilaIntento({ intento }: { intento: IntentoFiscal }) {
  const [abierto, setAbierto] = useState(false);
  const estado = intento.estadoIntento ? ESTADO_INTENTO[intento.estadoIntento] : null;
  const tieneDetalle = intento.eventos.length > 0 || intento.evidencia != null;
  const numero = intento.cbteNumero != null ? String(intento.cbteNumero).padStart(8, "0") : null;

  return (
    <li
      data-testid="intento-fiscal"
      className="rounded-xl border border-slate-200 bg-white px-3 sm:px-4 py-3 flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="text-xs font-black text-slate-400">#{intento.intentoNumero}</span>
          <span className="text-sm font-bold text-slate-800">
            {TIPO_ACCION[intento.tipoAccion] ?? intento.tipoAccion}
          </span>
          {intento.esRegistroAccion ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
              <CheckCircle2 size={11} aria-hidden />
              Acción realizada
            </span>
          ) : (
            estado && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${estado.clases}`}
              >
                {estado.label}
              </span>
            )
          )}
        </div>
        <span className="text-xs font-medium text-slate-500">{formatFecha(intento.creadoEn)}</span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>{quienActuo(intento)}</span>
        {intento.puntoVenta != null && numero && (
          <span>
            Comprobante {String(intento.puntoVenta).padStart(4, "0")}-{numero}
          </span>
        )}
        {intento.loteId != null && <span>Lote #{intento.loteId}</span>}
        {intento.codigosError && <span>Códigos: {intento.codigosError}</span>}
      </div>

      {intento.motivo && (
        <p className="text-sm text-slate-700">
          <span className="font-semibold">Motivo:</span> {intento.motivo}
        </p>
      )}
      {intento.mensaje && <p className="text-sm text-slate-600 leading-relaxed">{intento.mensaje}</p>}

      {tieneDetalle && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            aria-expanded={abierto}
            className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-[#0066FF] hover:underline cursor-pointer"
          >
            {abierto ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {abierto ? "Ocultar detalle" : `Ver detalle (${intento.eventos.length} eventos)`}
          </button>
          {abierto && (
            <div className="flex flex-col gap-2 border-l-2 border-slate-100 pl-3">
              <Evidencia valor={intento.evidencia} />
              {intento.eventos.map((e) => (
                <div key={e.id} data-testid="evento-fiscal" className="text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-bold text-slate-700">
                      {TIPO_EVENTO[e.tipo] ?? e.tipo}
                    </span>
                    {e.resultado && <span>({e.resultado})</span>}
                    <span className="text-slate-400">{formatFecha(e.creadoEn)}</span>
                    <span>{quienActuo(e)}</span>
                  </div>
                  {e.mensaje && <p className="leading-relaxed">{e.mensaje}</p>}
                  <Evidencia valor={e.evidencia} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Decisión del operador, aviso de fecha y fechas de la autorización (SPEC-FISC-005 §7). */
function ResumenFiscal({ data }: { data: HistorialFiscalRespuesta }) {
  const { decision, avisoFecha, fechaAutorizacionArca, fechaRegistroRecuperacionArca } = data;
  const autorizada = data.estadoVisible === "Sí" && (fechaAutorizacionArca || fechaRegistroRecuperacionArca);
  if (!decision && !avisoFecha && !autorizada) return null;
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700 sm:px-4">
      {decision && (
        <p>
          {decision.decision === "DELEGAR"
            ? "Se dejó para autorizar después"
            : "Se eligió autorizar al confirmar"}
          : {quienActuo(decision)}, {formatFecha(decision.creadoEn)} (fecha original
          del comprobante: {decision.fechaComprobante.split("-").reverse().join("/")}).
        </p>
      )}
      {avisoFecha && <p className="font-semibold">{avisoFecha}</p>}
      {autorizada && (
        <p>
          Autorizada por ARCA: {fechaAutorizacionArca ? formatFecha(fechaAutorizacionArca) : "Sin dato"}
        </p>
      )}
      {autorizada && fechaRegistroRecuperacionArca && (
        <p>Recuperada en PuntoX: {formatFecha(fechaRegistroRecuperacionArca)}</p>
      )}
    </div>
  );
}

export interface HistorialFiscalProps {
  comprobanteId: number;
  /** Permite "Verificar en ARCA" (`comprobantes:get`). */
  puedeVerificar?: boolean;
}

/**
 * Historial fiscal de un comprobante (SPEC-FISC-003 T13): intentos en orden, cada
 * uno con sus eventos desplegables. Los registros de acción (recuperación,
 * resolución supervisada) se muestran como acción realizada, nunca como error.
 */
export default function HistorialFiscal({
  comprobanteId,
  puedeVerificar = false,
}: HistorialFiscalProps) {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: historialFiscalKey(comprobanteId),
    queryFn: async (): Promise<HistorialFiscalRespuesta> => {
      const res = await fetch(`/api/facturacion/electronica/${comprobanteId}/intentos`);
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo cargar el historial fiscal"));
      return res.json();
    },
    staleTime: 0,
  });

  const verificar = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/facturacion/electronica/${comprobanteId}/verificar`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo verificar en ARCA"));
      return (await res.json()) as { estadoObservado: string; mensaje: string };
    },
    onSuccess: (r) => {
      addToast({
        title: "Verificación en ARCA",
        description: r.mensaje,
        color: r.estadoObservado === "AUTORIZADO_EN_ARCA_COINCIDE" ? "success" : "warning",
        timeout: 10000,
      });
      queryClient.invalidateQueries({ queryKey: historialFiscalKey(comprobanteId) });
      queryClient.invalidateQueries({ queryKey: ["comprobante"] });
    },
    onError: (error: Error) => {
      addToast({ title: "No se pudo verificar", description: error.message, color: "danger" });
    },
  });

  const intentos = data?.intentos ?? [];
  const verificable =
    puedeVerificar && !!data && ESTADOS_VERIFICABLES.includes(data.estadoVisible);

  return (
    <section aria-label="Historial fiscal" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center"
            style={{ backgroundColor: "#67afc315" }}
          >
            <History size={13} style={{ color: "#67afc3" }} />
          </div>
          <h4 className="text-xs font-bold uppercase tracking-widest" style={{ color: "#67afc3" }}>
            Historial fiscal
          </h4>
        </div>
        {verificable && (
          <Button
            size="sm"
            variant="bordered"
            className="bg-white border-slate-300 text-slate-700 font-semibold rounded-xl cursor-pointer"
            startContent={<SearchCheck size={14} />}
            isLoading={verificar.isPending}
            onPress={() => verificar.mutate()}
          >
            Verificar en ARCA
          </Button>
        )}
      </div>

      {data && <ResumenFiscal data={data} />}

      {isLoading ? (
        <div className="flex flex-col gap-2" data-testid="historial-cargando">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/60 px-4 py-3"
        >
          <p className="text-sm text-red-700">No se pudo cargar el historial fiscal.</p>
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
      ) : intentos.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-4 text-sm italic text-slate-400">
          Todavía no hay intentos fiscales registrados para este comprobante.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {intentos.map((i) => (
            <FilaIntento key={i.id} intento={i} />
          ))}
        </ol>
      )}
    </section>
  );
}
