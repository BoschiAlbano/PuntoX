import React from "react";
import { Chip } from "@heroui/react";
import { AlertTriangle, Info } from "lucide-react";
import type { Caja, ModalidadCaja, SesionCajaDto } from "@/hooks/useCaja";

const ETIQUETA_MODALIDAD: Record<ModalidadCaja, string> = {
  TURNO_UNICO: "Turno único",
  COMPARTIDA: "Caja compartida",
  POR_USUARIO: "Caja por usuario",
};

/**
 * Estado de la sesión de caja: quién es responsable, en qué modalidad está y qué
 * puede hacer el usuario. Los textos salen de las capacidades que informa el
 * backend; la pantalla no calcula permisos.
 */
export function EstadoSesionCaja({
  sesion,
  caja,
  puedeCerrarExcepcional,
}: {
  sesion: SesionCajaDto | null | undefined;
  caja: Caja | null | undefined;
  puedeCerrarExcepcional: boolean;
}) {
  if (!sesion || !caja) return null;

  const { capacidades, modalidad, esResponsable, suspendida } = sesion;
  const responsable =
    sesion.responsable?.nombre ??
    caja.UsuarioApertura?.NombreCompleto ??
    caja.UsuarioApertura?.Nombre ??
    "otra persona";
  const supervision = puedeCerrarExcepcional
    ? "Como supervisor podés hacer un cierre excepcional."
    : "Si hace falta, pedí un cierre excepcional a supervisión.";

  let rol = "Solo consulta";
  if (esResponsable) {
    rol = modalidad === "POR_USUARIO" ? "Es tu caja" : "Sos la persona responsable";
  }
  else if (capacidades.operar) rol = "Podés operar en esta caja";

  let aviso: { tono: "info" | "alerta"; texto: string } | null = null;
  if (suspendida) {
    // POR_USUARIO: la suspensión alcanza sólo a esta caja (catálogo §7.2).
    const texto =
      modalidad === "POR_USUARIO"
        ? "La sesión de caja está suspendida por pérdida de autorización del responsable; requiere cierre excepcional supervisado o restitución."
        : `Caja suspendida: ${responsable} ya no puede operar. Nadie registra movimientos ni la cierra de forma ordinaria hasta que recupere el acceso.`;
    aviso = { tono: "alerta", texto: `${texto} ${supervision}` };
  } else if (!capacidades.cerrarOrdinariamente) {
    const quien =
      modalidad === "POR_USUARIO"
        ? "No podés operar ni cerrar ordinariamente la caja de otro usuario."
        : modalidad === "COMPARTIDA" && capacidades.operar
          ? `Podés cobrar y registrar movimientos en esta caja, pero solo ${responsable} puede cerrarla.`
          : modalidad === "TURNO_UNICO" && !capacidades.operar
            ? `Esta caja la opera ${responsable}: la ves en modo consulta y solo ${responsable} puede cerrarla.`
            : `Solo ${responsable} puede cerrar esta caja.`;
    aviso = { tono: "info", texto: `${quien} ${supervision}` };
  }

  return (
    <section aria-label="Estado de la sesión de caja" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {modalidad && (
          <Chip size="sm" variant="flat" color="primary">
            {ETIQUETA_MODALIDAD[modalidad]}
          </Chip>
        )}
        <Chip
          size="sm"
          variant="flat"
          color={suspendida ? "warning" : capacidades.operar ? "success" : "default"}
        >
          {rol}
        </Chip>
        {suspendida && (
          <Chip size="sm" variant="flat" color="warning">
            Sesión suspendida
          </Chip>
        )}
      </div>
      {aviso && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            aviso.tono === "alerta"
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-sky-200 bg-sky-50 text-sky-800"
          }`}
        >
          {aviso.tono === "alerta" ? (
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          ) : (
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          )}
          <span>{aviso.texto}</span>
        </div>
      )}
    </section>
  );
}
