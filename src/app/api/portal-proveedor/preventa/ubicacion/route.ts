/**
 * Propone la ubicación de un cliente (SPEC-CALLE-001 D9); no guarda nada.
 *
 * POST `{ link }` (Google Maps) o `{ direccion, localidadId }` (Georef) →
 * `{ opciones: [{ etiqueta, latitud, longitud }] }`. Sin resultados, `opciones` vacío.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { buscarDireccion } from "@/lib/preventa/georef";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { ubicacionDeLink } from "@/lib/preventa/ubicacion";
import { ubicacionSchema } from "@/lib/validations/preventa.schema";

const MENSAJES_LINK = {
  NO_ES_GOOGLE: "El link tiene que ser de Google Maps",
  SIN_COORDENADAS: "El link no trae una ubicación: abrí el lugar en Google Maps y copiá el link de Compartir",
  SIN_RESPUESTA: "Google Maps no respondió: probá de nuevo o marcá el punto en el mapa",
} as const;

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
