/**
 * Autorización en ARCA después del commit comercial (SPEC-FISC-003, T11).
 *
 * Lo comparten venta, cobro, nota de crédito y nota de débito. Se llama cuando la operación
 * comercial ya está confirmada y sin ninguna transacción ni lock abierto: NUNCA lanza, y
 * ninguna falla fiscal revierte lo comercial (F3-D10 / F3-RN-05). Devuelve el estado REAL
 * en el bloque fiscal uniforme. Sólo servidor (usa Prisma); los tipos viven en
 * `respuestaFiscal.ts`.
 */
import prisma from "@/DB/prisma";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import {
  construirRespuestaFiscal,
  type CompatArca,
  type OperacionFiscal,
  type RespuestaFiscal,
} from "@/lib/facturacion/respuestaFiscal";
import {
  autorizarComprobante,
  type AutorizacionFiscalResultado,
} from "@/lib/services/facturacion.service";

/** `procesoOrigen` que queda en el intento fiscal según la operación. */
const PROCESO_ORIGEN: Record<OperacionFiscal, string> = {
  venta: "VENTA",
  cobro: "COBRO",
  "nota-credito": "NOTA_CREDITO",
  "nota-debito": "NOTA_DEBITO",
};

export interface AutorizarPostCommitParams {
  comprobanteId: bigint;
  tenantId: bigint;
  sucursalId: bigint;
  operacion: OperacionFiscal;
  /** Quien opera (queda en el intento). */
  usuarioId?: bigint | null;
}

export interface AutorizarPostCommitResultado {
  /** Resultado crudo de `autorizarComprobante`; `null` si lanzó una excepción. */
  resultado: AutorizacionFiscalResultado | null;
  fiscal: RespuestaFiscal;
  compat: CompatArca;
}

/**
 * Pide el CAE y devuelve el estado real. Si `autorizarComprobante` lanza algo inesperado,
 * se relee la factura electrónica para no inventar: con envío posible o reserva viva es
 * `Por verificar`; sin factura electrónica ni número reservado, `No` con detalle. Si ni
 * siquiera se puede leer, se asume `Por verificar` (nunca se supone que no se envió).
 */
export async function autorizarPostCommit({
  comprobanteId,
  tenantId,
  sucursalId,
  operacion,
  usuarioId,
}: AutorizarPostCommitParams): Promise<AutorizarPostCommitResultado> {
  try {
    const resultado = await autorizarComprobante(comprobanteId, tenantId, sucursalId, {
      procesoOrigen: PROCESO_ORIGEN[operacion],
      usuarioId: usuarioId ?? null,
    });
    if (!resultado.success) {
      console.warn(
        `[ARCA] Comprobante ${comprobanteId} (${operacion}) sin autorizar: ` +
          `${resultado.estadoVisible}${resultado.motivo ? ` / ${resultado.motivo}` : ""}`,
        resultado.errores ?? "",
      );
    }
    return { resultado, ...construirRespuestaFiscal(resultado, operacion) };
  } catch (err) {
    console.error(`[ARCA] Error no manejado al autorizar el comprobante ${comprobanteId}:`, err);
    return {
      resultado: null,
      ...(await respuestaTrasExcepcion({ comprobanteId, tenantId }, operacion)),
    };
  }
}

/** Estado real después de una excepción inesperada, leído de la factura electrónica. */
async function respuestaTrasExcepcion(
  { comprobanteId, tenantId }: { comprobanteId: bigint; tenantId: bigint },
  operacion: OperacionFiscal,
): Promise<{ fiscal: RespuestaFiscal; compat: CompatArca }> {
  let fe: {
    Estado: string;
    EstadoTecnico: string;
    CAE: string | null;
    CAEFchVto: Date | null;
    CbteNumero: number | null;
    IntentoVigenteId: bigint | null;
  } | null;
  try {
    fe = await prisma.facturaElectronica.findFirst({
      where: { ComprobanteId: comprobanteId, TenantId: tenantId },
      select: {
        Estado: true,
        EstadoTecnico: true,
        CAE: true,
        CAEFchVto: true,
        CbteNumero: true,
        IntentoVigenteId: true,
      },
    });
  } catch {
    // Sin poder leer la base no se puede descartar un envío: se pide verificar
    return construirRespuestaFiscal(
      { success: false, estadoVisible: "Por verificar" },
      operacion,
    );
  }

  // Sin factura electrónica no se reservó número ni se llegó a enviar nada
  const estadoVisible = fe ? estadoVisibleDe(fe, { leaseVigente: false }) : "No";
  if (estadoVisible === "Sí" && fe) {
    return construirRespuestaFiscal(
      {
        success: true,
        estadoVisible,
        cae: fe.CAE ?? undefined,
        caeFchVto: fe.CAEFchVto?.toISOString(),
        cbteNumero: fe.CbteNumero ?? undefined,
        intentoId: fe.IntentoVigenteId ?? undefined,
      },
      operacion,
    );
  }
  return construirRespuestaFiscal(
    {
      success: false,
      estadoVisible,
      errores:
        estadoVisible === "No"
          ? "ocurrió un error inesperado antes de enviarla a ARCA"
          : undefined,
      intentoId: fe?.IntentoVigenteId ?? undefined,
    },
    operacion,
  );
}
