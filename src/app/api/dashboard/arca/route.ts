/**
 * Facturación electrónica en el Dashboard (sección "Comprobantes"):
 * - estado: sale de la configuración guardada (no consulta a ARCA).
 * - pendientes / rechazadas: facturas, NC y ND de la sucursal activa sin
 *   autorizar o con error, dentro de los últimos 5 días (el rango de fechas
 *   que ARCA todavía acepta). Se emiten o reintentan desde Caja actual.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { rangoDiaArgentina } from "@/lib/utils/rangoFechas";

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
    const { tenantId, sucursalId } = await getAuthContext({ req });
    if (!sucursalId) {
      return NextResponse.json(
        { error: "Sucursal no especificada" },
        { status: 400 },
      );
    }
    const tenantIdBigInt = BigInt(tenantId);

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
    if (emite) {
      const base = {
        TenantId: tenantIdBigInt,
        SucursalId: BigInt(sucursalId),
        EstaEliminado: false,
        TipoComprobante: { in: [...TIPOS_COMPROBANTE_FISCAL] },
        Fecha: { gte: rangoDiaArgentina(new Date(), -DIAS_ARCA).desde },
      };
      [pendientes, rechazadas] = await Promise.all([
        prisma.comprobante.count({
          where: {
            ...base,
            OR: [
              { FacturaElectronica: { is: null } },
              { FacturaElectronica: { is: { Estado: "PENDIENTE" } } },
            ],
          },
        }),
        prisma.comprobante.count({
          where: {
            ...base,
            FacturaElectronica: { is: { Estado: "RECHAZADO" } },
          },
        }),
      ]);
    }

    return NextResponse.json({
      estado,
      produccion: !!config?.AfipEntornoProduccion,
      diasParaVencer: estado === "vence-pronto" ? diasParaVencer : null,
      pendientes,
      rechazadas,
      dias: DIAS_ARCA,
    });
  } catch (error) {
    return handleError(error);
  }
}
