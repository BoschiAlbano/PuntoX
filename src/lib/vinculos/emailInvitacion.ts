/**
 * Email con la invitación del proveedor a su cliente (SPEC-PROV-003, D3, PD3).
 *
 * Se arma con el layout de los emails de la app y se manda con `sendEmail`. Un
 * envío fallido nunca rompe la invitación: la ruta la deja creada y avisa que el
 * email no salió.
 */
import { escapeHtml, renderEmailLayout } from "@/lib/email/layout";
import { sendEmail } from "@/lib/email/send";

export interface DatosEmailInvitacion {
  nombreProveedor: string;
  /** Link completo de la invitación. */
  url: string;
  venceEn: Date;
}

/** "15 de enero de 2027", en hora Argentina (el servidor corre en UTC). */
function fechaLarga(fecha: Date): string {
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(fecha);
}

/** Asunto, HTML y texto plano de la invitación. */
export function armarEmailInvitacion({
  nombreProveedor,
  url,
  venceEn,
}: DatosEmailInvitacion): { subject: string; html: string; text: string } {
  const nombre = nombreProveedor.trim() || "Tu proveedor";
  const titulo = `${nombre} te invita a comprarle por PuntoX`;
  const vence = fechaLarga(venceEn);

  const html = renderEmailLayout({
    preheader: titulo,
    titulo,
    parrafosHtml: [
      `<strong>${escapeHtml(nombre)}</strong> te invita a comprarle por PuntoX, para que armes tus pedidos desde tu sistema y veas todo en un solo lugar.`,
      "Aceptá la invitación con tu usuario de PuntoX y elegí la sucursal que recibe la mercadería.",
    ],
    cta: { label: "Aceptar la invitación", url },
    notas: [
      `La invitación vence el ${vence} y se puede usar una sola vez.`,
      "Si no esperabas este mensaje, podés ignorarlo.",
    ],
  });

  const text = [
    titulo,
    "",
    "Aceptá la invitación con tu usuario de PuntoX y elegí la sucursal que recibe la mercadería:",
    url,
    "",
    `La invitación vence el ${vence} y se puede usar una sola vez.`,
  ].join("\n");

  return { subject: titulo, html, text };
}

/**
 * Manda la invitación por email. Devuelve `true` si salió; `false` si falló o
 * se omitió (por ejemplo, sin `RESEND_API_KEY`). No lanza.
 */
export async function enviarEmailInvitacion(
  destinatario: string,
  datos: DatosEmailInvitacion,
): Promise<boolean> {
  try {
    const { subject, html, text } = armarEmailInvitacion(datos);
    const resultado = await sendEmail({ to: [destinatario], subject, html, text });
    return resultado.ok;
  } catch (error) {
    console.error("[vinculos] No se pudo enviar el email de la invitación:", error);
    return false;
  }
}
