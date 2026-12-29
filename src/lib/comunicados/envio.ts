/**
 * Envío de comunicados (SPEC-PROV-012: D6 a D8, R3, R4, PD5).
 *
 * Son dos pasos: una transacción fija la lista de tiendas y pasa el comunicado a `ENVIADO`;
 * después se crean los avisos de la campanita por lotes. Si el segundo se corta, la tarea
 * diaria completa los `Notificado = false` sin repetir.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { notificarComercios } from "@/lib/notificaciones/notificar";
import { fechaStringADb, rangoDiaArgentina } from "@/lib/utils/rangoFechas";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { resolverAudiencia } from "./audiencia";
import { cupoDelDia, mensajeSinCupo } from "./limite";

export const ENTIDAD_COMUNICADO = "COMUNICADO_PROVEEDOR";
export const LOTE_ENVIO = 1000;

export const OPCIONES_TX = { timeout: 30_000, maxWait: 10_000 } as const;

/** Tiempo para avisar dentro del pedido de envío; lo que falte lo completa la tarea diaria. */
const MS_AVISOS_AL_ENVIAR = 20_000;

/**
 * Serializa los cambios de comunicados de un proveedor (cupo, estado y contenido). Editar,
 * programar y cancelar también lo tienen que tomar, así no cambian lo que se está enviando.
 *
 * Orden de locks: este, después la fila de la promoción y al final la del comunicado.
 */
export async function bloquearComunicados(
  tx: Prisma.TransactionClient,
  proveedorTenantId: bigint
): Promise<void> {
  await configurarTimeoutLocks(tx);
  await bloquearClave(tx, `comunicados:${proveedorTenantId}`);
}

/** Guarda las tiendas alcanzadas, por lotes. Repetirlo no duplica (R3). */
export async function guardarDestinatarios(
  tx: Prisma.TransactionClient,
  comunicadoId: bigint,
  tiendas: bigint[]
): Promise<void> {
  for (let i = 0; i < tiendas.length; i += LOTE_ENVIO) {
    await tx.comunicadoDestinatario.createMany({
      data: tiendas
        .slice(i, i + LOTE_ENVIO)
        .map((TiendaTenantId) => ({ ComunicadoId: comunicadoId, TiendaTenantId })),
      skipDuplicates: true,
    });
  }
}

/**
 * Envía un comunicado y avisa a las tiendas.
 * - Manual: desde `BORRADOR` o `PROGRAMADO`; controla el cupo de hoy (429) y que llegue a alguien (400).
 * - `soloProgramado`: igual, pero 409 si volvió a borrador (el aviso de una promoción recién pausada).
 * - `desdeTarea`: solo un `PROGRAMADO` para hoy o antes; no controla cupo (R4) y puede llegar a 0 tiendas.
 *
 * El aviso de una promoción (el que está enlazado a una `PromocionProveedor`) les llega solo a
 * clientes, sea cual sea su audiencia y se envíe desde donde se envíe (SPEC-PROV-013 D11).
 *
 * `hasta` corta los avisos (por defecto, 20 segundos). Una falla al avisar no lanza: el
 * comunicado ya salió y quedan pendientes.
 */
export async function enviarComunicado(p: {
  proveedorTenantId: bigint;
  comunicadoId: bigint;
  ahora?: Date;
  desdeTarea?: boolean;
  soloProgramado?: boolean;
  hasta?: Date;
}): Promise<{ alcanzados: number; pendientes: number }> {
  const { proveedorTenantId, comunicadoId, desdeTarea = false } = p;
  const ahora = p.ahora ?? new Date();
  const hoy = rangoDiaArgentina(ahora);

  const alcanzados = await prisma.$transaction(async (tx) => {
    await bloquearComunicados(tx, proveedorTenantId);

    const comunicado = await tx.comunicadoProveedor.findFirst({
      where: { Id: comunicadoId, TenantId: proveedorTenantId },
      select: {
        Tipo: true,
        Audiencia: true,
        AudienciaRefIds: true,
        Estado: true,
        FechaProgramada: true,
        Promocion: { select: { Id: true } },
      },
    });
    if (!comunicado) throw createError.notFound("Comunicado no encontrado");

    const { Estado, FechaProgramada } = comunicado;
    if (desdeTarea) {
      // Lo pudieron cancelar o pasar a otro día mientras corría la tarea
      const reprogramado = FechaProgramada !== null && FechaProgramada > fechaStringADb(hoy.fecha);
      if (Estado !== "PROGRAMADO" || reprogramado) {
        throw createError.conflict("El comunicado ya no está programado para hoy");
      }
    } else {
      if (Estado !== "BORRADOR" && Estado !== "PROGRAMADO") {
        throw createError.conflict("El comunicado ya se envió");
      }
      if (p.soloProgramado && Estado !== "PROGRAMADO") {
        throw createError.conflict("El comunicado ya no está programado");
      }
      const cupo = await cupoDelDia(tx, {
        proveedorTenantId,
        dia: hoy.fecha,
        excluirId: comunicadoId,
      });
      if (cupo.quedan <= 0) {
        throw createError.tooManyRequests(
          mensajeSinCupo(cupo.limite, "HOY"),
          Math.max(1, Math.ceil((hoy.hasta.getTime() - ahora.getTime()) / 1000))
        );
      }
    }

    const alcanzadas = await resolverAudiencia(tx, {
      proveedorTenantId,
      tipo: comunicado.Tipo,
      audiencia: comunicado.Audiencia,
      refIds: comunicado.AudienciaRefIds,
      ahora,
    });
    const tiendas = comunicado.Promocion ? alcanzadas.filter((t) => t.esCliente) : alcanzadas;
    if (tiendas.length === 0 && !desdeTarea) {
      throw createError.validation("El comunicado no le llega a ninguna tienda. Elegí otra audiencia");
    }

    const { count } = await tx.comunicadoProveedor.updateMany({
      where: { Id: comunicadoId, TenantId: proveedorTenantId, Estado },
      data: { Estado: "ENVIADO", FechaEnvio: ahora },
    });
    if (count === 0) throw createError.conflict("El comunicado cambió de estado. Actualizá la pantalla");

    await guardarDestinatarios(
      tx,
      comunicadoId,
      tiendas.map((t) => t.tiendaTenantId)
    );
    return tiendas.length;
  }, OPCIONES_TX);

  if (alcanzados === 0) return { alcanzados, pendientes: 0 };

  // Ya está confirmado: desde acá nada puede hacer fallar el envío
  try {
    const { pendientes } = await notificarPendientes({
      comunicadoId,
      hasta: p.hasta ?? new Date(Date.now() + MS_AVISOS_AL_ENVIAR),
    });
    return { alcanzados, pendientes };
  } catch (error) {
    console.error(`[comunicados] Avisos pendientes del comunicado ${comunicadoId}:`, error);
    const pendientes = await contarPendientes(comunicadoId).catch(() => alcanzados);
    return { alcanzados, pendientes };
  }
}

/** Tiendas sin avisar de un comunicado que sigue enviado. */
function contarPendientes(comunicadoId: bigint): Promise<number> {
  return prisma.comunicadoDestinatario.count({
    where: { ComunicadoId: comunicadoId, Notificado: false, Comunicado: { Estado: "ENVIADO" } },
  });
}

/**
 * Crea los avisos que faltan de un comunicado `ENVIADO`, de a `LOTE_ENVIO` tiendas. Cada lote
 * crea los avisos y los marca en la misma transacción, así un corte no repite ni pierde (R3).
 * No empieza otro lote pasada la hora `hasta`.
 */
export async function notificarPendientes(p: {
  comunicadoId: bigint;
  hasta?: Date;
}): Promise<{ notificados: number; pendientes: number }> {
  const { comunicadoId, hasta } = p;
  const comunicado = await prisma.comunicadoProveedor.findUnique({
    where: { Id: comunicadoId },
    select: { TenantId: true, Titulo: true, Mensaje: true, Estado: true },
  });
  if (comunicado?.Estado !== "ENVIADO") return { notificados: 0, pendientes: 0 };

  const proveedor =
    (await nombrePublicoProveedor(prisma, comunicado.TenantId))?.nombre ?? "Tu proveedor";

  let notificados = 0;
  while (!hasta || Date.now() < hasta.getTime()) {
    const enLote = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      // Retirar espera a que termine este lote; si ya se retiró, acá no vuelve ninguna fila
      const vigente = await tx.$queryRaw<{ Id: bigint }[]>`
        SELECT "Id" FROM "ComunicadoProveedor"
        WHERE "Id" = ${comunicadoId} AND "Estado" = 'ENVIADO'
        FOR SHARE`;
      if (vigente.length === 0) return 0;

      const filas = await tx.$queryRaw<{ Id: bigint; TiendaTenantId: bigint }[]>`
        SELECT "Id", "TiendaTenantId" FROM "ComunicadoDestinatario"
        WHERE "ComunicadoId" = ${comunicadoId} AND "Notificado" = false
        ORDER BY "Id"
        LIMIT ${LOTE_ENVIO}
        FOR UPDATE SKIP LOCKED`;
      if (filas.length === 0) return 0;

      await notificarComercios(
        tx,
        filas.map((f) => f.TiendaTenantId),
        {
          tipo: "INFO",
          titulo: `${proveedor}: ${comunicado.Titulo}`,
          mensaje: comunicado.Mensaje,
          accionUrl: `/compras/marketplace/novedades?id=${comunicadoId}`,
          entidadTipo: ENTIDAD_COMUNICADO,
          entidadId: String(comunicadoId),
        }
      );
      await tx.comunicadoDestinatario.updateMany({
        where: { Id: { in: filas.map((f) => f.Id) } },
        data: { Notificado: true },
      });
      return filas.length;
    }, OPCIONES_TX);

    notificados += enLote;
    if (enLote < LOTE_ENVIO) break;
  }

  return { notificados, pendientes: await contarPendientes(comunicadoId) };
}

/**
 * Retira un comunicado enviado y borra sus avisos de la campanita (PQ4). Sigue contando para
 * el cupo del día. El `update` espera al lote que esté en curso (tiene la fila `FOR SHARE`),
 * así que el borrado ve todos los avisos y ningún lote posterior crea más.
 */
export async function retirarComunicado(p: {
  proveedorTenantId: bigint;
  comunicadoId: bigint;
}): Promise<void> {
  const { proveedorTenantId, comunicadoId } = p;
  await prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const { count } = await tx.comunicadoProveedor.updateMany({
      where: { Id: comunicadoId, TenantId: proveedorTenantId, Estado: "ENVIADO" },
      data: { Estado: "RETIRADO" },
    });
    if (count === 0) {
      const existe = await tx.comunicadoProveedor.findFirst({
        where: { Id: comunicadoId, TenantId: proveedorTenantId },
        select: { Id: true },
      });
      if (!existe) throw createError.notFound("Comunicado no encontrado");
      throw createError.conflict("Solo se puede retirar un comunicado enviado");
    }
    await tx.notificacion.deleteMany({
      where: { EntidadTipo: ENTIDAD_COMUNICADO, EntidadId: String(comunicadoId) },
    });
  }, OPCIONES_TX);
}
