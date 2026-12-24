import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { avisoFechaArca } from "@/lib/facturacion/avisoFechaArca";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { fechaArgentina, fechaDbAString } from "@/lib/utils/rangoFechas";
import {
  cargarComprobanteConAcceso,
  parsearComprobanteId,
  serializarSinSecretos,
} from "../../accesoComprobante";

/** Tipos de acción que se guardan como registro de lo que se hizo, no como una solicitud a ARCA. */
const TIPOS_REGISTRO_ACCION = ["RECUPERACION", "RESOLUCION_SUPERVISADA"];

/** Eventos que dejan una recuperación o una resolución; con `AUTORIZADO`, consolidaron el CAE. */
const TIPOS_EVENTO_CONSOLIDA = ["RECUPERACION", "OBSERVACION"];

/** Aviso de fecha de un comprobante en `No` (SPEC-FISC-005 PD10); `null` si el comercio no usa ARCA. */
async function avisoDeFecha(
  tenantId: bigint,
  c: { Id: bigint; SucursalId: bigint | null; TipoComprobante: number; Fecha: Date },
): Promise<string | null> {
  if (!(await isFacturacionElectronicaHabilitada(tenantId))) return null;
  const ultimas = await ultimasFechasDeSerie(tenantId, [c]);
  return avisoFechaArca({
    dia: diaComprobante(c.Fecha),
    hoy: fechaArgentina(new Date()),
    ultimaFechaSerie: ultimas.get(c.Id.toString()),
  });
}

/** Tope de intentos que devuelve (un comprobante normal tiene muy pocos). */
const MAX_INTENTOS = 200;

/**
 * GET /api/facturacion/electronica/[id]/intentos (`comprobantes:get`)
 *
 * Historial fiscal del comprobante (`[id]` es el id del comprobante): intentos en orden y,
 * dentro de cada uno, sus eventos. Sin secretos ni XML crudo: se eligen los campos a mano
 * (no se devuelve el payload ni los XML) y la evidencia se limpia antes de responder.
 *
 * Los intentos de tipo `RECUPERACION` y `RESOLUCION_SUPERVISADA` son registros de una acción:
 * se guardan con un estado de intento técnico que no significa error. Acá van con
 * `esRegistroAccion: true` y `estadoIntento: null`; la UI se guía por `tipoAccion`.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });

    const { id } = await params;
    const comprobanteId = parsearComprobanteId(id);

    // Comprobante del comercio + acceso a SU sucursal
    const comprobante = await cargarComprobanteConAcceso(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      comprobanteId,
      "consultarComprobantes",
      "No tenés permiso para ver el historial fiscal de comprobantes de esta sucursal",
    );

    const intentos = await prisma.intentoFacturaElectronica.findMany({
      where: { TenantId: BigInt(tenantId), ComprobanteId: comprobanteId },
      orderBy: { IntentoNumero: "asc" },
      take: MAX_INTENTOS,
      select: {
        Id: true,
        IntentoNumero: true,
        TipoAccion: true,
        EstadoIntento: true,
        PuntoVenta: true,
        CbteTipo: true,
        CbteNumero: true,
        CbteFch: true,
        Resultado: true,
        CodigosError: true,
        Mensaje: true,
        Evidencia: true,
        Motivo: true,
        UsuarioId: true,
        Usuario: { select: { Nombre: true } },
        ProcesoOrigen: true,
        LoteId: true,
        CreatedAt: true,
        Eventos: {
          orderBy: [{ CreatedAt: "asc" }, { Id: "asc" }],
          select: {
            Id: true,
            Tipo: true,
            Resultado: true,
            Mensaje: true,
            Evidencia: true,
            UsuarioId: true,
            Usuario: { select: { Nombre: true } },
            CreatedAt: true,
          },
        },
      },
    });

    const fe = comprobante.FacturaElectronica;
    const estadoVisible = estadoVisibleDe(fe, {
      requiereArca: requiereAutorizacionAfip(comprobante.TipoComprobante),
    });
    const [decision, fechaAviso] = await Promise.all([
      prisma.decisionAutorizacionFiscal.findFirst({
        where: { ComprobanteId: comprobanteId, TenantId: BigInt(tenantId) },
        select: {
          Decision: true,
          UsuarioId: true,
          Usuario: { select: { Nombre: true } },
          FechaComprobante: true,
          CreatedAt: true,
        },
      }),
      estadoVisible === "No" ? avisoDeFecha(BigInt(tenantId), comprobante) : null,
    ]);

    // Cuándo PuntoX registró una autorización recuperada: nunca reemplaza la fecha de ARCA
    const recuperacion = intentos
      .flatMap((i) => i.Eventos)
      .find((e) => TIPOS_EVENTO_CONSOLIDA.includes(e.Tipo) && e.Resultado === "AUTORIZADO");

    const respuesta = {
      comprobanteId,
      estadoVisible,
      fechaAutorizacionArca: fe?.FechaAutorizacionArca ?? null,
      fechaRegistroRecuperacionArca:
        estadoVisible === "Sí" ? (recuperacion?.CreatedAt ?? null) : null,
      avisoFecha: fechaAviso,
      decision: decision && {
        decision: decision.Decision,
        usuarioId: decision.UsuarioId,
        usuario: decision.Usuario?.Nombre ?? null,
        fechaComprobante: fechaDbAString(decision.FechaComprobante),
        creadoEn: decision.CreatedAt,
      },
      intentos: intentos.map((i) => {
        const esRegistroAccion = TIPOS_REGISTRO_ACCION.includes(i.TipoAccion);
        return {
          id: i.Id,
          intentoNumero: i.IntentoNumero,
          tipoAccion: i.TipoAccion,
          esRegistroAccion,
          estadoIntento: esRegistroAccion ? null : i.EstadoIntento,
          puntoVenta: i.PuntoVenta,
          cbteTipo: i.CbteTipo,
          cbteNumero: i.CbteNumero,
          cbteFch: i.CbteFch,
          resultado: i.Resultado,
          codigosError: i.CodigosError,
          mensaje: i.Mensaje,
          evidencia: i.Evidencia,
          motivo: i.Motivo,
          usuarioId: i.UsuarioId,
          usuario: i.Usuario?.Nombre ?? null,
          procesoOrigen: i.ProcesoOrigen,
          loteId: i.LoteId,
          creadoEn: i.CreatedAt,
          eventos: i.Eventos.map((e) => ({
            id: e.Id,
            tipo: e.Tipo,
            resultado: e.Resultado,
            mensaje: e.Mensaje,
            evidencia: e.Evidencia,
            usuarioId: e.UsuarioId,
            usuario: e.Usuario?.Nombre ?? null,
            creadoEn: e.CreatedAt,
          })),
        };
      }),
    };

    return NextResponse.json(serializarSinSecretos(respuesta), { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
