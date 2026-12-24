import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { alcanceComprobantes, whereListado } from "@/lib/comprobantes/listado";
import { seleccionarParaLote } from "@/lib/facturacion/lotes";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { MAX_COMPROBANTES_POR_LOTE, previaLoteSchema } from "@/lib/validations/loteFiscal.schema";

/**
 * POST /api/facturacion/lotes/previa (`comprobantes:get`; para autorizar, `comprobantes:set`)
 *
 * Pre-resumen de un lote antes de confirmarlo: cuántos entran, cuáles no y por qué. No guarda
 * nada ni llama a ARCA. Usa la misma selección que crea el lote, que se recalcula al confirmar.
 * Con `filtros` toma todos los del listado, hasta el tope de un lote, y devuelve sus ids.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    const datos = previaLoteSchema.parse(await req.json().catch(() => ({})));
    if (datos.accion === "autorizar") {
      await getAuthContext({ req, permission: SET_PERMISSIONS.COMPROBANTES });
    }

    let ids = (datos.comprobantesIds ?? []).map((id) => BigInt(id));
    if (datos.filtros) {
      const [alcance, arcaActiva] = await Promise.all([
        alcanceComprobantes(prisma, { tenantId, usuarioId, isAdministrador, isSuperAdmin }),
        isFacturacionElectronicaHabilitada(BigInt(tenantId)),
      ]);
      const filas = await prisma.comprobante.findMany({
        where: whereListado(alcance, datos.filtros, { arcaActiva, ahora: new Date() }),
        select: { Id: true },
        orderBy: { Id: "asc" },
        take: MAX_COMPROBANTES_POR_LOTE + 1,
      });
      if (filas.length > MAX_COMPROBANTES_POR_LOTE) {
        throw createError.validation(
          `El filtro tiene más de ${MAX_COMPROBANTES_POR_LOTE} comprobantes: achicalo para seguir`,
        );
      }
      ids = filas.map((f) => f.Id);
    }

    const seleccion = await seleccionarParaLote({
      accion: datos.accion,
      tenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
      comprobantesIds: ids,
      fecha: datos.fecha || null,
      tipoComprobante: typeof datos.tipoComprobante === "number" ? datos.tipoComprobante : null,
    });

    return NextResponse.json({
      accion: datos.accion,
      comprobantesIds: seleccion.ids.map(Number),
      total: seleccion.ids.length,
      elegibles: seleccion.elegibles.length,
      /** Entrarían eligiendo una fecha nueva (ya están contados en `excluidos`). */
      fueraDePlazo: seleccion.excluidos.filter((e) => e.fueraDePlazo).length,
      excluidos: seleccion.excluidos.map((e) => ({
        comprobanteId: Number(e.comprobanteId),
        motivo: e.motivo,
      })),
      noEncontrados: seleccion.noEncontrados.length,
    });
  } catch (error) {
    return handleError(error);
  }
}
