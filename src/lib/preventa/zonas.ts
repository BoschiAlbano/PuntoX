/**
 * Zonas de venta (SPEC-CALLE-001 D5, D7, R3, R5): por dónde pasa el preventista. Las rutas solo
 * validan y llaman; todo filtra por el comercio de la sesión.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { bloquearClave } from "@/lib/db/lock";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { createError } from "@/lib/errors/types";
import type { ReasignarZonaInput, ZonaVentaInput } from "@/lib/validations/preventa.schema";
import {
  SELECT_NOMBRE_USUARIO,
  assertPreventista,
  nombreDeUsuario,
  preventistasDelComercio,
} from "./preventistas";

type Db = Prisma.TransactionClient;

/** Los clientes que cuentan: los dados de baja conservan su cartera, pero no se ven (C10). */
export const CLIENTE_ACTIVO = {
  PersonaCliente: { Persona: { EstaEliminado: false } },
} satisfies Prisma.CarteraClienteWhereInput;

const SELECT_ZONA = {
  Id: true,
  Nombre: true,
  DiasVisita: true,
  EstaEliminado: true,
  Preventista: { select: SELECT_NOMBRE_USUARIO },
  ZonaReparto: { select: { Id: true, Nombre: true, DiasReparto: true } },
  _count: { select: { Clientes: { where: CLIENTE_ACTIVO } } },
} satisfies Prisma.ZonaVentaSelect;

type ZonaLeida = Prisma.ZonaVentaGetPayload<{ select: typeof SELECT_ZONA }>;

const ordenados = (dias: readonly number[]) => [...dias].sort((a, b) => a - b);

function filaZona(z: ZonaLeida, vigentes: ReadonlySet<number>) {
  return {
    id: Number(z.Id),
    nombre: z.Nombre,
    diasVisita: ordenados(z.DiasVisita),
    preventista: z.Preventista && {
      id: Number(z.Preventista.Id),
      nombre: nombreDeUsuario(z.Preventista),
      vigente: vigentes.has(Number(z.Preventista.Id)),
    },
    zonaReparto: z.ZonaReparto && {
      id: Number(z.ZonaReparto.Id),
      nombre: z.ZonaReparto.Nombre,
      diasReparto: ordenados(z.ZonaReparto.DiasReparto),
    },
    cantidadClientes: z._count.Clientes,
    estaEliminado: z.EstaEliminado,
  };
}

export type FilaZonaVenta = ReturnType<typeof filaZona>;

const idsVigentes = async (db: Db, tenantId: bigint) =>
  new Set((await preventistasDelComercio(db, tenantId)).map((p) => p.id));

async function leerZona(db: Db, tenantId: bigint, id: bigint): Promise<FilaZonaVenta> {
  const [zona, vigentes] = await Promise.all([
    db.zonaVenta.findFirst({ where: { Id: id, TenantId: tenantId }, select: SELECT_ZONA }),
    idsVigentes(db, tenantId),
  ]);
  if (!zona) throw createError.notFound("Zona no encontrada");
  return filaZona(zona, vigentes);
}

export const obtenerZona = (tenantId: bigint, id: number) => leerZona(prisma, tenantId, BigInt(id));

export async function listarZonas(
  tenantId: bigint,
  f: { q?: string; page: number; limit: number; incluirInactivos: boolean },
) {
  const where: Prisma.ZonaVentaWhereInput = {
    TenantId: tenantId,
    ...(f.incluirInactivos ? {} : { EstaEliminado: false }),
    ...(f.q ? { Nombre: { contains: f.q, mode: "insensitive" } } : {}),
  };
  const [total, zonas, vigentes] = await Promise.all([
    prisma.zonaVenta.count({ where }),
    prisma.zonaVenta.findMany({
      where,
      orderBy: [{ Nombre: "asc" }, { Id: "asc" }],
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: SELECT_ZONA,
    }),
    idsVigentes(prisma, tenantId),
  ]);
  return { total, filas: zonas.map((z) => filaZona(z, vigentes)) };
}

/** 409 si otra zona activa ya se llama así. Con el lock, dos altas a la vez no lo saltean. */
async function assertNombreLibre(tx: Db, tenantId: bigint, nombre: string, excluir?: bigint) {
  await bloquearClave(tx, `zona-venta:${tenantId}`);
  const repetida = await tx.zonaVenta.findFirst({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      Nombre: { equals: nombre, mode: "insensitive" },
      ...(excluir !== undefined ? { Id: { not: excluir } } : {}),
    },
    select: { Id: true },
  });
  if (repetida) throw createError.conflict("Ya hay una zona de venta con ese nombre");
}

/** 400 si la zona de reparto no es del comercio o está dada de baja. */
async function assertZonaReparto(tx: Db, tenantId: bigint, id: number) {
  const cantidad = await tx.zonaReparto.count({
    where: { Id: BigInt(id), TenantId: tenantId, EstaEliminado: false },
  });
  if (cantidad !== 1) throw createError.validation("La zona de reparto elegida no existe");
}

const datosDeZona = (input: ZonaVentaInput) => ({
  Nombre: input.nombre,
  DiasVisita: input.diasVisita,
  PreventistaUsuarioId: input.preventistaId === null ? null : BigInt(input.preventistaId),
  ZonaRepartoId: input.zonaRepartoId === null ? null : BigInt(input.zonaRepartoId),
});

export async function crearZona(tenantId: bigint, input: ZonaVentaInput): Promise<FilaZonaVenta> {
  return prisma.$transaction(async (tx) => {
    await assertNombreLibre(tx, tenantId, input.nombre);
    if (input.preventistaId !== null) await assertPreventista(tx, tenantId, input.preventistaId);
    if (input.zonaRepartoId !== null) await assertZonaReparto(tx, tenantId, input.zonaRepartoId);
    const { Id } = await tx.zonaVenta.create({
      data: { TenantId: tenantId, ...datosDeZona(input) },
      select: { Id: true },
    });
    return leerZona(tx, tenantId, Id);
  });
}

/**
 * Guarda la zona sin tocar a sus clientes (D7). `cambios` dice si conviene preguntar por ellos:
 * qué cambió, cuántos tienen los días que tenía la zona y cuántos tienen días propios.
 */
export async function editarZona(tenantId: bigint, idZona: number, input: ZonaVentaInput) {
  const id = BigInt(idZona);
  return prisma.$transaction(async (tx) => {
    await assertNombreLibre(tx, tenantId, input.nombre, id);
    const actual = await tx.zonaVenta.findFirst({
      where: { Id: id, TenantId: tenantId },
      select: {
        EstaEliminado: true,
        DiasVisita: true,
        PreventistaUsuarioId: true,
        ZonaRepartoId: true,
      },
    });
    if (!actual) throw createError.notFound("Zona no encontrada");
    if (actual.EstaEliminado) {
      throw createError.conflict("La zona está desactivada: reactivala antes de editarla");
    }

    // Lo que no cambia no se vuelve a controlar: un preventista que ya no lo es no traba la edición
    const datos = datosDeZona(input);
    const cambiaPreventista = datos.PreventistaUsuarioId !== actual.PreventistaUsuarioId;
    if (cambiaPreventista && input.preventistaId !== null) {
      await assertPreventista(tx, tenantId, input.preventistaId);
    }
    if (datos.ZonaRepartoId !== actual.ZonaRepartoId && input.zonaRepartoId !== null) {
      await assertZonaReparto(tx, tenantId, input.zonaRepartoId);
    }

    await tx.zonaVenta.update({ where: { Id: id }, data: datos });

    const diasAnteriores = ordenados(actual.DiasVisita);
    const cambianDias = diasAnteriores.join() !== input.diasVisita.join();
    const zona = await leerZona(tx, tenantId, id);
    const conDiasDeLaZona = cambianDias
      ? await tx.carteraCliente.count({
          where: {
            TenantId: tenantId,
            ZonaVentaId: id,
            DiasVisita: { equals: diasAnteriores },
            ...CLIENTE_ACTIVO,
          },
        })
      : zona.cantidadClientes;
    return {
      ...zona,
      cambios: {
        preventista: cambiaPreventista && input.preventistaId !== null,
        dias: cambianDias,
        diasAnteriores,
        clientesConDiasPropios: zona.cantidadClientes - conDiasDeLaZona,
      },
    };
  });
}

/** Pasa a los clientes de la zona su preventista, sus días o las dos cosas (D7, PQ5). */
export async function reasignarClientes(tenantId: bigint, input: ReasignarZonaInput) {
  const id = BigInt(input.id);
  return prisma.$transaction(async (tx) => {
    const zona = await tx.zonaVenta.findFirst({
      where: { Id: id, TenantId: tenantId },
      select: { DiasVisita: true, PreventistaUsuarioId: true, EstaEliminado: true },
    });
    if (!zona) throw createError.notFound("Zona no encontrada");
    if (zona.EstaEliminado) throw createError.conflict("La zona está desactivada");

    const deLaZona = { TenantId: tenantId, ZonaVentaId: id };
    let conPreventista = 0;
    let conDias = 0;
    if (input.preventista) {
      if (zona.PreventistaUsuarioId === null) {
        throw createError.validation("La zona no tiene preventista");
      }
      await assertPreventista(tx, tenantId, Number(zona.PreventistaUsuarioId));
      ({ count: conPreventista } = await tx.carteraCliente.updateMany({
        where: deLaZona,
        data: { PreventistaUsuarioId: zona.PreventistaUsuarioId },
      }));
    }
    if (input.dias) {
      ({ count: conDias } = await tx.carteraCliente.updateMany({
        where: {
          ...deLaZona,
          ...(input.incluirDiasPropios ? {} : { DiasVisita: { equals: input.diasAnteriores } }),
        },
        data: { DiasVisita: ordenados(zona.DiasVisita) },
      }));
    }
    return { conPreventista, conDias };
  });
}

/** Alterna la baja lógica. Los clientes conservan la zona; no se puede asignar a otros. */
export async function alternarZona(tenantId: bigint, idZona: number) {
  const id = BigInt(idZona);
  return prisma.$transaction(async (tx) => {
    const zona = await tx.zonaVenta.findFirst({
      where: { Id: id, TenantId: tenantId },
      select: { Nombre: true, EstaEliminado: true },
    });
    if (!zona) throw createError.notFound("Zona no encontrada");
    if (zona.EstaEliminado) await assertNombreLibre(tx, tenantId, zona.Nombre, id);
    await tx.zonaVenta.update({ where: { Id: id }, data: { EstaEliminado: !zona.EstaEliminado } });
    return { id: idZona, estaEliminado: !zona.EstaEliminado };
  });
}

/** Borra de verdad una zona ya desactivada y sin clientes (la clave foránea es la garantía). */
export async function borrarZona(tenantId: bigint, idZona: number) {
  const id = BigInt(idZona);
  const zona = await prisma.zonaVenta.findFirst({
    where: { Id: id, TenantId: tenantId },
    select: { EstaEliminado: true },
  });
  if (!zona) throw createError.notFound("Zona no encontrada");
  if (!zona.EstaEliminado) {
    throw createError.validation(
      "Primero tenés que desactivar la zona antes de eliminarla definitivamente",
    );
  }
  await ejecutarBorradoFisico(
    () => prisma.zonaVenta.deleteMany({ where: { Id: id, TenantId: tenantId } }),
    "No se puede eliminar definitivamente: hay clientes en esta zona.",
  );
}
