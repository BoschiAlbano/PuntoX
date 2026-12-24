import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { resolverPoliticaEfectiva } from "@/lib/facturacion/politicaAutorizacion";
import { politicaAutorizacionSchema } from "@/lib/validations/politicaAutorizacion.schema";

const SELECT_POLITICA = { PoliticaAutorizacion: true, SolicitarArcaAlConfirmar: true } as const;

async function leerPolitica(tenantId: bigint) {
  const [config, sucursales] = await Promise.all([
    prisma.configuracion.findFirst({
      where: { TenantId: tenantId, EstaEliminado: false },
      select: SELECT_POLITICA,
      orderBy: { Id: "desc" },
    }),
    prisma.sucursal.findMany({
      where: { TenantId: tenantId, EstaEliminado: false, EstaActiva: true },
      select: { Id: true, Nombre: true, ...SELECT_POLITICA },
      orderBy: { Nombre: "asc" },
    }),
  ]);
  const { modalidad, solicitarAlConfirmar } = resolverPoliticaEfectiva(null, config);
  return {
    comercio: { modalidad, solicitarAlConfirmar },
    sucursales: sucursales.map((s) => {
      const efectiva = resolverPoliticaEfectiva(s, config);
      return {
        sucursalId: Number(s.Id),
        nombre: s.Nombre,
        propia: efectiva.heredada
          ? null
          : {
              modalidad: efectiva.modalidad,
              solicitarAlConfirmar: efectiva.solicitarAlConfirmar,
            },
      };
    }),
  };
}

/** GET (`configuracion:get`): política de autorización en ARCA del comercio y sus sucursales. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CONFIGURACION,
    });
    return NextResponse.json({ politica: await leerPolitica(BigInt(tenantId)) });
  } catch (error) {
    return handleError(error);
  }
}

/** PUT (`configuracion:set`): guarda todo junto o nada. */
export async function PUT(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const tenantId = BigInt(ctx.tenantId);
    const { comercio, sucursales } = politicaAutorizacionSchema.parse(await req.json());

    await prisma.$transaction(async (tx) => {
      const config = await tx.configuracion.findFirst({
        where: { TenantId: tenantId, EstaEliminado: false },
        select: { Id: true },
        orderBy: { Id: "desc" },
      });
      if (!config) {
        throw createError.notFound(
          "Configuración no encontrada. Debe crear la configuración primero.",
        );
      }
      await tx.configuracion.update({
        where: { Id: config.Id, TenantId: tenantId },
        data: {
          PoliticaAutorizacion: comercio.modalidad,
          SolicitarArcaAlConfirmar: comercio.solicitarAlConfirmar,
        },
        select: { Id: true },
      });
      for (const s of sucursales) {
        const { count } = await tx.sucursal.updateMany({
          where: { Id: BigInt(s.sucursalId), TenantId: tenantId, EstaEliminado: false },
          data: {
            PoliticaAutorizacion: s.propia?.modalidad ?? null,
            SolicitarArcaAlConfirmar: s.propia?.solicitarAlConfirmar ?? null,
          },
        });
        if (count !== 1) throw createError.validation("Sucursal inválida para este comercio");
      }
    });

    return NextResponse.json({ politica: await leerPolitica(tenantId) });
  } catch (error) {
    return handleError(error);
  }
}
