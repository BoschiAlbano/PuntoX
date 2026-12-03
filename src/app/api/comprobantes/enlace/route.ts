/**
 * Link público de un comprobante (SPEC-COMP-002, §5.2).
 * El comercio y el usuario salen siempre de la sesión (R1), nunca del body.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import {
  anularEnlace,
  crearOReutilizarEnlace,
  obtenerEnlaceVigente,
} from "@/lib/comprobantes/enlaces";
import { enlaceComprobanteSchema } from "@/lib/validations/enlace.schema";
import { handleError } from "@/lib/errors/handler";

/** Ruta pública relativa del link. */
const rutaDelToken = (token: string) => `/c/${token}`;

/** Lee `?comprobanteId=` de la URL y lo valida (400 si no sirve). */
function comprobanteIdDeLaQuery(req: NextRequest): bigint {
  const { comprobanteId } = enlaceComprobanteSchema.parse({
    comprobanteId: req.nextUrl.searchParams.get("comprobanteId"),
  });
  return BigInt(comprobanteId);
}

/** Link vigente del comprobante, o `{ enlace: null }` si no hay. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.VENTAS,
    });
    const comprobanteId = comprobanteIdDeLaQuery(req);

    const enlace = await obtenerEnlaceVigente(comprobanteId, BigInt(tenantId));
    if (!enlace) return NextResponse.json({ enlace: null }, { status: 200 });

    return NextResponse.json(
      {
        enlace: {
          token: enlace.Token,
          ruta: rutaDelToken(enlace.Token),
          fechaCreacion: enlace.FechaCreacion,
          accesos: enlace.Accesos,
          ultimoAcceso: enlace.UltimoAcceso,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/** Crea el link del comprobante o devuelve el vigente (201 si se creó, 200 si no). */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VENTAS,
    });

    const body = await req.json().catch(() => ({}));
    const { comprobanteId } = enlaceComprobanteSchema.parse(body);

    const { token, creado } = await crearOReutilizarEnlace(
      BigInt(comprobanteId),
      BigInt(tenantId),
      BigInt(usuarioId),
    );

    return NextResponse.json(
      { token, ruta: rutaDelToken(token) },
      { status: creado ? 201 : 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/** Anula el link vigente del comprobante: deja de funcionar. */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VENTAS,
    });
    const comprobanteId = comprobanteIdDeLaQuery(req);

    await anularEnlace(comprobanteId, BigInt(tenantId), BigInt(usuarioId));

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
