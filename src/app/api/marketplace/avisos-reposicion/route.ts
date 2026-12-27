/**
 * /api/marketplace/avisos-reposicion — "Avisame cuando haya" (SPEC-PROV-012, D10).
 *
 * - GET: `{ publicacionIds }` con los avisos pendientes de la tienda.
 * - POST `{ publicacionId }`: pide el aviso. 404 si la tienda no ve esa publicación y 409 si ya
 *   tiene stock; las dos cosas las decide el catálogo. No hace falta seguir al proveedor.
 * - DELETE `?publicacionId=`: lo quita, aunque ya no vea la publicación.
 *
 * Repetir POST o DELETE no falla. La tarea diaria avisa y borra el pedido.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { avisoReposicionSchema } from "@/lib/validations/avisosReposicion.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const avisos = await prisma.avisoReposicion.findMany({
      where: { TiendaTenantId: BigInt(tenantId) },
      orderBy: { Id: "asc" },
      select: { PublicacionId: true },
    });
    return NextResponse.json({ publicacionIds: avisos.map((a) => Number(a.PublicacionId)) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { publicacionId } = avisoReposicionSchema.parse(await req.json().catch(() => null));

    // Solo ubica al proveedor y al artículo; si la puede ver y si hay stock lo dice el catálogo
    const publicacion = await prisma.publicacionArticulo.findUnique({
      where: { Id: BigInt(publicacionId) },
      select: { TenantId: true, ArticuloId: true },
    });
    const catalogo = publicacion
      ? await armarCatalogoGeneral(prisma, {
          tiendaTenantId: tenantId,
          filtros: {
            proveedorId: Number(publicacion.TenantId),
            articuloIds: [publicacion.ArticuloId],
          },
          limit: 1,
        })
      : null;
    const item = catalogo?.data.find((i) => i.publicacionId === publicacionId);
    if (!item) throw createError.notFound("No encontramos este producto");
    if (item.stock.tipo !== "SIN_STOCK") throw createError.conflict("Este producto ya tiene stock");

    await prisma.avisoReposicion.createMany({
      data: [{ TiendaTenantId: BigInt(tenantId), PublicacionId: BigInt(publicacionId) }],
      skipDuplicates: true,
    });
    return NextResponse.json({ publicacionId, pedido: true });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { publicacionId } = avisoReposicionSchema.parse({
      publicacionId: req.nextUrl.searchParams.get("publicacionId"),
    });
    await prisma.avisoReposicion.deleteMany({
      where: { TiendaTenantId: BigInt(tenantId), PublicacionId: BigInt(publicacionId) },
    });
    return NextResponse.json({ publicacionId, pedido: false });
  } catch (error) {
    return handleError(error);
  }
}
