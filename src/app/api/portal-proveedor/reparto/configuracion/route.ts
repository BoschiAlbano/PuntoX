/**
 * Configuración de reparto del proveedor (SPEC-PROV-007, D2, D13, §5.2, R7).
 *
 * - GET: horario de corte, días de preparación, días fuera de zona y fechas sin reparto
 *   (de hoy en adelante, hora Argentina).
 * - PUT: guarda esos campos y reemplaza la lista de fechas sin reparto futuras. Las
 *   fechas pasadas no se tocan.
 *
 * El comercio sale siempre de la sesión. La configuración vive en `PerfilProveedor`:
 * sin perfil, el GET devuelve los valores por defecto y el PUT responde 409.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  fechaArgentina,
  fechaDbAString,
  fechaStringADb,
} from "@/lib/utils/rangoFechas";
import { configuracionRepartoSchema } from "@/lib/validations/reparto.schema";

/** Valores cuando el proveedor todavía no tiene perfil (los del esquema). */
const POR_DEFECTO = {
  horarioCorte: null,
  diasPreparacion: 1,
  diasEntregaFueraZona: null,
} as const;

/**
 * Configuración de reparto:
 * `{ horarioCorte: "HH:mm" | null, diasPreparacion, diasEntregaFueraZona: number | null,
 * fechasSinReparto: [{ fecha: "AAAA-MM-DD", motivo: string | null }], hayZonas, tienePerfil }`.
 * `hayZonas` (zonas activas) sirve para el aviso de D13: "Cargá al menos una zona…".
 */
async function leerConfiguracion(tenantId: bigint) {
  const hoy = fechaStringADb(fechaArgentina(new Date()));

  const [perfil, fechas, zonas] = await Promise.all([
    prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: { HorarioCorte: true, DiasPreparacion: true, DiasEntregaFueraZona: true },
    }),
    prisma.fechaSinReparto.findMany({
      where: { TenantId: tenantId, Fecha: { gte: hoy } },
      orderBy: { Fecha: "asc" },
      select: { Fecha: true, Motivo: true },
    }),
    prisma.zonaReparto.count({ where: { TenantId: tenantId, EstaEliminado: false } }),
  ]);

  return {
    horarioCorte: perfil ? (perfil.HorarioCorte ?? null) : POR_DEFECTO.horarioCorte,
    diasPreparacion: perfil ? perfil.DiasPreparacion : POR_DEFECTO.diasPreparacion,
    diasEntregaFueraZona: perfil
      ? (perfil.DiasEntregaFueraZona ?? null)
      : POR_DEFECTO.diasEntregaFueraZona,
    fechasSinReparto: fechas.map((f) => ({
      fecha: fechaDbAString(f.Fecha),
      motivo: f.Motivo ?? null,
    })),
    hayZonas: zonas > 0,
    tienePerfil: perfil !== null,
  };
}

/** GET → la configuración (ver `leerConfiguracion`). */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    return NextResponse.json(await leerConfiguracion(BigInt(tenantId)));
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PUT `{ horarioCorte: "HH:mm" | null, diasPreparacion: 0..30,
 * diasEntregaFueraZona: null | 0..60 (0 = en el día), fechasSinReparto: [{ fecha, motivo? }] }` → la
 * configuración guardada. Reemplaza las fechas de hoy en adelante; las que vengan en el
 * pasado se ignoran (no se pueden agendar ni se borran las que ya están). Fechas repetidas:
 * 400. Sin perfil comercial: 409.
 */
export async function PUT(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const input = configuracionRepartoSchema.parse(await req.json().catch(() => null));
    const hoyTexto = fechaArgentina(new Date());
    const hoy = fechaStringADb(hoyTexto);
    // "AAAA-MM-DD" ordena como texto
    const futuras = input.fechasSinReparto.filter((f) => f.fecha >= hoyTexto);

    await prisma.$transaction(async (tx) => {
      const perfil = await tx.perfilProveedor.findUnique({
        where: { TenantId },
        select: { TenantId: true },
      });
      if (!perfil) throw createError.conflict("Completá primero tu perfil comercial");

      await tx.perfilProveedor.update({
        where: { TenantId },
        data: {
          HorarioCorte: input.horarioCorte,
          DiasPreparacion: input.diasPreparacion,
          DiasEntregaFueraZona: input.diasEntregaFueraZona,
        },
      });
      await tx.fechaSinReparto.deleteMany({ where: { TenantId, Fecha: { gte: hoy } } });
      if (futuras.length > 0) {
        await tx.fechaSinReparto.createMany({
          data: futuras.map((f) => ({
            TenantId,
            Fecha: fechaStringADb(f.fecha),
            Motivo: f.motivo,
          })),
        });
      }
    });

    return NextResponse.json(await leerConfiguracion(TenantId));
  } catch (error) {
    // Dos guardados a la vez chocan en el índice [TenantId, Fecha]
    if ((error as { code?: unknown } | null)?.code === "P2002") {
      return handleError(
        createError.conflict(
          "Otra persona está guardando la configuración; recargá y probá de nuevo",
        ),
      );
    }
    return handleError(error);
  }
}
