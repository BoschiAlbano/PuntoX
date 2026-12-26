/**
 * Marcas, rubros y unidades de medida sin nombres repetidos dentro del
 * comercio (sin distinguir mayúsculas, acentos ni espacios).
 */
import prisma from "@/DB/prisma";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";
import type { Prisma } from "../../../prisma/generated/prisma";

export type Catalogo = "marca" | "rubro" | "unidadMedida";

const NOMBRES: Record<
  Catalogo,
  { el: string; El: string; desactivado: string; reactivar: string }
> = {
  marca: { el: "la marca", El: "La marca", desactivado: "desactivada", reactivar: "reactivala" },
  rubro: { el: "el rubro", El: "El rubro", desactivado: "desactivado", reactivar: "reactivalo" },
  unidadMedida: {
    el: "la unidad",
    El: "La unidad",
    desactivado: "desactivada",
    reactivar: "reactivala",
  },
};

type Registro = { Descripcion: string; EstaEliminado: boolean };

/** Los tres modelos tienen la misma forma (Id, Descripcion, EstaEliminado, TenantId). */
function delegado(catalogo: Catalogo) {
  return prisma[catalogo] as unknown as {
    findMany(args: object): Promise<Registro[]>;
    findUnique(args: object): Promise<Registro | null>;
  };
}

/**
 * Falla con 409 si otro registro activo ya usa ese nombre. Con
 * `avisarInactivas` (alta de uno nuevo) también falla si lo usa uno
 * desactivado, y sugiere reactivarlo en lugar de crear otro.
 */
export async function assertDescripcionNoRepetida(
  catalogo: Catalogo,
  tenantId: bigint,
  descripcion: string,
  {
    excluirId,
    avisarInactivas = false,
  }: { excluirId?: bigint; avisarInactivas?: boolean } = {},
): Promise<void> {
  const otros = await delegado(catalogo).findMany({
    where: {
      TenantId: tenantId,
      ...(avisarInactivas ? {} : { EstaEliminado: false }),
      ...(excluirId !== undefined && { Id: { not: excluirId } }),
    },
    select: { Descripcion: true, EstaEliminado: true },
  });
  const nombre = normalizarTexto(descripcion);
  const iguales = otros.filter(
    (r) => normalizarTexto(r.Descripcion) === nombre,
  );
  const n = NOMBRES[catalogo];
  const activo = iguales.find((r) => !r.EstaEliminado);
  if (activo) {
    throw createError.conflict(`Ya existe ${n.el} "${activo.Descripcion}"`, {
      field: "Descripcion",
    });
  }
  if (iguales.length) {
    throw createError.conflict(
      `${n.El} "${iguales[0].Descripcion}" está ${n.desactivado}: ${n.reactivar} desde "Mostrar inactivos".`,
      { field: "Descripcion" },
    );
  }
}

/**
 * Para la edición: si el registro queda activo con otro nombre, o se
 * reactiva, ningún otro activo puede llamarse igual. Cambiar solo
 * mayúsculas o acentos del propio nombre no se controla. 404 si no existe.
 */
export async function assertEdicionNoRepetida(
  catalogo: Catalogo,
  tenantId: bigint,
  id: bigint,
  cambios: { Descripcion?: string; EstaEliminado?: boolean },
): Promise<void> {
  const actual = await delegado(catalogo).findUnique({
    where: { Id: id, TenantId: tenantId },
    select: { Descripcion: true, EstaEliminado: true },
  });
  if (!actual) {
    const n = NOMBRES[catalogo];
    throw createError.notFound(`${n.El} no existe`);
  }
  const nombre = cambios.Descripcion ?? actual.Descripcion;
  const quedaActivo = !(cambios.EstaEliminado ?? actual.EstaEliminado);
  const cambiaNombre =
    normalizarTexto(nombre) !== normalizarTexto(actual.Descripcion);
  if (quedaActivo && (cambiaNombre || actual.EstaEliminado)) {
    await assertDescripcionNoRepetida(catalogo, tenantId, nombre, {
      excluirId: id,
    });
  }
}

/** Campo del alta de artículos con el nombre nuevo de cada catálogo. */
const CAMPO_NUEVO: Record<Catalogo, string> = {
  marca: "MarcaNueva",
  rubro: "RubroNuevo",
  unidadMedida: "UnidadNueva",
};

/**
 * Devuelve el Id de cada nombre pedido en el alta de un artículo (SPEC-ART-001 D9, PD8). Si ya hay
 * una activa con ese nombre, la usa; si no existe, la crea; si está desactivada, 409 que sugiere
 * reactivarla.
 *
 * Va dentro de la transacción del artículo: si el alta falla, no queda nada suelto. Un lock por
 * comercio evita que dos altas a la vez creen la misma.
 */
export async function obtenerOCrearReferencias(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  nuevas: Partial<Record<Catalogo, string>>,
): Promise<Partial<Record<Catalogo, bigint>>> {
  const pedidas = (Object.keys(NOMBRES) as Catalogo[]).filter((c) => nuevas[c] !== undefined);
  if (pedidas.length === 0) return {};
  await configurarTimeoutLocks(tx);
  await bloquearClave(tx, `catalogos:${tenantId}`);

  const ids: Partial<Record<Catalogo, bigint>> = {};
  for (const catalogo of pedidas) {
    const modelo = tx[catalogo] as unknown as {
      findMany(args: object): Promise<(Registro & { Id: bigint })[]>;
      create(args: object): Promise<{ Id: bigint }>;
    };
    const nombre = nuevas[catalogo]!.trim().replace(/\s+/g, " ");
    const buscado = normalizarTexto(nombre);
    const iguales = (
      await modelo.findMany({
        where: { TenantId: tenantId },
        select: { Id: true, Descripcion: true, EstaEliminado: true },
      })
    ).filter((r) => normalizarTexto(r.Descripcion) === buscado);

    const activa = iguales.find((r) => !r.EstaEliminado);
    if (!activa && iguales.length) {
      const n = NOMBRES[catalogo];
      throw createError.conflict(
        `${n.El} "${iguales[0].Descripcion}" está ${n.desactivado}: ${n.reactivar} desde "Mostrar inactivos" o elegí otra opción.`,
        { field: CAMPO_NUEVO[catalogo] },
      );
    }
    ids[catalogo] =
      activa?.Id ??
      (
        await modelo.create({
          data: { TenantId: tenantId, Descripcion: nombre, EstaEliminado: false },
          select: { Id: true },
        })
      ).Id;
  }
  return ids;
}
