import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import {
  accionEnGrupo,
  borrarEntrada,
  crearEntrada,
  editarEntrada,
  listarPanel,
} from "@/lib/articulosBase/panel";
import {
  FILTROS_BASE,
  crearArticuloBaseSchema,
  editarArticuloBaseSchema,
  grupoArticuloBaseSchema,
  idBase,
} from "@/lib/validations/articuloBase.schema";

/**
 * Base común de artículos, solo superadmin (SPEC-ART-001 T7).
 *
 * - GET: `?q=&filtro=&categoriaId=&page=&limit=`, con los contadores de toda la base.
 * - POST: agrega una. PATCH: edita una (`Id`) o aplica una acción a hasta 100 (`Ids`).
 * - DELETE `?Id=`: la borra con su foto; el código puede volver a entrar.
 */
async function usuarioSuperAdmin(req: NextRequest): Promise<number | null> {
  const { isSuperAdmin, usuarioId } = await getAuthContext({ req });
  return isSuperAdmin ? usuarioId : null;
}

const NO_AUTORIZADO = () => NextResponse.json({ error: "No autorizado" }, { status: 403 });

const consultaSchema = z.object({
  q: z.string().trim().max(100).default(""),
  filtro: z.enum(FILTROS_BASE).optional(),
  categoriaId: idBase.optional(),
});

export async function GET(req: NextRequest) {
  try {
    if ((await usuarioSuperAdmin(req)) === null) return NO_AUTORIZADO();
    const sp = req.nextUrl.searchParams;
    const consulta = consultaSchema.parse({
      q: sp.get("q") ?? undefined,
      filtro: sp.get("filtro") || undefined,
      categoriaId: sp.get("categoriaId") || undefined,
    });
    const pagina = parsePaginationParams(req);
    const { data, total, contadores } = await listarPanel({
      ...consulta,
      skip: pagina.skip!,
      limit: pagina.limit!,
    });
    return NextResponse.json({ ...createPaginationResponse(data, total, pagina), contadores });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const usuarioId = await usuarioSuperAdmin(req);
    if (usuarioId === null) return NO_AUTORIZADO();
    const body = crearArticuloBaseSchema.parse(await req.json().catch(() => ({})));
    return NextResponse.json(await crearEntrada(body, usuarioId), { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const usuarioId = await usuarioSuperAdmin(req);
    if (usuarioId === null) return NO_AUTORIZADO();
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(
      body?.Ids !== undefined
        ? await accionEnGrupo(grupoArticuloBaseSchema.parse(body), usuarioId)
        : await editarEntrada(editarArticuloBaseSchema.parse(body), usuarioId),
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    if ((await usuarioSuperAdmin(req)) === null) return NO_AUTORIZADO();
    await borrarEntrada(idBase.parse(req.nextUrl.searchParams.get("Id") ?? ""));
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleError(error);
  }
}
