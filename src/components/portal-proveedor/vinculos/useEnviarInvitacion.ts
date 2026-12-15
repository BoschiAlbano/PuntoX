"use client";

/**
 * Crea una invitación y la entrega por el canal elegido (SPEC-PROV-003, D3):
 * WhatsApp abre `wa.me` con el texto armado, email la manda el servidor y link la
 * copia al portapapeles. La usan la ficha del cliente y la pestaña Invitaciones.
 */
import { addToast } from "@heroui/react";
import {
  copiarAlPortapapeles,
  urlWhatsapp,
  useCrearInvitacion,
  type CanalInvitacion,
  type InvitacionCreada,
} from "./useVinculos";

function avisarError(e: unknown) {
  addToast({
    title: "No se pudo invitar",
    description: e instanceof Error ? e.message : "Error inesperado",
    color: "danger",
  });
}

export function useEnviarInvitacion() {
  const crear = useCrearInvitacion();

  /** Devuelve la invitación creada, o `null` si falló (el error ya se avisó). */
  const enviar = async (
    personaClienteId: number,
    canal: CanalInvitacion,
  ): Promise<InvitacionCreada | null> => {
    // La pestaña de WhatsApp se abre ya, dentro del toque del usuario: después del
    // await los bloqueadores de ventanas emergentes la frenarían.
    const ventana = canal === "WHATSAPP" ? window.open("about:blank", "_blank") : null;

    try {
      const invitacion = await crear.mutateAsync({ personaClienteId, canal });

      if (canal === "WHATSAPP") {
        const url = urlWhatsapp(
          invitacion.whatsapp?.telefono ?? null,
          invitacion.whatsapp?.texto ?? invitacion.url,
        );
        if (ventana) {
          ventana.location.href = url;
        } else if (!window.open(url, "_blank")) {
          addToast({
            title: "Ventana bloqueada",
            description: "Permití las ventanas emergentes de este sitio para abrir WhatsApp.",
            color: "warning",
          });
        }
      } else if (canal === "EMAIL") {
        if (invitacion.emailEnviado === false) {
          addToast({
            title: "No se pudo enviar el email",
            description: "La invitación quedó creada: copiá el link y mandalo vos.",
            color: "warning",
          });
        } else {
          addToast({ title: "Invitación enviada", color: "success" });
        }
      } else {
        const copiado = await copiarAlPortapapeles(invitacion.url);
        addToast(
          copiado
            ? { title: "Link copiado", description: "Pegalo donde quieras compartirlo.", color: "success" }
            : {
                title: "No se pudo copiar",
                description: invitacion.url,
                color: "warning",
              },
        );
      }
      return invitacion;
    } catch (e) {
      ventana?.close();
      avisarError(e);
      return null;
    }
  };

  return { enviar, isPending: crear.isPending };
}
