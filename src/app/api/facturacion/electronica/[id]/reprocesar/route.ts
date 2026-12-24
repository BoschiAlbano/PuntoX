import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import { planIncluyeAFIP } from "@/lib/planes/features";
import {
  construirRespuestaFiscal,
  detalleDeArca,
  type RespuestaFiscal,
} from "@/lib/facturacion/respuestaFiscal";
import { estadoVisibleDe, type EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { createError } from "@/lib/errors/types";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { motivoFechaNoAceptada } from "@/lib/facturacion/avisoFechaArca";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import {
  cargarComprobanteConAcceso,
  parsearComprobanteId,
  serializarSinSecretos,
} from "../../accesoComprobante";

/** Texto del reproceso manual según el estado real (el de venta/cobro habla de "la venta"). */
function mensajeReproceso(estado: EstadoVisibleFiscal, detalle?: string): string {
  const conDetalle = detalle ? `: ${detalle}` : "";
  switch (estado) {
    case "Sí":
      return "El comprobante está autorizado por ARCA.";
    case "Rechazada":
      return `ARCA rechazó el comprobante${conDetalle}. Corregí lo que corresponda y reprocesalo.`;
    case "Por verificar":
      return "El comprobante quedó por verificar en ARCA. No lo vuelvas a emitir: verificalo en ARCA.";
    case "Procesando":
      return "El comprobante se está autorizando en ARCA en este momento. Consultá su estado en unos segundos.";
    case "Pendiente":
      return "El comprobante quedó pendiente de autorización en ARCA.";
    case "Inconsistente":
      return "El comprobante quedó inconsistente con ARCA y requiere la revisión de un supervisor.";
    case "No aplica":
      return "Este comprobante no requiere autorización de ARCA.";
    case "No":
    default:
      return `El comprobante no se autorizó en ARCA${conDetalle}.`;
  }
}

/**
 * POST /api/facturacion/electronica/[id]/reprocesar (`comprobantes:set`)
 *
 * `[id]` es el id del COMPROBANTE. Valida el acceso a su sucursal antes de tocar nada y
 * usa el flujo fiscal con lease (`autorizarComprobante`): es idempotente si ya está
 * autorizado y nunca pide un número nuevo si hay una solicitud incierta (va a Verificar /
 * Recuperar). Responde con el bloque fiscal uniforme además de los campos de siempre.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const {
      tenantId,
      usuarioId,
      isAdministrador,
      isSuperAdmin,
      sucursalId: sucursalHeaderId,
    } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPROBANTES,
    });
    if (!tenantId) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    await assertDentroDelLimite(LIMITES_API.arcaComercio, String(tenantId), "Demasiados pedidos a ARCA");

    const { id } = await params;
    const comprobanteId = parsearComprobanteId(id);
    const tenantIdBigInt = BigInt(tenantId);

    // Comprobante del comercio + capacidad sobre SU sucursal (403 sin tocar nada)
    const comprobante = await cargarComprobanteConAcceso(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      comprobanteId,
      "gestionarComprobantes",
      "No tenés permiso para reprocesar comprobantes de esta sucursal",
    );

    // Verificar primero si el plan incluye AFIP (mensaje distinto de "faltan
    // certificados" para no confundir a un tenant cuyo plan simplemente no
    // lo incluye).
    const incluyeAFIP = await planIncluyeAFIP(Number(tenantId));
    if (!incluyeAFIP) {
      return NextResponse.json(
        {
          error:
            "Tu plan no incluye Facturación Electrónica. Actualizá tu plan para emitir comprobantes AFIP.",
        },
        { status: 403 },
      );
    }

    // Verificar si la facturación electrónica está habilitada
    const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantIdBigInt);
    if (!arcaHabilitada) {
      return NextResponse.json(
        {
          error:
            "La facturación electrónica no está habilitada o faltan certificados",
        },
        { status: 400 },
      );
    }

    // Sucursal del comprobante; si es viejo y no la tiene, la del header
    // x-sucursal-id (0 = no vino)
    const sucursalId =
      comprobante.SucursalId ??
      (sucursalHeaderId ? BigInt(sucursalHeaderId) : null);
    if (!sucursalId) {
      return NextResponse.json(
        { error: "No se pudo determinar la sucursal" },
        { status: 400 },
      );
    }

    // En `No`, con una fecha que ARCA ya no acepta: se avisa antes de enviar y no se le
    // cambia la fecha (SPEC-FISC-005 PD10). Una rechazada se reprocesa como siempre.
    if (estadoVisibleDe(comprobante.FacturaElectronica) === "No") {
      const ultimas = await ultimasFechasDeSerie(tenantIdBigInt, [
        { Id: comprobante.Id, SucursalId: sucursalId, TipoComprobante: comprobante.TipoComprobante },
      ]);
      const motivo = motivoFechaNoAceptada({
        dia: diaComprobante(comprobante.Fecha),
        hoy: fechaArgentina(new Date()),
        ultimaFechaSerie: ultimas.get(comprobante.Id.toString()),
      });
      if (motivo) {
        throw createError.validation(
          `${motivo}. Hacelo desde Ventas › Comprobantes, con "Autorizar en lote".`,
        );
      }
    }

    const resultado = await autorizarComprobante(
      comprobanteId,
      tenantIdBigInt,
      sucursalId,
      {
        tipoAccion: comprobante.FacturaElectronica ? "REPROCESO" : "SOLICITUD_INICIAL",
        procesoOrigen: "REPROCESO",
        usuarioId: BigInt(usuarioId),
      },
    );

    const { fiscal: base, compat } = construirRespuestaFiscal(resultado, "venta");
    const detalle = detalleDeArca(resultado);
    const fiscal: RespuestaFiscal = {
      ...base,
      mensaje: mensajeReproceso(base.estadoVisible, detalle),
    };

    if (resultado.success) {
      return NextResponse.json(
        {
          message: "Comprobante autorizado correctamente",
          result: serializarSinSecretos(resultado),
          fiscal,
          ...compat,
        },
        { status: 200 },
      );
    }

    // Rechazo confirmado o falla local: 400. Bloqueado por una solicitud viva, por
    // verificar o inconsistente: 409 (no se reintenta, se verifica o se espera).
    const status =
      fiscal.estadoVisible === "Rechazada" || fiscal.estadoVisible === "No" ? 400 : 409;
    return NextResponse.json(
      {
        error:
          fiscal.estadoVisible === "Rechazada" ? "Rechazado por AFIP" : fiscal.mensaje,
        details: resultado.errores,
        observaciones: resultado.observaciones,
        fiscal,
        ...compat,
      },
      { status },
    );
  } catch (error) {
    return handleError(error);
  }
}
