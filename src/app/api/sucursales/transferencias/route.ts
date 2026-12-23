/**
 * /api/sucursales/transferencias (SPEC-STOCK-001, §5.2).
 *
 * GET  `transferencias:get`: listado paginado de las que salen de la sucursal activa o ya le
 *      enviaron (`q`, `estado`, `direccion`, `conDiferencias`; `todas=true` solo administrador).
 *      `?Id=` devuelve una, con sus renglones y el stock de las dos sucursales.
 * POST `transferencias:set`: crea el borrador con la sucursal activa como origen.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { parsePaginationParams } from "@/lib/pagination";
import { crearTransferencia, MENSAJE_NO_ENCONTRADA } from "@/lib/stock/transferencias";
import { detalleTransferencia, listarTransferencias } from "@/lib/stock/transferenciasConsultas";
import { exigirSucursalActiva } from "@/lib/sucursal/sucursalActiva";
import { crearTransferenciaSchema } from "@/lib/validations/transferenciaStock.schema";

const ESTADOS = ["BORRADOR", "ENVIADA", "RECIBIDA", "ANULADA"] as const;

const filtrosSchema = z.object({
  estado: z
    .string()
    .optional()
    .transform((v) => v?.split(",").filter(Boolean) ?? [])
    .pipe(z.array(z.enum(ESTADOS, "Estado inválido"))),
  direccion: z.enum(["ENVIADAS", "RECIBIDAS"], "Dirección inválida").optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.TRANSFERENCIAS,
    });
    const params = req.nextUrl.searchParams;
    const esAdministrador = isAdministrador || isSuperAdmin;

    const todas = params.get("todas") === "true";
    if (todas && !esAdministrador) {
      throw createError.forbidden("Solo el administrador puede ver las transferencias de todas las sucursales");
    }
    if (!todas) exigirSucursalActiva(sucursalId);

    const id = params.get("Id");
    if (id !== null) {
      if (!/^\d{1,18}$/.test(id)) throw createError.notFound(MENSAJE_NO_ENCONTRADA);
      const data = await detalleTransferencia(prisma, {
        tenantId,
        id: BigInt(id),
        alcance: todas ? { todas: true } : { sucursalIds: [sucursalId] },
      });
      return NextResponse.json({ data });
    }

    const filtros = filtrosSchema.parse({
      estado: params.get("estado") || undefined,
      direccion: params.get("direccion") || undefined,
    });
    const { page = 1, limit = 20 } = parsePaginationParams(req);
    return NextResponse.json(
      await listarTransferencias(prisma, {
        tenantId,
        sucursalId,
        todas,
        q: params.get("q") ?? undefined,
        estados: filtros.estado,
        direccion: todas ? undefined : filtros.direccion,
        conDiferencias: params.get("conDiferencias") === "true",
        page,
        limit,
      }),
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.TRANSFERENCIAS,
    });
    exigirSucursalActiva(sucursalId);
    const datos = crearTransferenciaSchema.parse(await req.json());
    const data = await crearTransferencia({ tenantId, usuarioId, sucursalId }, datos);
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
