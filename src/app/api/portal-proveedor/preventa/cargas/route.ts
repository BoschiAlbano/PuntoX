/**
 * Cargas de los preventistas (SPEC-CALLE-002 D16, D17, R12), con la sucursal activa en el depósito.
 *
 * - GET: `?estado=&preventistaId=&page=&limit=`, o `?Id=` con sus entregas.
 * - POST `{ clave, preventistaUsuarioId, renglones }`: la salida, o suma a la que está abierta.
 * - PATCH `{ id, accion: "VUELTA", renglones, observacion?, confirmarDeMas? }`: la vuelta;
 *   `{ id, accion: "DESHACER_ENTREGA", pedidoId }` (D19).
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  listarCargas,
  obtenerCarga,
  registrarSalida,
  registrarVuelta,
  type Oficina,
} from "@/lib/calle/cargaPreventista";
import { deshacerEntrega } from "@/lib/calle/entrega";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import {
  cambiarCargaSchema,
  listarCargasSchema,
  salidaCargaSchema,
} from "@/lib/validations/preventa.schema";

type Sesion = Awaited<ReturnType<typeof getAuthContext>>;

async function oficina({ tenantId, usuarioId, sucursalId }: Sesion): Promise<Oficina> {
  await exigirModuloPreventa(tenantId);
  return {
    tenantId: BigInt(tenantId),
    usuarioId: BigInt(usuarioId),
    sucursalId: sucursalId ? BigInt(sucursalId) : null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const query = listarCargasSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    if (query.Id !== undefined) {
      return NextResponse.json(await obtenerCarga(BigInt(tenantId), query.Id));
    }
    const { total, filas } = await listarCargas(BigInt(tenantId), query);
    return NextResponse.json(createPaginationResponse(filas, total, query));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const sesion = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    const o = await oficina(sesion);
    const input = salidaCargaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await registrarSalida(o, input), { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sesion = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    const o = await oficina(sesion);
    const input = cambiarCargaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      input.accion === "VUELTA" ? await registrarVuelta(o, input) : await deshacerEntrega(o, input),
    );
  } catch (error) {
    return handleError(error);
  }
}
