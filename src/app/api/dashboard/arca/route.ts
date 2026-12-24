/**
 * Facturación electrónica en el Dashboard (sección "Comprobantes"):
 * - estado: sale de la configuración guardada (no consulta a ARCA).
 * - porEstado: comprobantes de la sucursal activa, sin límite de días, contados por
 *   estado visible (los 8 de SPEC-FISC-003 §8.1) igual que en el listado de
 *   comprobantes (SPEC-FISC-004 §8.2). Los rechazos sintéticos históricos NO cuentan
 *   como "Rechazada" y una solicitud abandonada cuenta como "Por verificar".
 * - pendientes / rechazadas: se conservan por compatibilidad (`pendientes` =
 *   "No" + "Pendiente"; `rechazadas` = "Rechazada").
 *
 * Permiso (SPEC-FISC-003 T10): `facturacion:get` o `comprobantes:get` sobre la
 * sucursal activa, releídos de la base; ADMINISTRADOR y SUPERADMIN, todo.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { createError } from "@/lib/errors/types";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { contarPorEstado, whereAlcance } from "@/lib/comprobantes/listado";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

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
      // Mismo filtro y misma cuenta que el listado: los números tienen que coincidir
      porEstado = await contarPorEstado(
        prisma,
        whereAlcance({
          tenantId: tenantIdBigInt,
          sucursales: [BigInt(sucursalId)],
          incluyeSinSucursal: false,
        }),
        { arcaActiva: true, ahora: new Date() },
      );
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
    });
  } catch (error) {
    return handleError(error);
  }
}
