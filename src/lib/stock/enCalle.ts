/**
 * Lo que está en la calle: la mercadería que llevan los preventistas en sus cargas
 * (SPEC-CALLE-002 D16, D17, D19; `STOCK-8`, `STOCK-9`). Es el único lugar que escribe
 * `ArticuloStock.CantidadEnCalle`. El stock no cambia: baja recién al facturar, o por la baja de
 * lo que faltó.
 *
 * Todas corren en la transacción de quien las llama, bloquean las filas en orden de artículo y son
 * todo o nada. Un artículo por renglón.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  bloquearYControlarDisponible,
  type FaltanteStock,
  type RenglonDescuento,
} from "@/lib/stock/disponible";

type Id = number | bigint;
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
type Donde = { tenantId: Id; sucursalId: Id };

/** Cuánto cambian lo que está en la calle y lo reservado de un artículo. */
type Cambio = { articuloId: Id; enCalle: number; reservada: number };

/**
 * Aplica los cambios si ninguno deja una cantidad negativa. Si alguno no se puede, corta con 409
 * para que se revierta todo: con la carga y el pedido bloqueados no debería pasar.
 */
async function mover(tx: Tx, donde: Donde, cambios: Cambio[]): Promise<void> {
  const filas = cambios
    .map((c) => ({
      id: BigInt(c.articuloId),
      enCalle: redondearCantidad(c.enCalle),
      reservada: redondearCantidad(c.reservada),
    }))
    .filter((c) => c.enCalle !== 0 || c.reservada !== 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (filas.length === 0) return;
  const tenantId = BigInt(donde.tenantId);
  const sucursalId = BigInt(donde.sucursalId);
  const ids = filas.map((f) => f.id);

  await tx.$queryRaw`
    SELECT "Id" FROM "ArticuloStock"
    WHERE "TenantId" = ${tenantId} AND "SucursalId" = ${sucursalId}
      AND "ArticuloId" = ANY(${ids}::bigint[])
    ORDER BY "ArticuloId"
    FOR UPDATE`;
  // Las cantidades van como texto: un arreglo de números viaja como coma flotante
  const movidas = await tx.$executeRaw`
    UPDATE "ArticuloStock" AS s
    SET "CantidadEnCalle" = s."CantidadEnCalle" + c."EnCalle",
        "CantidadReservada" = s."CantidadReservada" + c."Reservada",
        "FechaActualizacion" = now()
    FROM unnest(
      ${ids}::bigint[],
      ${filas.map((f) => String(f.enCalle))}::text[]::numeric[],
      ${filas.map((f) => String(f.reservada))}::text[]::numeric[]
    ) AS c("ArticuloId", "EnCalle", "Reservada")
    WHERE s."TenantId" = ${tenantId}
      AND s."SucursalId" = ${sucursalId}
      AND s."ArticuloId" = c."ArticuloId"
      AND s."CantidadEnCalle" + c."EnCalle" >= 0
      AND s."CantidadReservada" + c."Reservada" >= 0`;
  if (movidas !== filas.length) {
    throw createError.conflict("La mercadería en la calle cambió mientras se guardaba. Volvé a intentar.");
  }
}

/**
 * Salida (D16): lo disponible pasa a estar en la calle. Si algo no alcanza no escribe nada y
 * devuelve todo lo que falta.
 */
export async function sacarALaCalle(
  tx: Tx,
  params: Donde & { renglones: RenglonDescuento[] },
): Promise<FaltanteStock[]> {
  const faltantes = await bloquearYControlarDisponible(tx, params);
  if (faltantes.length > 0) return faltantes;
  await mover(
    tx,
    params,
    params.renglones.map((r) => ({ articuloId: r.articuloId, enCalle: r.cantidad, reservada: 0 })),
  );
  return [];
}

/**
 * Entrega en el momento (D9, `STOCK-9`): lo entregado sale de la calle y pasa a la reserva del
 * pedido, en lugar de la que el pedido tenía en el depósito, que se libera.
 */
export async function pasarALaReserva(
  tx: Tx,
  params: Donde & { renglones: { articuloId: Id; entregada: number; reservadaAntes: number }[] },
): Promise<void> {
  await mover(
    tx,
    params,
    params.renglones.map((r) => ({
      articuloId: r.articuloId,
      enCalle: -r.entregada,
      reservada: r.entregada - r.reservadaAntes,
    })),
  );
}

/** Deshacer la entrega (D19): la reserva del pedido vuelve a estar en la calle. */
export async function volverALaCalle(
  tx: Tx,
  params: Donde & { renglones: RenglonDescuento[] },
): Promise<void> {
  await mover(
    tx,
    params,
    params.renglones.map((r) => ({ articuloId: r.articuloId, enCalle: r.cantidad, reservada: -r.cantidad })),
  );
}

/**
 * Vuelta (D17): deja de estar en la calle y vuelve a estar disponible. Lo que faltó también sale de
 * acá; su baja, que descuenta el stock, la registra quien llama.
 */
export async function liberarDeLaCalle(
  tx: Tx,
  params: Donde & { renglones: RenglonDescuento[] },
): Promise<void> {
  await mover(
    tx,
    params,
    params.renglones.map((r) => ({ articuloId: r.articuloId, enCalle: -r.cantidad, reservada: 0 })),
  );
}
