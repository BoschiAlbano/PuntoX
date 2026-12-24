"use client";

import { useCallback, useState } from "react";
import { addToast } from "@heroui/react";
import {
  esSerieAguardandoVerificacion,
  type AccionFiscalCaja,
} from "@/lib/facturacion/accionesFiscales";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";

/** Saca el mensaje de un error de la API (`{ error: "..." }` o `{ error: { message } }`). */
export function mensajeDeErrorApi(body: any, porDefecto: string): string {
  const e = body?.error;
  return (typeof e === "string" ? e : e?.message) || porDefecto;
}

/** Toast del resultado de una acción individual, con el mensaje del servidor. */
function avisarResultadoAccion(
  accion: AccionFiscalCaja,
  ok: boolean,
  data: any,
): void {
  if (accion === "verificar") {
    if (!ok) {
      addToast({
        title: "No se pudo verificar en ARCA",
        description: mensajeDeErrorApi(data, "Error al verificar en ARCA"),
        color: "danger",
      });
      return;
    }
    addToast({
      title: "Verificación en ARCA",
      description: data?.mensaje,
      color:
        data?.estadoObservado === "AUTORIZADO_EN_ARCA_COINCIDE"
          ? "success"
          : "warning",
      timeout: 10000,
    });
    return;
  }

  if (accion === "recuperar") {
    if (!ok) {
      addToast({
        title: "No se pudo recuperar la autorización",
        description: mensajeDeErrorApi(data, "Error al recuperar la autorización"),
        color: esSerieAguardandoVerificacion(mensajeDeErrorApi(data, "")) ? "warning" : "danger",
      });
      return;
    }
    const aviso = avisoFiscalDe({
      estadoVisible: data?.estadoVisible,
      mensaje: data?.mensaje,
    });
    addToast({
      title: data?.success ? "Autorización recuperada" : "Recuperación en ARCA",
      description: aviso?.mensaje ?? data?.mensaje,
      color: data?.success ? "success" : (aviso?.tono ?? "warning"),
      timeout: 10000,
    });
    return;
  }

  // Autorizar (reprocesar)
  const aviso = avisoFiscalDe(data?.fiscal);
  if (ok) {
    addToast({
      title: "Comprobante autorizado",
      description: aviso?.mensaje ?? data?.message,
      color: "success",
    });
    return;
  }
  const detalle = mensajeDeErrorApi(data, "Error al autorizar el comprobante");
  const serieBloqueada = [detalle, aviso?.mensaje, data?.details].some((t) =>
    esSerieAguardandoVerificacion(typeof t === "string" ? t : null),
  );
  addToast({
    title: serieBloqueada
      ? "Serie aguardando verificación"
      : (aviso?.titulo ?? "No se pudo autorizar"),
    description: serieBloqueada
      ? "Hay un comprobante de esta serie por verificar en ARCA. Verificalo o recuperalo y después reintentá."
      : (aviso?.mensaje ?? detalle),
    color: aviso?.tono ?? "danger",
    timeout: 12000,
  });
}

const RUTAS: Record<AccionFiscalCaja, string> = {
  autorizar: "reprocesar",
  verificar: "verificar",
  recuperar: "recuperar",
};

/**
 * Autorizar, verificar o recuperar un comprobante, de a uno por vez y con su aviso. Lo usan
 * Caja Actual y el listado de comprobantes. `alTerminar` refresca lo que muestra la pantalla.
 */
export function useAccionFiscal(alTerminar: () => void) {
  /** Acción en curso (`"<comprobanteId>:<accion>"`), para no duplicarla. */
  const [accionEnCurso, setAccionEnCurso] = useState<string | null>(null);

  const ejecutar = useCallback(
    async (comprobanteId: number, accion: AccionFiscalCaja) => {
      if (accionEnCurso) return;
      setAccionEnCurso(`${comprobanteId}:${accion}`);
      try {
        const res = await fetch(
          `/api/facturacion/electronica/${comprobanteId}/${RUTAS[accion]}`,
          { method: "POST" },
        );
        const data = await res.json().catch(() => ({}));
        avisarResultadoAccion(accion, res.ok, data);
        alTerminar();
      } catch (err: any) {
        addToast({
          title: "Error",
          description: err?.message ?? "No se pudo completar la acción",
          color: "danger",
        });
      } finally {
        setAccionEnCurso(null);
      }
    },
    [accionEnCurso, alTerminar],
  );

  return { accionEnCurso, ejecutar };
}
