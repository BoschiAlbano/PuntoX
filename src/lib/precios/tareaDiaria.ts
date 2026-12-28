/**
 * Tarea diaria de cambios de precio programados (SPEC-PREC-001: D5, R2 a R4, PD6, Q10).
 *
 * Aplica los de hoy y los atrasados, por fecha y número. Si uno falla o queda a medias, los
 * siguientes del mismo comercio esperan a la próxima corrida; los demás comercios siguen.
 * Correrla dos veces no repite nada.
 */
import prisma from "@/DB/prisma";
import { AppErrorClass } from "@/lib/errors/types";
import { notificarComercios } from "@/lib/notificaciones/notificar";
import { fechaArgentina, fechaStringADb } from "@/lib/utils/rangoFechas";
import { aplicarCambio, type ResultadoAplicarCambio } from "./aplicar";

/** No empieza nada nuevo pasado este tiempo; la función de Vercel corta a los 60 s. */
export const MS_TAREA = 45_000;

export interface ResultadoTareaPrecios {
  aplicados: number;
  /** Se cortaron entre lotes: sigue la próxima corrida. */
  incompletos: number;
  errores: number;
  /** No se empezaron: faltó tiempo o esperan a uno anterior del mismo comercio. */
  pendientes: number;
}

export async function aplicarCambiosProgramados(
  ahora: Date = new Date(),
): Promise<ResultadoTareaPrecios> {
  const hasta = new Date(Date.now() + MS_TAREA);
  const r: ResultadoTareaPrecios = { aplicados: 0, incompletos: 0, errores: 0, pendientes: 0 };

  const cambios = await prisma.cambioPrecio.findMany({
    where: {
      Estado: "PROGRAMADO",
      VigenteDesde: { lte: fechaStringADb(fechaArgentina(ahora)) },
    },
    orderBy: [{ VigenteDesde: "asc" }, { Numero: "asc" }, { Id: "asc" }],
    select: { Id: true, TenantId: true },
  });

  const frenados = new Set<bigint>();
  for (const { Id, TenantId } of cambios) {
    if (frenados.has(TenantId) || Date.now() >= hasta.getTime()) {
      r.pendientes++;
      continue;
    }
    try {
      const resultado = await aplicarCambio({ tenantId: TenantId, cambioId: Id, hasta });
      if (resultado.estado === "INCOMPLETO") {
        r.incompletos++;
        frenados.add(TenantId);
      } else if (resultado.terminadoAhora) {
        r.aplicados++;
        await avisarAplicado(TenantId, Id, resultado);
      }
    } catch (error) {
      // 404 o 409: lo borraron o cancelaron mientras tanto. No es una falla
      if (error instanceof AppErrorClass && [404, 409].includes(error.statusCode)) continue;
      r.errores++;
      frenados.add(TenantId);
      console.error(`[precios] Cambio ${Id} del comercio ${TenantId}:`, error);
    }
  }
  return r;
}

/** Un aviso por cambio en la campanita. Si falla, el cambio queda aplicado igual. */
async function avisarAplicado(tenantId: bigint, cambioId: bigint, resumen: ResultadoAplicarCambio) {
  try {
    await notificarComercios(prisma, [tenantId], {
      tipo: resumen.omitidos > 0 || resumen.habiaCambiado > 0 ? "WARNING" : "SUCCESS",
      titulo: "Se aplicó un cambio de precios programado",
      mensaje: textoAplicado(resumen),
      accionUrl: "/productos/cambios-precio",
      entidadTipo: "CAMBIO_PRECIO",
      entidadId: String(cambioId),
    });
  } catch (error) {
    console.error(`[precios] No se pudo avisar el cambio ${cambioId} del comercio ${tenantId}:`, error);
  }
}

/** "Se actualizaron los precios de 40 artículos. 3 habían cambiado y 1 se omitió." */
export function textoAplicado({
  articulosActualizados: actualizados,
  habiaCambiado,
  omitidos,
}: Pick<ResultadoAplicarCambio, "articulosActualizados" | "habiaCambiado" | "omitidos">): string {
  const principal =
    actualizados === 0
      ? "No se actualizó ningún precio"
      : `Se actualizaron los precios de ${actualizados} ${actualizados === 1 ? "artículo" : "artículos"}`;
  const partes = [
    habiaCambiado > 0 && `${habiaCambiado} ${habiaCambiado === 1 ? "había" : "habían"} cambiado`,
    omitidos > 0 && `${omitidos} ${omitidos === 1 ? "se omitió" : "se omitieron"}`,
  ].filter(Boolean);
  return partes.length > 0 ? `${principal}. ${partes.join(" y ")}.` : `${principal}.`;
}
