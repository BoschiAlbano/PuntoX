import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { leerMedioPorDefecto, mediosHabilitados } from "@/lib/pagos/medios";

/**
 * GET: lo que necesita una pantalla para registrar un pago (SPEC-PAGO-001 PD6).
 * Alcanza con la sesión: quien cobra, compra o carga gastos puede no tener acceso
 * a Configuración. No trae importes ni datos sensibles.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req });
    const activas = { TenantId: BigInt(tenantId), EstaEliminado: false };
    const [config, tarjetas, plataformas] = await Promise.all([
      prisma.configuracion.findFirst({
        where: activas,
        orderBy: { Id: "desc" },
        select: {
          MediosPagoHabilitados: true,
          TipoFormaPagoPorDefectoVenta: true,
          TipoFormaPagoPorDefectoCompra: true,
        },
      }),
      prisma.tarjeta.findMany({
        where: activas,
        orderBy: { Descripcion: "asc" },
        select: { Id: true, Descripcion: true },
      }),
      prisma.plataformaPago.findMany({
        where: activas,
        orderBy: { Nombre: "asc" },
        select: { Id: true, Nombre: true },
      }),
    ]);

    return NextResponse.json({
      habilitados: mediosHabilitados(config?.MediosPagoHabilitados),
      porDefecto: {
        venta: leerMedioPorDefecto(config?.TipoFormaPagoPorDefectoVenta),
        compra: leerMedioPorDefecto(config?.TipoFormaPagoPorDefectoCompra),
      },
      tarjetas: tarjetas.map((t) => ({ id: Number(t.Id), nombre: t.Descripcion })),
      plataformas: plataformas.map((p) => ({ id: Number(p.Id), nombre: p.Nombre })),
    });
  } catch (error) {
    return handleError(error);
  }
}
