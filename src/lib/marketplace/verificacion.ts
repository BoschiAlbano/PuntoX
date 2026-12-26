/**
 * Aviso interno de las decisiones de verificación de un proveedor (SPEC-PROV-011).
 * Único punto de aviso: sumar correo o WhatsApp más adelante es agregar un
 * canal acá. Hoy solo crea notificaciones internas, sin deduplicar (cada
 * decisión es un hecho distinto). Nunca lanza.
 */
import {
  notificarAdministradores,
  type DatosNotificacion,
  type ResultadoNotificar,
} from "@/lib/notificaciones/notificar";

export type DecisionVerificacion = "APROBADA" | "RECHAZADA" | "RETIRADA";

/** Pantalla del proveedor donde ve su estado de verificación. */
export const URL_PERFIL_VERIFICACION = "/portal-proveedor/perfil";

/** Arma el aviso según la decisión; el motivo se agrega cuando existe. */
export function armarAvisoVerificacion(
  decision: DecisionVerificacion,
  motivo?: string | null,
): DatosNotificacion {
  const detalle = motivo?.trim() ? ` Motivo: ${motivo.trim()}` : "";
  const base = { accionUrl: URL_PERFIL_VERIFICACION, entidadTipo: "VERIFICACION" };
  switch (decision) {
    case "APROBADA":
      return {
        ...base,
        tipo: "SUCCESS",
        titulo: "Tu comercio fue verificado",
        mensaje:
          "Verificamos tu comercio. Ya podés aparecer en el directorio del Marketplace si lo activás en tu perfil.",
      };
    case "RECHAZADA":
      return {
        ...base,
        tipo: "WARNING",
        titulo: "Rechazamos la verificación de tu comercio",
        mensaje: `No pudimos verificar tu comercio.${detalle} Corregí lo indicado y volvé a pedirla.`,
      };
    case "RETIRADA":
      return {
        ...base,
        tipo: "WARNING",
        titulo: "Retiramos la verificación de tu comercio",
        mensaje: `Tu comercio dejó de estar verificado y ya no aparece en el directorio.${detalle}`,
      };
  }
}

/**
 * Avisa a los administradores del proveedor la decisión de verificación.
 * Sin deduplicar, sin correo ni WhatsApp. `EntidadId` es el comercio.
 */
export async function notificarDecisionVerificacion(params: {
  tenantId: bigint;
  decision: DecisionVerificacion;
  motivo?: string | null;
}): Promise<ResultadoNotificar> {
  const aviso = armarAvisoVerificacion(params.decision, params.motivo);
  return notificarAdministradores(params.tenantId, {
    ...aviso,
    entidadId: String(params.tenantId),
  });
}
