/**
 * Facturación electrónica en el Dashboard (sección "Comprobantes"):
 * - estado: sale de la configuración guardada (no consulta a ARCA).
 * - porEstado: facturas, NC y ND de la sucursal activa de los últimos 5 días
 *   (el rango de fechas que ARCA todavía acepta), contadas por estado visible
 *   (los 8 de SPEC-FISC-003 §8.1). Los rechazos sintéticos históricos NO cuentan
 *   como "Rechazada".
 * - pendientes / rechazadas: se conservan por compatibilidad (`pendientes` =
 *   "No" + "Pendiente"; `rechazadas` = "Rechazada"). Se emiten o reintentan desde
 *   Caja actual.
 *
 * Permiso (SPEC-FISC-003 T10): `facturacion:get` o `comprobantes:get` sobre la
 * sucursal activa, releídos de la base; ADMINISTRADOR y SUPERADMIN, todo.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { createError } from "@/lib/errors/types";
import { rangoDiaArgentina } from "@/lib/utils/rangoFechas";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import {
  ESTADOS_VISIBLES_FISCALES,
  estadoVisibleDe,
  type EstadoVisibleFiscal,
} from "@/lib/facturacion/estadoVisible";

/** Días hacia atrás que ARCA acepta como fecha de un comprobante. */
const DIAS_ARCA = 5;
/** Desde cuántos días antes del vencimiento se avisa por el certificado. */
const DIAS_AVISO_CERTIFICADO = 30;
const DIA_MS = 24 * 60 * 60 * 1000;

export type EstadoArca =
  | "activa"
  | "vence-pronto"
  | "vencida"
  | "no-habilitada"
  | "sin-plan";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId, usuarioId } = await getAuthContext({ req });
    if (!sucursalId) {
      return NextResponse.json(
        { error: "Sucursal no especificada" },
        { status: 400 },
      );
    }
    const tenantIdBigInt = BigInt(tenantId);

    // Permisos y acceso a la sucursal releídos de la base (no alcanza con el JWT)
    const autorizacion = await resolverAutorizacionFiscal(prisma, {
      tenantId,
      usuarioId,
      sucursalId,
    });
    const puedeVer =
      autorizacion.accesoSucursal &&
      (autorizacion.esAdministrador ||
        autorizacion.esSuperAdmin ||
        autorizacion.permisos.includes(GET_PERMISSIONS.FACTURACION) ||
        autorizacion.permisos.includes(GET_PERMISSIONS.COMPROBANTES));
    if (!puedeVer) {
      throw createError.forbidden(
        "No tenés permiso para ver el estado de la facturación electrónica",
      );
    }

    const [incluyeAFIP, config] = await Promise.all([
      planIncluyeAFIP(Number(tenantId)),
      prisma.configuracion.findFirst({
        where: { TenantId: tenantIdBigInt, EstaEliminado: false },
        select: {
          AfipHabilitado: true,
          AfipCertificado: true,
          AfipClavePrivada: true,
          AfipEntornoProduccion: true,
          AfipCertificadoVence: true,
        },
        orderBy: { Id: "desc" },
      }),
    ]);

    const configurada = !!(
      config?.AfipHabilitado &&
      config.AfipCertificado &&
      config.AfipClavePrivada
    );
    const vence = config?.AfipCertificadoVence ?? null;
    const diasParaVencer =
      vence !== null ? Math.ceil((vence.getTime() - Date.now()) / DIA_MS) : null;

    let estado: EstadoArca;
    if (!incluyeAFIP) estado = "sin-plan";
    else if (!configurada) estado = "no-habilitada";
    else if (diasParaVencer !== null && diasParaVencer <= 0) estado = "vencida";
    else if (diasParaVencer !== null && diasParaVencer <= DIAS_AVISO_CERTIFICADO)
      estado = "vence-pronto";
    else estado = "activa";

    // Sin facturación electrónica activa no hay nada que emitir
    const emite = estado === "activa" || estado === "vence-pronto";
    let pendientes: number | null = null;
    let rechazadas: number | null = null;
    let porEstado: Record<EstadoVisibleFiscal, number> | null = null;
    if (emite) {
      const base = {
        TenantId: tenantIdBigInt,
        SucursalId: BigInt(sucursalId),
        EstaEliminado: false,
        TipoComprobante: { in: [...TIPOS_COMPROBANTE_FISCAL] },
        Fecha: { gte: rangoDiaArgentina(new Date(), -DIAS_ARCA).desde },
      };
      const comprobantes = await prisma.comprobante.findMany({
        where: base,
        select: {
          FacturaElectronica: {
            select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true },
          },
        },
      });
      porEstado = Object.fromEntries(
        ESTADOS_VISIBLES_FISCALES.map((e) => [e, 0]),
      ) as Record<EstadoVisibleFiscal, number>;
      for (const c of comprobantes) {
        // SOLICITANDO se cuenta como "Procesando": acá no se consulta el lease de la serie
        porEstado[estadoVisibleDe(c.FacturaElectronica)] += 1;
      }
      pendientes = porEstado["No"] + porEstado["Pendiente"];
      rechazadas = porEstado["Rechazada"];
    }

    return NextResponse.json({
      estado,
      produccion: !!config?.AfipEntornoProduccion,
      diasParaVencer: estado === "vence-pronto" ? diasParaVencer : null,
      pendientes,
      rechazadas,
      porEstado,
      dias: DIAS_ARCA,
    });
  } catch (error) {
    return handleError(error);
  }
}
