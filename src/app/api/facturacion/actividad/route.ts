import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { alcanceComprobantes, whereAlcance } from "@/lib/comprobantes/listado";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const COMPROBANTE = {
  select: { Id: true, Numero: true, TipoComprobante: true, Sucursal: { select: { Nombre: true } } },
} as const;

/**
 * GET /api/facturacion/actividad (`comprobantes:get`)
 *
 * Últimas acciones fiscales individuales de las sucursales del usuario, de la más nueva a la
 * más vieja. Una verificación va con `esConsulta: true`: no es un intento de emisión. Los
 * intentos y consultas de un lote no se repiten acá: están en el lote. Sin payload, evidencia ni XML.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    const { limit } = querySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    const alcance = await alcanceComprobantes(prisma, {
      tenantId,
      usuarioId,
      isAdministrador,
      isSuperAdmin,
    });
    const comprobante = { is: whereAlcance(alcance) };
    const TenantId = alcance.tenantId;

    // Las `limit` más nuevas de cada tabla alcanzan para las `limit` más nuevas del total
    const [intentos, verificaciones] = await Promise.all([
      prisma.intentoFacturaElectronica.findMany({
        where: { TenantId, LoteId: null, Comprobante: comprobante },
        orderBy: [{ CreatedAt: "desc" }, { Id: "desc" }],
        take: limit,
        select: {
          Id: true,
          TipoAccion: true,
          EstadoIntento: true,
          Mensaje: true,
          CreatedAt: true,
          Usuario: { select: { Nombre: true } },
          Comprobante: COMPROBANTE,
        },
      }),
      prisma.eventoIntentoFiscal.findMany({
        where: { TenantId, LoteId: null, Tipo: "VERIFICACION", Intento: { is: { Comprobante: comprobante } } },
        orderBy: [{ CreatedAt: "desc" }, { Id: "desc" }],
        take: limit,
        select: {
          Id: true,
          Resultado: true,
          Mensaje: true,
          CreatedAt: true,
          Usuario: { select: { Nombre: true } },
          Intento: { select: { Comprobante: COMPROBANTE } },
        },
      }),
    ]);

    const deComprobante = (c: (typeof intentos)[number]["Comprobante"]) => ({
      id: Number(c.Id),
      numero: c.Numero,
      tipoComprobante: c.TipoComprobante,
      sucursal: c.Sucursal?.Nombre ?? null,
    });

    const data = [
      ...intentos.map((i) => {
        // Recuperar y resolver son acciones hechas: su estado de intento no es un resultado
        const esAccion = i.TipoAccion === "RECUPERACION" || i.TipoAccion === "RESOLUCION_SUPERVISADA";
        return {
          id: `intento-${i.Id}`,
          accion: i.TipoAccion as string,
          esConsulta: false,
          resultado: esAccion ? null : (i.EstadoIntento as string | null),
          mensaje: i.Mensaje,
          usuario: i.Usuario?.Nombre ?? null,
          fecha: i.CreatedAt.toISOString(),
          comprobante: deComprobante(i.Comprobante),
        };
      }),
      ...verificaciones.map((v) => ({
        id: `evento-${v.Id}`,
        accion: "VERIFICACION",
        esConsulta: true,
        resultado: v.Resultado,
        mensaje: v.Mensaje,
        usuario: v.Usuario?.Nombre ?? null,
        fecha: v.CreatedAt.toISOString(),
        comprobante: deComprobante(v.Intento.Comprobante),
      })),
    ]
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .slice(0, limit);

    return NextResponse.json({ data });
  } catch (error) {
    return handleError(error);
  }
}
