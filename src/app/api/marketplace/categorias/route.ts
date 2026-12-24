/**
 * GET /api/marketplace/categorias — categorías comunes habilitadas (SPEC-PROV-011 D8), para el
 * filtro de la tienda al explorar proveedores. Solo lectura, solo tiendas (un proveedor recibe 403).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    await getAuthContext({ req, permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });

    const categorias = await prisma.categoriaMarketplace.findMany({
      where: { EstaEliminado: false },
      orderBy: [{ Orden: "asc" }, { Nombre: "asc" }],
      select: { Id: true, Nombre: true },
    });

    return NextResponse.json({ data: categorias.map((c) => ({ id: Number(c.Id), nombre: c.Nombre })) });
  } catch (error) {
    return handleError(error);
  }
}
