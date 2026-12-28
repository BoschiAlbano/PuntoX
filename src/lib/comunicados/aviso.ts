/**
 * Aviso que acompaña a otra cosa que guarda el proveedor: una promoción (SPEC-PROV-013) o un cambio
 * de precios (SPEC-PREC-001).
 *
 * El comunicado se crea y se programa en la transacción de quien lo pide; `completarAviso()` va
 * después de confirmarla y manda el que es para hoy.
 */
import prisma from "@/DB/prisma";
import type { EstadoComunicado, Prisma } from "../../../prisma/generated/prisma";
import { AppErrorClass } from "@/lib/errors/types";
import { fechaArgentina, fechaDbAString } from "@/lib/utils/rangoFechas";
import { cancelarProgramado } from "./comunicados";
import { enviarComunicado } from "./envio";

export interface Aviso {
  comunicadoId: number;
  estado: EstadoComunicado;
  /** Día programado o, si ya salió, el del envío. `null` en un borrador. */
  fecha: string | null;
}

/** Aviso ya guardado; con `enviarAhora`, falta mandarlo al confirmar. */
export type AvisoGuardado = Aviso & { enviarAhora: boolean };

/** Lo que ve el formulario después de guardar. */
export interface ResultadoAviso extends Omit<Aviso, "estado"> {
  /** `null`: no se pudo confirmar si salió. */
  estado: EstadoComunicado | null;
  /** Solo si salió recién. */
  alcanzados?: number;
  pendientes?: number;
  /** Por qué no salió uno que era para hoy. */
  problema: string | null;
}

export const SELECT_AVISO = {
  Id: true,
  Estado: true,
  FechaProgramada: true,
  FechaEnvio: true,
} as const satisfies Prisma.ComunicadoProveedorSelect;

export function comoAviso(
  c: Prisma.ComunicadoProveedorGetPayload<{ select: typeof SELECT_AVISO }>,
): Aviso {
  const programada = c.Estado === "PROGRAMADO" && c.FechaProgramada;
  return {
    comunicadoId: Number(c.Id),
    estado: c.Estado,
    fecha: programada ? fechaDbAString(programada) : c.FechaEnvio && fechaArgentina(c.FechaEnvio),
  };
}

/**
 * Manda el aviso que era para hoy, con lo que se guardó ya confirmado. Nunca lanza: si falla, devuelve
 * cómo quedó de verdad. Sigue programado, así que lo manda la tarea diaria; si no le llega a nadie
 * vuelve a borrador.
 */
export async function completarAviso(
  proveedorTenantId: bigint,
  aviso: AvisoGuardado | null,
): Promise<ResultadoAviso | null> {
  if (!aviso) return null;
  const { enviarAhora, ...guardado } = aviso;
  if (!enviarAhora) return { ...guardado, problema: null };

  const ids = { proveedorTenantId, comunicadoId: BigInt(aviso.comunicadoId) };
  try {
    const envio = await enviarComunicado({ ...ids, soloProgramado: true });
    return { ...guardado, estado: "ENVIADO", ...envio, problema: null };
  } catch (error) {
    // El único 400 del envío: la audiencia no tiene seguidores
    const sinTiendas = error instanceof AppErrorClass && error.statusCode === 400;
    if (!sinTiendas) console.error(`[comunicados] No salió el aviso ${aviso.comunicadoId}:`, error);
    try {
      if (sinTiendas) await cancelarProgramado(ids);
      return await leerDespuesDeFallar(ids, sinTiendas);
    } catch (otro) {
      console.error(`[comunicados] No se pudo revisar el aviso ${aviso.comunicadoId}:`, otro);
      return {
        ...guardado,
        estado: null,
        problema: "No pudimos confirmar si el aviso salió. Revisalo en Comunicados",
      };
    }
  }
}

async function leerDespuesDeFallar(
  { proveedorTenantId, comunicadoId }: { proveedorTenantId: bigint; comunicadoId: bigint },
  sinTiendas: boolean,
): Promise<ResultadoAviso | null> {
  const c = await prisma.comunicadoProveedor.findFirst({
    where: { Id: comunicadoId, TenantId: proveedorTenantId },
    select: SELECT_AVISO,
  });
  if (!c) return null; // lo borraron mientras tanto
  const problemas: Partial<Record<EstadoComunicado, string>> = {
    PROGRAMADO:
      "El aviso todavía no salió. Sale en el próximo envío de las 8:00, o podés enviarlo desde Comunicados",
    BORRADOR: sinTiendas
      ? "El aviso no le llega a ningún cliente que te siga. Quedó en borrador"
      : "El aviso no salió y quedó en borrador",
  };
  return { ...comoAviso(c), problema: problemas[c.Estado] ?? null };
}
