/**
 * Disponible, reserva y liberación de stock (SPEC-PROV-005, D1, D2, D15, PD1).
 *
 * El disponible de un artículo en una sucursal es `Stock - CantidadReservada -
 * CantidadEnCalle` (`STOCK-1`): la cuenta vive acá y en ningún otro lado. Lo que está en la
 * calle lo mueve `enCalle.ts`. Reservar y liberar son actualizaciones condicionales y atómicas
 * en SQL, y tienen que correr dentro de la transacción que cambia el pedido (R1).
 *
 * Reglas que valen para todas las funciones:
 * - Siempre se filtra por `TenantId`.
 * - Sin fila de `ArticuloStock` en la sucursal, el disponible es 0.
 * - Los artículos con `DescuentaStock = false` no reservan ni se controlan
 *   (`STOCK-11`): nunca quedan "a reponer".
 */
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { milesimas, redondearCantidad } from "@/lib/stock/cantidad";

/** Id de la base: número o `bigint`. */
type Id = number | bigint;

/** Cliente de Prisma (o de una transacción) para leer stock. */
export type DbStock = Pick<Prisma.TransactionClient, "articulo" | "articuloStock">;

/** Transacción para reservar y liberar. */
export type TxStock = Pick<
  Prisma.TransactionClient,
  "articulo" | "$executeRaw" | "$queryRaw"
>;

/** Número, texto o `Decimal` de Prisma. */
type Importe = number | string | { toString(): string } | null | undefined;

/** Lo que hace falta de una fila de `ArticuloStock` para calcular el disponible. */
export type FilaStock = {
  Stock: Importe;
  CantidadReservada?: Importe;
  /** Obligatoria a propósito: el compilador marca la consulta que se olvide de leerla. */
  CantidadEnCalle: Importe;
};

/** Datos de un artículo para controlar su venta en una sucursal. */
export type DisponibleArticulo = {
  articuloId: number;
  /** Stock físico de la sucursal (0 si no hay fila). */
  stock: number;
  /** Lo comprometido por pedidos (0 si no hay fila). */
  reservado: number;
  /** Lo que llevan los preventistas en sus cargas (0 si no hay fila). */
  enCalle: number;
  /**
   * `Stock - CantidadReservada - CantidadEnCalle` (más la reserva propia, si se pasó). Puede ser
   * negativo. `null` si el artículo no descuenta stock: no se controla (`STOCK-11`).
   */
  disponible: number | null;
  /** `false` si el artículo no descuenta stock. */
  controlaStock: boolean;
  /** `true` si el artículo permite vender con stock negativo (D2). */
  permiteStockNegativo: boolean;
};

function aNumero(valor: Importe): number {
  if (valor === null || valor === undefined) return 0;
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Valida que la cantidad sea un número finito y no negativo. */
function cantidadValida(cantidad: number): number {
  if (!Number.isFinite(cantidad) || cantidad < 0) {
    throw createError.validation("La cantidad a reservar o liberar es inválida");
  }
  return redondearCantidad(cantidad);
}

/**
 * Disponible de una fila de stock: `Stock - CantidadReservada - CantidadEnCalle`.
 * Sin fila (`null` o `undefined`) es 0. Puede dar negativo (D15).
 */
export function disponible(fila: FilaStock | null | undefined): number {
  if (!fila) return 0;
  return redondearCantidad(
    aNumero(fila.Stock) - aNumero(fila.CantidadReservada) - aNumero(fila.CantidadEnCalle),
  );
}

/**
 * Disponible por artículo en una sucursal, para controlar una venta (D2).
 * Devuelve un mapa por id de artículo; los ids que no son del comercio no
 * aparecen. `reservaPropia` suma al disponible lo que el propio pedido ya tiene
 * reservado (lo usa la spec 9 al facturar un pedido).
 */
export async function disponibleParaVenta(
  db: DbStock,
  params: {
    tenantId: Id;
    sucursalId: Id;
    articuloIds: Id[];
    /** Reserva del propio pedido por id de artículo. */
    reservaPropia?: Map<number, number>;
  },
): Promise<Map<number, DisponibleArticulo>> {
  const resultado = new Map<number, DisponibleArticulo>();
  const ids = [...new Set(params.articuloIds.map((id) => BigInt(id)))];
  if (ids.length === 0) return resultado;
  const tenantId = BigInt(params.tenantId);
  const sucursalId = BigInt(params.sucursalId);

  const [articulos, filas] = await Promise.all([
    db.articulo.findMany({
      where: { Id: { in: ids }, TenantId: tenantId },
      select: { Id: true, DescuentaStock: true, PermiteStockNegativo: true },
    }),
    db.articuloStock.findMany({
      where: { ArticuloId: { in: ids }, SucursalId: sucursalId, TenantId: tenantId },
      select: { ArticuloId: true, Stock: true, CantidadReservada: true, CantidadEnCalle: true },
    }),
  ]);

  const filaPorArticulo = new Map(filas.map((f) => [Number(f.ArticuloId), f]));
  for (const articulo of articulos) {
    const id = Number(articulo.Id);
    const fila = filaPorArticulo.get(id);
    const propia = params.reservaPropia?.get(id) ?? 0;
    resultado.set(id, {
      articuloId: id,
      stock: aNumero(fila?.Stock),
      reservado: aNumero(fila?.CantidadReservada),
      enCalle: aNumero(fila?.CantidadEnCalle),
      disponible: articulo.DescuentaStock
        ? redondearCantidad(disponible(fila) + Math.max(propia, 0))
        : null,
      controlaStock: articulo.DescuentaStock,
      permiteStockNegativo: articulo.PermiteStockNegativo,
    });
  }
  return resultado;
}

/**
 * Lock de lectura (`FOR SHARE`) sobre los artículos y rechazo de los dados de baja
 * (SPEC-PROV-011 T08). Es la única regla "no se reserva un producto dado de baja": la usan
 * `reservar`, `reservarHasta` y `enviarPedido` (renglones que no reservan).
 *
 * Es un statement nuevo, así que ve lo ya confirmado. El lock dura hasta el fin de la
 * transacción: la baja (`FOR NO KEY UPDATE` sobre la misma fila, ver `productos/bajaArticulos.ts`)
 * espera a que el pedido se confirme y, cuando entra, ve el pedido abierto y responde 409. Los
 * ids se toman en una sola sentencia y en orden ascendente de `Id` (jerarquía: `Articulo` antes
 * que `ArticuloStock`, ascendente por `ArticuloId`). Un id que no es del comercio no se
 * bloquea ni se rechaza (el resto del flujo ya lo trata como "no reserva").
 *
 * Lanza 409 con `codigo: "PRODUCTO_DADO_DE_BAJA"` (no `alcanzo: false`, que se leería como
 * falta de stock).
 */
export async function bloquearArticulosParaReserva(
  tx: Pick<TxStock, "$queryRaw">,
  tenantId: Id,
  articuloIds: readonly Id[],
): Promise<void> {
  const ids = [...new Set(articuloIds.map((id) => BigInt(id)))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (ids.length === 0) return;
  const filas = await tx.$queryRaw<{ Id: bigint; Descripcion?: string | null; EstaEliminado: boolean }[]>(
    Prisma.sql`SELECT "Id", "Descripcion", "EstaEliminado" FROM "Articulo"
      WHERE "Id" IN (${Prisma.join(ids)}) AND "TenantId" = ${BigInt(tenantId)}
      ORDER BY "Id" FOR SHARE`,
  );
  const dados = (Array.isArray(filas) ? filas : []).filter((f) => f.EstaEliminado === true);
  if (dados.length > 0) {
    const nombre = dados[0].Descripcion ?? `#${dados[0].Id}`;
    throw createError.conflict(`El producto «${nombre}» fue dado de baja y no se puede reservar`, {
      codigo: "PRODUCTO_DADO_DE_BAJA",
      productos: dados.map((f) => ({ id: Number(f.Id), descripcion: f.Descripcion ?? "" })),
    });
  }
}

/** ¿El artículo (del comercio) descuenta stock? Si no existe, no reserva. */
async function descuentaStock(
  tx: Pick<TxStock, "articulo">,
  tenantId: bigint,
  articuloId: bigint,
): Promise<boolean> {
  const articulo = await tx.articulo.findFirst({
    where: { Id: articuloId, TenantId: tenantId },
    select: { DescuentaStock: true },
  });
  return articulo?.DescuentaStock === true;
}

type ParamsReserva = {
  tenantId: Id;
  articuloId: Id;
  sucursalId: Id;
  /** En la unidad de venta del artículo. */
  cantidad: number;
};

/**
 * Reserva **todo o nada**: suma `cantidad` a `CantidadReservada` solo si el
 * disponible alcanza (`Stock - CantidadReservada - CantidadEnCalle >= cantidad`), en un único
 * `UPDATE` condicional. Va dentro de la transacción del pedido (R1).
 *
 * - `alcanzo`: `true` si se reservó (o si no hacía falta: el artículo no
 *   descuenta stock o la cantidad es 0). Con `false` no se tocó nada.
 * - `reservado`: lo que quedó reservado (0 si el artículo no descuenta stock).
 */
export async function reservar(
  tx: TxStock,
  params: ParamsReserva,
): Promise<{ alcanzo: boolean; reservado: number }> {
  const cantidad = cantidadValida(params.cantidad);
  const tenantId = BigInt(params.tenantId);
  const articuloId = BigInt(params.articuloId);
  const sucursalId = BigInt(params.sucursalId);

  // SPEC-PROV-011: primero el lock del artículo (rechaza los dados de baja), para todo artículo
  await bloquearArticulosParaReserva(tx, tenantId, [articuloId]);
  if (!(await descuentaStock(tx, tenantId, articuloId))) {
    return { alcanzo: true, reservado: 0 };
  }
  if (cantidad === 0) return { alcanzo: true, reservado: 0 };

  const filas = await tx.$executeRaw`
    UPDATE "ArticuloStock"
    SET "CantidadReservada" = "CantidadReservada" + ${cantidad}::numeric
    WHERE "TenantId" = ${tenantId}
      AND "ArticuloId" = ${articuloId}
      AND "SucursalId" = ${sucursalId}
      AND "Stock" - "CantidadReservada" - "CantidadEnCalle" >= ${cantidad}::numeric`;
  return filas > 0
    ? { alcanzo: true, reservado: cantidad }
    : { alcanzo: false, reservado: 0 };
}

/**
 * Reserva **lo que haya**, hasta `cantidad` (D4, D8: pedir sin stock y aceptar).
 * Un único `UPDATE` con `LEAST(cantidad, disponible)` que bloquea la fila y
 * devuelve lo reservado con `RETURNING`. Sin fila de stock, o sin disponible,
 * reserva 0. Los artículos que no descuentan stock reservan 0.
 */
export async function reservarHasta(
  tx: TxStock,
  params: ParamsReserva,
): Promise<number> {
  const cantidad = cantidadValida(params.cantidad);
  const tenantId = BigInt(params.tenantId);
  const articuloId = BigInt(params.articuloId);
  const sucursalId = BigInt(params.sucursalId);

  // SPEC-PROV-011: primero el lock del artículo (rechaza los dados de baja), para todo artículo
  await bloquearArticulosParaReserva(tx, tenantId, [articuloId]);
  if (cantidad === 0) return 0;
  if (!(await descuentaStock(tx, tenantId, articuloId))) return 0;

  const filas = await tx.$queryRaw<{ Reservado: Importe }[]>`
    UPDATE "ArticuloStock" AS s
    SET "CantidadReservada" = s."CantidadReservada" + x."Reservar"
    FROM (
      SELECT "Id",
             LEAST(${cantidad}::numeric, GREATEST("Stock" - "CantidadReservada" - "CantidadEnCalle", 0)) AS "Reservar"
      FROM "ArticuloStock"
      WHERE "TenantId" = ${tenantId}
        AND "ArticuloId" = ${articuloId}
        AND "SucursalId" = ${sucursalId}
      FOR UPDATE
    ) AS x
    WHERE s."Id" = x."Id"
    RETURNING x."Reservar" AS "Reservado"`;
  return filas.length > 0 ? redondearCantidad(aNumero(filas[0].Reservado)) : 0;
}

/**
 * Libera lo reservado (cancelar, rechazar, facturar). Nunca baja de 0 (R1):
 * `GREATEST("CantidadReservada" - cantidad, 0)`. Va dentro de la transacción del pedido.
 */
export async function liberar(tx: TxStock, params: ParamsReserva): Promise<void> {
  const cantidad = cantidadValida(params.cantidad);
  if (cantidad === 0) return;
  const tenantId = BigInt(params.tenantId);
  const articuloId = BigInt(params.articuloId);
  const sucursalId = BigInt(params.sucursalId);

  await tx.$executeRaw`
    UPDATE "ArticuloStock"
    SET "CantidadReservada" = GREATEST("CantidadReservada" - ${cantidad}::numeric, 0)
    WHERE "TenantId" = ${tenantId}
      AND "ArticuloId" = ${articuloId}
      AND "SucursalId" = ${sucursalId}`;
}

/**
 * Lo comprometido por artículo en una sucursal: lo reservado por pedidos más lo que está en la
 * calle (`STOCK-10`), para el aviso de bajar el stock por debajo de eso (D15). Devuelve un mapa
 * solo con los artículos que tienen fila de stock.
 */
export async function comprometido(
  db: Pick<Prisma.TransactionClient, "articuloStock">,
  params: { tenantId: Id; sucursalId: Id; articuloIds: Id[] },
): Promise<Map<number, number>> {
  const resultado = new Map<number, number>();
  const ids = [...new Set(params.articuloIds.map((id) => BigInt(id)))];
  if (ids.length === 0) return resultado;

  const filas = await db.articuloStock.findMany({
    where: {
      ArticuloId: { in: ids },
      SucursalId: BigInt(params.sucursalId),
      TenantId: BigInt(params.tenantId),
    },
    select: { ArticuloId: true, CantidadReservada: true, CantidadEnCalle: true },
  });
  for (const fila of filas) {
    resultado.set(
      Number(fila.ArticuloId),
      redondearCantidad(aNumero(fila.CantidadReservada) + aNumero(fila.CantidadEnCalle)),
    );
  }
  return resultado;
}

/** Un artículo y cuánto hay que descontar, en su unidad de venta. */
export type RenglonDescuento = { articuloId: Id; cantidad: number };

/** Un renglón que no alcanza. */
export type FaltanteStock = {
  articuloId: number;
  pedido: number;
  /** Lo que hay disponible (0 si no hay fila o si está en negativo). */
  disponible: number;
};

/** Renglones listos para SQL: con cantidad y en orden de artículo, para que nadie se bloquee. */
function ordenarRenglones(renglones: RenglonDescuento[]) {
  return renglones
    .map((r) => ({ id: BigInt(r.articuloId), cantidad: cantidadValida(r.cantidad) }))
    .filter((r) => r.cantidad > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Bloquea las filas de stock en orden de artículo y devuelve los renglones que no alcanzan con lo
 * disponible (lista vacía = alcanza todo). Un artículo por renglón.
 */
export async function bloquearYControlarDisponible(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  params: { tenantId: Id; sucursalId: Id; renglones: RenglonDescuento[] },
): Promise<FaltanteStock[]> {
  const renglones = ordenarRenglones(params.renglones);
  if (renglones.length === 0) return [];
  const ids = renglones.map((r) => r.id);
  const filas = await tx.$queryRaw<(FilaStock & { ArticuloId: bigint })[]>`
    SELECT "ArticuloId", "Stock", "CantidadReservada", "CantidadEnCalle"
    FROM "ArticuloStock"
    WHERE "TenantId" = ${BigInt(params.tenantId)}
      AND "SucursalId" = ${BigInt(params.sucursalId)}
      AND "ArticuloId" = ANY(${ids}::bigint[])
    ORDER BY "ArticuloId"
    FOR UPDATE`;
  const porArticulo = new Map(filas.map((f) => [Number(f.ArticuloId), f]));
  return renglones.flatMap((r) => {
    const hay = disponible(porArticulo.get(Number(r.id)));
    return milesimas(hay) < milesimas(r.cantidad)
      ? [{ articuloId: Number(r.id), pedido: r.cantidad, disponible: Math.max(hay, 0) }]
      : [];
  });
}

/**
 * Descuenta del stock **todo o nada** y solo lo disponible (`STOCK-13`, SPEC-STOCK-001
 * R2 y R3): nunca deja stock negativo ni se lleva lo reservado, aunque el artículo permita
 * vender en negativo. Va dentro de la transacción de quien la llama.
 *
 * Bloquea las filas en orden de artículo, calcula el disponible con `disponible()` y, si
 * alguno no alcanza, no escribe nada y devuelve **todos** los que faltan (lista vacía = se
 * descontó). No mira `DescuentaStock`: eso lo valida quien llama. Un artículo por renglón.
 */
export async function descontarDisponible(
  tx: Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">,
  params: { tenantId: Id; sucursalId: Id; renglones: RenglonDescuento[] },
): Promise<FaltanteStock[]> {
  const renglones = ordenarRenglones(params.renglones);
  if (renglones.length === 0) return [];
  const tenantId = BigInt(params.tenantId);
  const sucursalId = BigInt(params.sucursalId);
  const ids = renglones.map((r) => r.id);

  const faltantes = await bloquearYControlarDisponible(tx, params);
  if (faltantes.length > 0) return faltantes;

  // Las cantidades van como texto: un arreglo de números viaja como coma flotante
  const cantidades = renglones.map((r) => String(r.cantidad));
  const descontadas = await tx.$executeRaw`
    UPDATE "ArticuloStock" AS s
    SET "Stock" = s."Stock" - r."Cantidad", "FechaActualizacion" = now()
    FROM unnest(${ids}::bigint[], ${cantidades}::text[]::numeric[]) AS r("ArticuloId", "Cantidad")
    WHERE s."TenantId" = ${tenantId}
      AND s."SucursalId" = ${sucursalId}
      AND s."ArticuloId" = r."ArticuloId"
      AND s."Stock" - s."CantidadReservada" - s."CantidadEnCalle" >= r."Cantidad"`;
  if (descontadas !== renglones.length) {
    // Con las filas bloqueadas no debería pasar; si pasa, se revierte todo
    throw createError.conflict("El stock cambió mientras se guardaba. Volvé a intentar.");
  }
  return [];
}
