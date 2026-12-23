/**
 * Vista previa de la fecha de entrega (SPEC-PROV-007, D9, R1, R7).
 *
 * GET `?localidadId=&momento=&formaEntrega=`: la fecha que daría `calcularFechaEntrega()`
 * con la configuración del comercio de la sesión, para un pedido de esa localidad que
 * entra en `momento` (ISO; por defecto, ahora). No escribe nada.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  calcularFechaEntrega,
  textoCarrito,
  textoDia,
  type FormaEntrega,
  type PerfilEntrada,
  type ResultadoFechaEntrega,
  type ZonaEntrada,
} from "@/lib/reparto/fechaEntrega";
import {
  fechaArgentina,
  fechaDbAString,
  fechaStringADb,
} from "@/lib/utils/rangoFechas";
import { vistaPreviaQuerySchema } from "@/lib/validations/reparto.schema";

const ZONA_AR = "America/Argentina/Buenos_Aires";

/** Valores cuando el proveedor todavía no tiene perfil (los del esquema). */
const PERFIL_POR_DEFECTO: PerfilEntrada = {
  horarioCorte: null,
  diasPreparacion: 1,
  diasEntregaFueraZona: null,
};

/**
 * Lo que necesita `calcularFechaEntrega()` del comercio: zonas activas con sus localidades,
 * perfil y fechas sin reparto de `ahora` en adelante. Lectura local: la de
 * `datosDeReparto()` (`src/lib/reparto/contexto.ts`, T04) es la misma; unificar después.
 */
async function leerDatos(tenantId: bigint, ahora: Date) {
  const [zonas, perfil, fechas] = await Promise.all([
    prisma.zonaReparto.findMany({
      where: { TenantId: tenantId, EstaEliminado: false },
      select: {
        Id: true,
        Nombre: true,
        DiasReparto: true,
        Localidades: { select: { LocalidadId: true } },
      },
    }),
    prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: {
        HorarioCorte: true,
        DiasPreparacion: true,
        DiasEntregaFueraZona: true,
        DepositoPedidos: { select: { Nombre: true } },
      },
    }),
    prisma.fechaSinReparto.findMany({
      where: { TenantId: tenantId, Fecha: { gte: fechaStringADb(fechaArgentina(ahora)) } },
      select: { Fecha: true },
    }),
  ]);

  const zonasEntrada: ZonaEntrada[] = zonas.map((z) => ({
    id: Number(z.Id),
    nombre: z.Nombre,
    diasReparto: z.DiasReparto,
    localidadIds: z.Localidades.map((l) => Number(l.LocalidadId)),
  }));
  const perfilEntrada: PerfilEntrada = perfil
    ? {
        horarioCorte: perfil.HorarioCorte ?? null,
        diasPreparacion: perfil.DiasPreparacion,
        diasEntregaFueraZona: perfil.DiasEntregaFueraZona ?? null,
      }
    : PERFIL_POR_DEFECTO;

  return {
    zonas: zonasEntrada,
    perfil: perfilEntrada,
    fechasSinReparto: fechas.map((f) => fechaDbAString(f.Fecha)),
    depositoNombre: perfil?.DepositoPedidos.Nombre ?? null,
  };
}

/** "a las 19 h" / "a las 9:30 h": la hora de `momento` en Argentina. */
function textoHora(momento: Date): string {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONA_AR,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(momento);
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minuto = partes.find((p) => p.type === "minute")?.value ?? "00";
  return minuto === "00" ? `a las ${hora} h` : `a las ${hora}:${minuto} h`;
}

/** "hoy a las 19 h" si `momento` es de hoy en Argentina; si no, "el lunes 14/12 a las 10 h". */
function textoMomento(momento: Date, ahora: Date): string {
  const dia = fechaArgentina(momento);
  const cuando = dia === fechaArgentina(ahora) ? "hoy" : `el ${textoDia(dia)}`;
  return `${cuando} ${textoHora(momento)}`;
}

/**
 * Frase de la vista previa (D9): "Un pedido de Quilmes que entra hoy a las 19 h llega el
 * martes 15/12". Cubre también retiro, fuera de zona y sin zonas (D13).
 */
function fraseVistaPrevia(
  r: ResultadoFechaEntrega,
  args: { forma: FormaEntrega; localidad: string | null; momento: string },
): string {
  const pedido =
    args.forma === "RETIRO"
      ? `Un pedido para retirar que entra ${args.momento}`
      : `Un pedido de ${args.localidad ?? "esa localidad"} que entra ${args.momento}`;

  switch (r.tipo) {
    case "ZONA":
      return r.fecha ? `${pedido} llega el ${textoDia(r.fecha)}` : `${pedido} no tiene fecha`;
    case "RETIRO":
      return r.fecha
        ? `${pedido} está listo para retirar desde el ${textoDia(r.fecha)}`
        : `${pedido} no tiene fecha`;
    case "FUERA_DE_ZONA":
      return r.fecha
        ? `${pedido} llega aproximadamente el ${textoDia(r.fecha)} (fuera de tus zonas de reparto)`
        : `${pedido} no tiene fecha`;
    case "SIN_FECHA":
      return r.zonaId !== null
        ? `${pedido} no tiene un día de reparto en los próximos 60 días: la tienda verá "consultá con el proveedor"`
        : `${pedido} está fuera de tus zonas de reparto y no cargaste días fuera de zona: la tienda verá "consultá con el proveedor"`;
    case "SIN_ZONAS":
      return "Cargá al menos una zona para que tus clientes vean la fecha";
  }
}

/**
 * GET → `{ fecha: "AAAA-MM-DD" | null, tipo, zona: { id, nombre } | null, corte, diasReparto,
 * antesDelCorte, texto, frase, localidad: { id, nombre } | null, formaEntrega }`.
 *
 * - `texto`: lo que vería la tienda en el carrito (`textoCarrito`; con retiro, el nombre del
 *   depósito de pedidos); `null` si no se muestra nada (sin zonas).
 * - `frase`: la frase de la vista previa para el proveedor.
 * - `localidadId` es obligatorio con reparto (400) y se ignora con retiro. Una localidad que
 *   no existe en el catálogo es 400.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const query = vistaPreviaQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const ahora = new Date();
    const momento = query.momento ?? ahora;
    const forma: FormaEntrega = query.formaEntrega;

    let localidad: { id: number; nombre: string } | null = null;
    if (forma === "REPARTO" && query.localidadId !== undefined) {
      const fila = await prisma.localidad.findFirst({
        where: { Id: BigInt(query.localidadId), EstaEliminado: false },
        select: { Id: true, Descripcion: true },
      });
      if (!fila) throw createError.validation("La localidad no existe");
      localidad = { id: Number(fila.Id), nombre: fila.Descripcion };
    }

    // Las fechas sin reparto se leen desde el día del momento elegido (R1, R2)
    const datos = await leerDatos(TenantId, momento < ahora ? momento : ahora);

    const resultado = calcularFechaEntrega({
      ahora: momento,
      localidadId: localidad?.id ?? null,
      formaEntrega: forma,
      zonas: datos.zonas,
      perfil: datos.perfil,
      fechasSinReparto: datos.fechasSinReparto,
    });

    return NextResponse.json({
      fecha: resultado.fecha,
      tipo: resultado.tipo,
      zona:
        resultado.zonaId !== null && resultado.zonaNombre !== null
          ? { id: resultado.zonaId, nombre: resultado.zonaNombre }
          : null,
      corte: resultado.corte,
      diasReparto: resultado.diasReparto,
      antesDelCorte: resultado.antesDelCorte,
      texto: textoCarrito(resultado, { sucursalRetiro: datos.depositoNombre ?? undefined }),
      frase: fraseVistaPrevia(resultado, {
        forma,
        localidad: localidad?.nombre ?? null,
        momento: textoMomento(momento, ahora),
      }),
      localidad,
      formaEntrega: forma,
    });
  } catch (error) {
    return handleError(error);
  }
}
