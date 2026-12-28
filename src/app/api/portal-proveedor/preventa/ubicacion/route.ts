/**
 * Ubicación de los clientes (SPEC-CALLE-001 D9); no guarda nada.
 *
 * GET → `{ centro: { latitud, longitud } | null }`: dónde abrir el mapa de un cliente sin
 * ubicación, el centro de la localidad del proveedor.
 *
 * POST `{ link }` (Google Maps) o `{ direccion, localidadId }` (Georef) →
 * `{ opciones: [{ etiqueta, latitud, longitud }] }`. Sin resultados, `opciones` vacío.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { buscarDireccion, centroDeLocalidad } from "@/lib/preventa/georef";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { ubicacionDeLink } from "@/lib/preventa/ubicacion";
import { ubicacionSchema } from "@/lib/validations/preventa.schema";

const MENSAJES_LINK = {
  NO_ES_GOOGLE: "El link tiene que ser de Google Maps",
  SIN_COORDENADAS: "El link no trae una ubicación: abrí el lugar en Google Maps y copiá el link de Compartir",
  SIN_RESPUESTA: "Google Maps no respondió: probá de nuevo o marcá el punto en el mapa",
} as const;

const SELECT_LOCALIDAD = {
  select: {
    Descripcion: true,
    Departamento: { select: { Descripcion: true, Provincia: { select: { Descripcion: true } } } },
  },
} as const;

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const TenantId = BigInt(tenantId);
    const [configuracion, perfil] = await Promise.all([
      prisma.configuracion.findFirst({
        where: { TenantId },
        select: { Localidad: SELECT_LOCALIDAD },
      }),
      prisma.perfilProveedor.findUnique({
        where: { TenantId },
        select: { DepositoPedidos: { select: { Localidad: SELECT_LOCALIDAD } } },
      }),
    ]);
    const localidad = configuracion?.Localidad ?? perfil?.DepositoPedidos.Localidad;
    const centro = localidad
      ? await centroDeLocalidad({
          localidad: localidad.Descripcion,
          departamento: localidad.Departamento.Descripcion,
          provincia: localidad.Departamento.Provincia.Descripcion,
        })
      : null;
    return NextResponse.json({ centro });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const input = ubicacionSchema.parse(await req.json().catch(() => null));

    if ("link" in input) {
      const r = await ubicacionDeLink(input.link);
      if (!r.ok) throw createError.validation(MENSAJES_LINK[r.motivo]);
      return NextResponse.json({ opciones: [{ etiqueta: "Google Maps", ...r.coordenadas }] });
    }

    const localidad = await prisma.localidad.findUnique({
      where: { Id: BigInt(input.localidadId) },
      select: {
        Descripcion: true,
        Departamento: { select: { Provincia: { select: { Descripcion: true } } } },
      },
    });
    if (!localidad) throw createError.validation("La localidad no existe");
    const opciones = await buscarDireccion({
      direccion: input.direccion,
      localidad: localidad.Descripcion,
      provincia: localidad.Departamento.Provincia.Descripcion,
    });
    if (opciones === null) {
      throw createError.validation(
        "El buscador de direcciones no respondió: probá más tarde, pegá un link o marcá el punto en el mapa",
      );
    }
    return NextResponse.json({ opciones });
  } catch (error) {
    return handleError(error);
  }
}
