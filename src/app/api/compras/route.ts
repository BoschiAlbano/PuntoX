import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { respuestaDeErrorTexto } from "@/lib/errors/respuestaTexto";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { createCompraSchema } from "@/lib/validations/compra.schema";
import { crearCompra } from "@/lib/compras/crearCompra";

// POST: Registrar una compra
export async function POST(req: NextRequest) {
  try {
    const { tenantId, user, sucursalId: ctxSucursalId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPRAS,
    });

    const usuario = await prisma.usuario.findFirst({
      where: { AuthUserId: user.id, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: {
          where: { EsDefault: true },
          select: { SucursalId: true },
          take: 1,
        },
      },
    });

    if (!usuario)
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );

    // La sucursal activa viene del header (ya validada); sin header, la por defecto
    const sucursalId = ctxSucursalId
      ? BigInt(ctxSucursalId)
      : usuario.Sucursales[0]?.SucursalId;
    if (!sucursalId)
      return NextResponse.json(
        { error: "Sucursal no encontrada" },
        { status: 400 },
      );

    const body = await req.json();
    const parsed = createCompraSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 },
      );
    }

    const resultado = await crearCompra({
      tenantId,
      usuarioId: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      sucursalId,
      datos: parsed.data,
    });

    return NextResponse.json(
      {
        comprobante: {
          id: Number(resultado.Id),
          numero: resultado.Numero,
          total: Number(resultado.Total),
          fecha: resultado.Fecha.toISOString(),
        },
        message: "Compra registrada con éxito",
      },
      { status: 201 },
    );
  } catch (error) {
    return respuestaDeErrorTexto(error);
  }
}
