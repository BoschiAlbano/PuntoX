/**
 * Email "Caja cerrada" a los administradores, con el arqueo del turno.
 * Se activa con Configuracion.NotificacionesCierreCaja (Configuración ›
 * Notificaciones). Lo dispara PATCH /api/caja?accion=cerrar en segundo plano
 * (after()), así que nunca bloquea ni hace fallar el cierre.
 *
 * Presenta el mismo resumen versionado que la pantalla y el reporte impreso
 * (SPEC-CAJA-001 T17): lee el snapshot `ResumenFinancieroCierre` y el arqueo
 * guardados en la caja (`presentacionCierre`). No vuelve a sumar FormaPago,
 * Movimiento ni DetalleCaja, no recalcula el efectivo esperado y no muestra
 * `Caja.Ganancia` (se escribe en 0 al abrir: no es una ganancia real).
 */
import prisma from "@/DB/prisma";
import {
  type CamposCajaCierre,
  type LineaMedio,
  type PresentacionCierre,
  formatearImporteCierre as dinero,
  presentarCierre,
  resumenDesdeCaja,
  textoDiferenciaCierre,
} from "@/lib/caja/presentacionCierre";
import { destinatariosAdministradores } from "@/lib/email/destinatarios";
import { escapeHtml, renderEmailLayout, type DatoEmail } from "@/lib/email/layout";
import { sendEmail } from "@/lib/email/send";

const SITE_URL = "https://www.puntox.com.ar";
const ZONA = "America/Argentina/Buenos_Aires";

const hora = (d: Date) =>
  d.toLocaleString("es-AR", {
    timeZone: ZONA,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23", // "20:30" en lugar de "08:30 p. m."
  });

interface UsuarioCaja {
  Nombre: string;
  Persona_Empleado: { Persona: { Nombre: string; Apellido: string } | null } | null;
}

const nombreDe = (u: UsuarioCaja | null) => {
  const p = u?.Persona_Empleado?.Persona;
  return p ? `${p.Nombre} ${p.Apellido}`.trim() : (u?.Nombre ?? "—");
};

/** Caja cerrada tal como la lee `enviarEmailCierreCaja` (importes Decimal de Prisma). */
export interface CajaParaEmail extends CamposCajaCierre {
  FechaApertura: Date;
  FechaCierre: Date | null;
  Sucursal: { Nombre: string } | null;
  Tenant: { Nombre: string };
  Usuario_Caja_UsuarioAperturaIdToUsuario: UsuarioCaja | null;
  Usuario_Caja_UsuarioCierreIdToUsuario: UsuarioCaja | null;
}

/** Filas "Medio · entradas/salidas" sólo con importes distintos de cero. */
function filasMedios(medios: LineaMedio[]): DatoEmail[] {
  return medios.flatMap((m) => [
    ...(Number(m.entradas) !== 0
      ? [{ label: `${m.medio} · entradas`, valor: dinero(m.entradas) }]
      : []),
    ...(Number(m.salidas) !== 0
      ? [{ label: `${m.medio} · salidas`, valor: dinero(m.salidas) }]
      : []),
  ]);
}

function datosEmail(p: PresentacionCierre): DatoEmail[] {
  const datos: DatoEmail[] = [];
  const a = p.arqueo;

  if (a) {
    datos.push({ label: "Arqueo de efectivo", valor: "", seccion: true });
    if (a.esperado !== null) {
      datos.push({ label: "Efectivo esperado", valor: dinero(a.esperado) });
    }
    if (a.contado !== null) {
      datos.push({ label: "Efectivo contado", valor: dinero(a.contado) });
    }
    if (a.diferencia !== null) {
      datos.push({
        label: "Diferencia",
        valor: textoDiferenciaCierre(a.diferencia),
        tono: Number(a.diferencia) === 0 ? "ok" : "alerta",
      });
    }
    if (a.motivoDiferencia) {
      datos.push({ label: "Motivo de la diferencia", valor: a.motivoDiferencia });
    }
    if (a.tipoCierre) {
      datos.push({
        label: "Tipo de cierre",
        valor: a.tipoCierre === "EXCEPCIONAL" ? "Excepcional" : "Ordinario",
        tono: a.tipoCierre === "EXCEPCIONAL" ? "alerta" : undefined,
      });
    }
    if (a.motivoCierreExcepcional) {
      datos.push({ label: "Motivo del cierre excepcional", valor: a.motivoCierreExcepcional });
    }
  }

  if (p.totales) {
    datos.push(
      { label: "Resumen del turno", valor: "", seccion: true },
      { label: "Fondo inicial", valor: dinero(p.montoInicial) },
      { label: "Total entradas", valor: dinero(p.totales.entradas) },
      { label: "Total salidas", valor: dinero(p.totales.salidas) },
    );
    if (p.porMedio?.length) {
      datos.push({ label: "Por medio de pago", valor: "", seccion: true }, ...filasMedios(p.porMedio));
    }
    for (const u of p.porUsuario ?? []) {
      datos.push(
        { label: u.nombre, valor: "", seccion: true },
        ...filasMedios(u.medios),
        { label: "Total entradas", valor: dinero(u.entradas) },
        { label: "Total salidas", valor: dinero(u.salidas) },
      );
    }
  }

  if (p.cuentaCorriente) {
    datos.push(
      { label: "Cuenta corriente (crédito, no es dinero)", valor: "", seccion: true },
      { label: "Crédito otorgado", valor: dinero(p.cuentaCorriente.creditoOtorgado) },
      { label: "Crédito recibido", valor: dinero(p.cuentaCorriente.creditoRecibido) },
    );
  }

  if (p.legacyDatos) {
    datos.push(
      { label: "Importes guardados", valor: "", seccion: true },
      { label: "Fondo inicial", valor: dinero(p.montoInicial) },
    );
    if (p.legacyDatos.montoCierre !== null) {
      datos.push({ label: "Efectivo contado", valor: dinero(p.legacyDatos.montoCierre) });
    }
    for (const acu of p.legacyDatos.acumuladores) {
      if (acu.entradas !== null) {
        datos.push({ label: `${acu.medio} · entradas`, valor: dinero(acu.entradas) });
      }
      if (acu.salidas !== null) {
        datos.push({ label: `${acu.medio} · salidas`, valor: dinero(acu.salidas) });
      }
    }
  }

  return datos;
}

export function emailCierreCaja(caja: CajaParaEmail) {
  const p = presentarCierre(resumenDesdeCaja(caja), caja);
  const sucursal = caja.Sucursal?.Nombre ?? "Sucursal";
  const comercio = caja.Tenant.Nombre;
  const diferencia = p.arqueo?.diferencia ?? null;
  const textoDiferencia = diferencia === null ? null : textoDiferenciaCierre(diferencia);

  const datos = datosEmail(p);

  const abrio = nombreDe(caja.Usuario_Caja_UsuarioAperturaIdToUsuario);
  const cerro = nombreDe(caja.Usuario_Caja_UsuarioCierreIdToUsuario);
  const turno = `${hora(caja.FechaApertura)} a ${caja.FechaCierre ? hora(caja.FechaCierre) : "—"}`;

  const asunto =
    diferencia !== null && Number(diferencia) !== 0
      ? `Caja cerrada con diferencia · ${sucursal} · ${textoDiferencia}`
      : p.totales
        ? `Caja cerrada · ${sucursal} · ${dinero(p.totales.entradas)}`
        : `Caja cerrada · ${sucursal}`;

  const parrafosHtml = [
    `<strong style="color:#181c1f;">${escapeHtml(comercio)}</strong> · Turno ${escapeHtml(turno)}.<br>Abrió ${escapeHtml(abrio)} y cerró ${escapeHtml(cerro)}.`,
  ];
  if (p.aviso) parrafosHtml.push(escapeHtml(p.aviso));

  const html = renderEmailLayout({
    preheader: p.totales
      ? `${textoDiferencia ? `${textoDiferencia}. ` : ""}Entradas ${dinero(p.totales.entradas)}.`
      : (textoDiferencia ?? "Caja cerrada."),
    titulo: `Caja cerrada · ${sucursal}`,
    parrafosHtml,
    datos,
    cta: { label: "Ver historial de cajas", url: `${SITE_URL}/caja` },
    notas: [
      "Recibís este email porque \"Email al cerrar caja\" está activado en Configuración › Notificaciones.",
    ],
  });

  const text = [
    `Caja cerrada · ${sucursal} (${comercio})`,
    `Turno ${turno}. Abrió ${abrio} y cerró ${cerro}.`,
    ...(p.aviso ? [p.aviso] : []),
    "",
    ...datos.map((d) => (d.seccion ? `\n${d.label.toUpperCase()}` : `${d.label}: ${d.valor}`)),
    "",
    `Ver historial de cajas: ${SITE_URL}/caja`,
  ].join("\n");

  return { asunto, html, text };
}

const SELECT_USUARIO = {
  select: {
    Nombre: true,
    Persona_Empleado: {
      select: { Persona: { select: { Nombre: true, Apellido: true } } },
    },
  },
} as const;

/** Envía el email si la opción está activada. Nunca lanza: registra errores. */
export async function enviarEmailCierreCaja(
  cajaId: bigint,
  tenantId: bigint,
): Promise<"enviado" | "desactivado" | "sin_destinatarios" | "error"> {
  try {
    const config = await prisma.configuracion.findFirst({
      where: { TenantId: tenantId, EstaEliminado: false },
      orderBy: { Id: "desc" }, // misma fila que usa Configuración
      select: { NotificacionesCierreCaja: true },
    });
    if (!config?.NotificacionesCierreCaja) return "desactivado";

    const caja = await prisma.caja.findFirst({
      where: { Id: cajaId, TenantId: tenantId },
      select: {
        MontoInicial: true,
        MontoCierre: true,
        FechaApertura: true,
        FechaCierre: true,
        EfectivoEsperadoCierre: true,
        DiferenciaCierre: true,
        MotivoDiferencia: true,
        TipoCierre: true,
        MotivoCierreExcepcional: true,
        ResumenFinancieroCierre: true,
        VersionResumenCierre: true,
        // Acumuladores: sólo para cajas legacy sin snapshot (no se suman a nada).
        TotalEntradaEfectivo: true,
        TotalSalidaEfectivo: true,
        TotalEntradaTarjeta: true,
        TotalEntradaTransf: true,
        TotalEntradaCheque: true,
        TotalEntradaCtaCte: true,
        TotalSalidaTarjeta: true,
        TotalSalidaTransf: true,
        TotalSalidaCheque: true,
        TotalSalidaCtaCte: true,
        Sucursal: { select: { Nombre: true } },
        Tenant: { select: { Nombre: true } },
        Usuario_Caja_UsuarioAperturaIdToUsuario: SELECT_USUARIO,
        Usuario_Caja_UsuarioCierreIdToUsuario: SELECT_USUARIO,
      },
    });
    if (!caja) return "error";

    const { emails } = await destinatariosAdministradores(tenantId);
    if (emails.length === 0) return "sin_destinatarios";

    const { asunto, html, text } = emailCierreCaja(caja as unknown as CajaParaEmail);
    const res = await sendEmail({ to: emails, subject: asunto, html, text });
    if (res.ok) return "enviado";
    if (!res.skipped) console.error("[cierre-caja] Email:", res.error);
    return "error";
  } catch (error) {
    console.error("[cierre-caja] Error al enviar el email:", error);
    return "error";
  }
}
