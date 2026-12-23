/**
 * Localidad de la sucursal (SPEC-PROV-007, D3): dónde se entrega. Es opcional.
 * Las localidades son un catálogo global (no llevan `TenantId`).
 */
import { z } from "zod";
import { createError } from "@/lib/errors/types";

/** `localidadId` del body: número positivo, `null` para quitarla, ausente = no se toca. */
export const localidadIdSchema = z
  .number("La localidad no es válida")
  .int("La localidad no es válida")
  .positive("La localidad no es válida")
  .nullable()
  .optional();

/** Qué se pide de la localidad (con su departamento y provincia) en los `select`/`include`. */
export const SELECT_LOCALIDAD = {
  select: {
    Id: true,
    Descripcion: true,
    Departamento: {
      select: {
        Descripcion: true,
        Provincia: { select: { Descripcion: true } },
      },
    },
  },
} as const;

/** Lo mínimo que necesita el validador: sirve `prisma` o un `tx`. */
interface ClienteLocalidad {
  localidad: {
    findFirst: (args: {
      where: { Id: bigint; EstaEliminado: boolean };
      select: { Id: true };
    }) => Promise<{ Id: bigint } | null>;
  };
}

/**
 * Controla que la localidad exista y no esté eliminada.
 * Con `null` o `undefined` no hace nada. Si falla, 400 "La localidad no existe".
 */
export async function validarLocalidad(
  cliente: ClienteLocalidad,
  localidadId: number | null | undefined,
): Promise<void> {
  if (localidadId === null || localidadId === undefined) return;
  const existe = await cliente.localidad.findFirst({
    where: { Id: BigInt(localidadId), EstaEliminado: false },
    select: { Id: true },
  });
  if (!existe) throw createError.validation("La localidad no existe");
}

/** Fila de sucursal con la localidad ya incluida (o sin ella). */
interface FilaConLocalidad {
  LocalidadId?: bigint | null;
  Localidad?: {
    Id: bigint;
    Descripcion: string;
    Departamento?: {
      Descripcion: string;
      Provincia?: { Descripcion: string } | null;
    } | null;
  } | null;
}

/** Campos de localidad que devuelven las respuestas de sucursal. */
export function camposLocalidad(s: FilaConLocalidad) {
  const loc = s.Localidad ?? null;
  const id = s.LocalidadId ?? loc?.Id ?? null;
  return {
    localidadId: id === null ? null : Number(id),
    localidad: loc
      ? {
          id: Number(loc.Id),
          nombre: loc.Descripcion,
          departamento: loc.Departamento?.Descripcion ?? null,
          provincia: loc.Departamento?.Provincia?.Descripcion ?? null,
        }
      : null,
  };
}
