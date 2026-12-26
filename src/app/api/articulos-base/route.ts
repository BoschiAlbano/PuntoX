import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { buscarPorCodigo, buscarPorTexto, MIN_LETRAS } from "@/lib/articulosBase/busqueda";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";

const MAX_CARACTERES = 100;

/**
 * GET /api/articulos-base?codigoBarra= | ?q=
 * Busca en la base común de artículos para copiar uno (SPEC-ART-001). Pide `productos:set`: solo
 * sirve para crear artículos.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS,
    });

    const codigoBarra = req.nextUrl.searchParams.get("codigoBarra")?.trim() ?? "";
    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (!codigoBarra === !q) {
      throw createError.validation("Buscá por código de barras o por nombre");
    }
    if (codigoBarra.length > MAX_CARACTERES || q.length > MAX_CARACTERES) {
      throw createError.validation(`La búsqueda no puede superar los ${MAX_CARACTERES} caracteres`);
    }
    if (q && normalizarTexto(q).replaceAll(" ", "").length < MIN_LETRAS) {
      throw createError.validation(`Escribí al menos ${MIN_LETRAS} letras`);
    }

    await assertDentroDelLimite(LIMITES_API.articulosBaseUsuario, String(usuarioId), "Demasiadas búsquedas");

    return NextResponse.json(
      codigoBarra
        ? await buscarPorCodigo(tenantId, codigoBarra)
        : { data: await buscarPorTexto(tenantId, q) },
    );
  } catch (error) {
    return handleError(error);
  }
}
