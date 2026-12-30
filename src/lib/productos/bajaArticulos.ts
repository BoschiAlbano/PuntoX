/**
 * Baja lógica de productos con control de reservas y pedidos abiertos (SPEC-PROV-011 T08).
 *
 * Única implementación de la regla "no se da de baja un producto con stock reservado, con
 * pedidos B2B sin facturar ni en una transferencia en camino". La usan la baja de un rubro (`proveedor/bajaRubro.ts`) y la baja
 * individual (`DELETE` y `PATCH { EstaEliminado: true }` de `/api/productos`). El otro lado, "no se reserva un producto dado de baja",
 * está en `stock/disponible.ts` (`bloquearArticulosParaReserva`).
 *
 * ── Orden de locks y por qué no hay ciclo de espera ──────────────────────────────────────────
 * Jerarquía global: por artículo, en orden ASCENDENTE de `Articulo.Id`, primero la fila de
 * `Articulo` y después la de `ArticuloStock`.
 *  - Reservadores (`reservar`, `reservarHasta`, `enviarPedido`, `aceptarPedido`,
 *    `volverAReservar`): `Articulo` en `FOR SHARE` (todos los renglones en UNA sentencia
 *    ascendente, o artículo por artículo ascendente) y después `ArticuloStock` por artículo.
 *    `reservarRenglones`, `aceptarPedido` y `volverAReservar` recorren los renglones por
 *    `ArticuloId` ascendente.
 *  - Baja (este helper): UNA sola sentencia `SELECT ... FROM "Articulo" ... ORDER BY "Id" FOR NO
 *    KEY UPDATE`. No toma NINGÚN otro lock de fila mientras espera (ni `ArticuloStock`, ni
 *    pedidos ni transferencias: las lecturas posteriores no bloquean). Como solo pide filas de `Articulo` en
 *    ascendente y no retiene nada más, nunca puede cerrar un ciclo: si espera a alguien, ese
 *    alguien avanza en la misma jerarquía y termina.
 *  - Se usa `FOR NO KEY UPDATE` (no `FOR UPDATE`): choca con el `FOR SHARE` de los reservadores
 *    (eso es lo que se necesita) pero NO con el `FOR KEY SHARE` que toma Postgres al insertar
 *    renglones de pedidos o comprobantes (FK a `Articulo`), así que no compite con facturar ni
 *    con ventas, que insertan renglones en cualquier orden. Es el mismo modo que toma el
 *    `UPDATE "EstaEliminado"` que viene después.
 *  - Exclusión mutua: un reservador con la fila en `FOR SHARE` hace esperar a la baja hasta el
 *    commit; cuando la baja entra, su lectura siguiente (sentencia nueva, READ COMMITTED) ya ve
 *    el pedido y la reserva confirmados y responde 409. Si la baja gana, el reservador espera,
 *    relee `EstaEliminado = true` y responde 409. No queda un pedido abierto sobre un producto
 *    dado de baja.
 *  - El envío de una transferencia (`stock/transferencias.ts`) también toma `Articulo` en
 *    `FOR SHARE` antes del stock: o la baja ve la transferencia `ENVIADA`, o el envío ve el
 *    artículo dado de baja.
 *  - Los locks duran hasta el commit/rollback (`SET LOCAL lock_timeout = '5s'` los corta con
 *    `55P03`/`40P01`, que `handleError` responde como 409 de concurrencia).
 */
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { redondearCantidad } from "@/lib/stock/cantidad";

export const CODIGO_PRODUCTOS_CON_RESERVAS = "PRODUCTOS_CON_RESERVAS";
export const CODIGO_PRODUCTOS_CON_TRANSFERENCIAS = "PRODUCTOS_CON_TRANSFERENCIAS";
export const CODIGO_PRODUCTOS_EN_LA_CALLE = "PRODUCTOS_EN_LA_CALLE";

/** Estados de un pedido B2B que todavía no se facturó (con o sin reserva). */
const ESTADOS_ABIERTOS = ["EN_REVISION", "PENDIENTE"] as const;

type Tx = Prisma.TransactionClient;
type Id = number | bigint;

const asc = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** Los artículos que lleva algún preventista en su carga, en cualquier sucursal. */
async function leerEnLaCalle(tx: Pick<Tx, "articuloStock">, tenantId: bigint, ids: bigint[]): Promise<bigint[]> {
  const filas = await tx.articuloStock.findMany({
    where: { TenantId: tenantId, ArticuloId: { in: ids }, CantidadEnCalle: { gt: 0 } },
    select: { ArticuloId: true, CantidadEnCalle: true },
  });
  const enCalle = filas.filter((f) => Number(f.CantidadEnCalle ?? 0) > 0).map((f) => f.ArticuloId);
  return [...new Set(enCalle)].sort(asc);
}

function errorEnLaCalle(ids: bigint[], descripcion: Map<string, string>, para: string) {
  const productos = ids.map((id) => ({ id: Number(id), descripcion: descripcion.get(String(id)) ?? "" }));
  return createError.conflict(
    `${productos.length === 1 ? "1 producto está" : `${productos.length} productos están`} en la carga de un ` +
      `preventista. Cerrá esa carga antes de ${para}; no se cambió nada.`,
    { codigo: CODIGO_PRODUCTOS_EN_LA_CALLE, motivo: CODIGO_PRODUCTOS_EN_LA_CALLE, productos },
  );
}

/**
 * Un artículo que está en la calle no puede dejar de descontar stock ni pasar a ser un combo: la
 * entrega y la vuelta no tendrían de dónde salir (SPEC-CALLE-002, plan de la parte 2). Bloquea el
 * artículo; va dentro de la transacción de quien llama.
 */
export async function validarSinMercaderiaEnLaCalle(
  tx: Tx,
  tenantId: Id,
  articulo: { Id: bigint; Descripcion: string },
): Promise<void> {
  const TenantId = BigInt(tenantId);
  await tx.$queryRaw`SELECT "Id" FROM "Articulo"
    WHERE "Id" = ${articulo.Id} AND "TenantId" = ${TenantId} FOR NO KEY UPDATE`;
  const ids = await leerEnLaCalle(tx, TenantId, [articulo.Id]);
  if (ids.length > 0) {
    throw errorEnLaCalle(
      ids,
      new Map([[String(articulo.Id), articulo.Descripcion]]),
      "cambiar cómo maneja el stock",
    );
  }
}

/**
 * Bloquea los artículos (ascendente, una sola sentencia) y verifica que ninguno tenga stock
 * reservado, pedidos abiertos sin facturar, transferencias en camino ni mercadería en la calle. Va DENTRO de una transacción (la del llamador).
 * Si hay alguno lanza 409 `PRODUCTOS_CON_RESERVAS` o `PRODUCTOS_CON_TRANSFERENCIAS` sin escribir nada. Devuelve los ids de los
 * artículos del comercio que encontró, ordenados.
 */
export async function validarBajaArticulos(
  tx: Tx,
  tenantId: Id,
  articuloIds: readonly Id[],
): Promise<bigint[]> {
  const TenantId = BigInt(tenantId);
  const ids = [...new Set(articuloIds.map((id) => BigInt(id)))].sort(asc);
  if (ids.length === 0) return [];

  // 1. Lock de la fila de Articulo: una sentencia, ascendente, y nada más mientras espera
  const filas = await tx.$queryRaw<{ Id: bigint; Descripcion: string | null }[]>(
    Prisma.sql`SELECT "Id", "Descripcion" FROM "Articulo"
      WHERE "Id" IN (${Prisma.join(ids)}) AND "TenantId" = ${TenantId}
      ORDER BY "Id" FOR NO KEY UPDATE`,
  );
  const descripcion = new Map<string, string>();
  for (const f of Array.isArray(filas) ? filas : []) descripcion.set(String(f.Id), f.Descripcion ?? "");
  const propios = [...descripcion.keys()].map((id) => BigInt(id)).sort(asc);
  if (propios.length === 0) return [];

  // 2. Sentencias nuevas, sin lock: ven lo que los reservadores ya confirmaron
  const [conStock, enPedidos, enCamino, enCalle] = await Promise.all([
    tx.articuloStock.findMany({
      where: { TenantId, ArticuloId: { in: propios }, CantidadReservada: { gt: 0 } },
      select: { ArticuloId: true, CantidadReservada: true },
    }),
    tx.detallePedidoB2B.findMany({
      where: {
        ArticuloId: { in: propios },
        Pedido: { ProveedorTenantId: TenantId, Estado: { in: [...ESTADOS_ABIERTOS] } },
      },
      select: { ArticuloId: true, PedidoId: true },
    }),
    // Solo ENVIADA: el borrador se controla al enviarlo; recibida y anulada ya cerraron
    tx.detalleTransferenciaStock.findMany({
      where: { TenantId, ArticuloId: { in: propios }, Transferencia: { Estado: "ENVIADA" } },
      select: {
        ArticuloId: true,
        Transferencia: {
          select: {
            Numero: true,
            SucursalOrigen: { select: { Nombre: true } },
            SucursalDestino: { select: { Nombre: true } },
          },
        },
      },
    }),
    leerEnLaCalle(tx, TenantId, propios),
  ]);
  if (enCalle.length > 0) throw errorEnLaCalle(enCalle, descripcion, "darlo de baja");

  const reservado = new Map<string, number>();
  for (const f of conStock) {
    const k = String(f.ArticuloId);
    reservado.set(k, redondearCantidad((reservado.get(k) ?? 0) + Number(f.CantidadReservada)));
  }
  const pedidosPor = new Map<string, Set<string>>();
  for (const d of enPedidos) {
    const k = String(d.ArticuloId);
    if (!pedidosPor.has(k)) pedidosPor.set(k, new Set());
    pedidosPor.get(k)!.add(String(d.PedidoId));
  }

  const afectados = propios.filter((id) => (reservado.get(String(id)) ?? 0) > 0 || pedidosPor.has(String(id)));
  if (afectados.length > 0) {
    const productos = afectados.map((id) => ({
      id: Number(id),
      descripcion: descripcion.get(String(id)) ?? "",
      reservado: reservado.get(String(id)) ?? 0,
    }));
    const pedidos = afectados.map((id) => ({
      id: Number(id),
      cantidad: pedidosPor.get(String(id))?.size ?? 0,
    }));
    const n = productos.length;
    throw createError.conflict(
      `${n === 1 ? "1 producto tiene" : `${n} productos tienen`} stock reservado o pedidos sin facturar. ` +
        "Resolvé esos pedidos antes de darlo de baja; no se cambió nada.",
      { codigo: CODIGO_PRODUCTOS_CON_RESERVAS, motivo: CODIGO_PRODUCTOS_CON_RESERVAS, productos, pedidos },
    );
  }

  if (enCamino.length > 0) {
    const ids = [...new Set(enCamino.map((d) => String(d.ArticuloId)))].map((id) => BigInt(id)).sort(asc);
    const productos = ids.map((id) => ({ id: Number(id), descripcion: descripcion.get(String(id)) ?? "" }));
    const porNumero = new Map(
      enCamino.map(({ Transferencia: t }) => [
        t.Numero,
        { numero: t.Numero, origen: t.SucursalOrigen.Nombre, destino: t.SucursalDestino.Nombre },
      ]),
    );
    const transferencias = [...porNumero.values()].sort((a, b) => a.numero - b.numero);
    const lista = transferencias.map((t) => `N° ${t.numero} (${t.origen} → ${t.destino})`).join(", ");
    const n = productos.length;
    throw createError.conflict(
      `${n === 1 ? "1 producto está" : `${n} productos están`} en transferencias en camino: ${lista}. ` +
        "Recibilas o anulalas antes de dar de baja; no se cambió nada.",
      {
        codigo: CODIGO_PRODUCTOS_CON_TRANSFERENCIAS,
        motivo: CODIGO_PRODUCTOS_CON_TRANSFERENCIAS,
        productos,
        transferencias,
      },
    );
  }
  return propios;
}

/**
 * Da de baja (lógica) los artículos dentro de la transacción del llamador: valida con
 * `validarBajaArticulos` y recién después escribe `EstaEliminado = true`. Devuelve cuántos dio
 * de baja. No toca stock, reservas, pedidos, comprobantes ni precios.
 */
export async function darDeBajaArticulosEnTx(tx: Tx, tenantId: Id, articuloIds: readonly Id[]): Promise<number> {
  const propios = await validarBajaArticulos(tx, tenantId, articuloIds);
  if (propios.length === 0) return 0;
  const r = await tx.articulo.updateMany({
    where: { Id: { in: propios }, TenantId: BigInt(tenantId), EstaEliminado: false },
    data: { EstaEliminado: true },
  });
  return r.count;
}

/** Igual que `darDeBajaArticulosEnTx`, en su propia transacción con `lock_timeout` de 5 s. */
export async function darDeBajaArticulos(tenantId: Id, articuloIds: readonly Id[]): Promise<number> {
  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      return darDeBajaArticulosEnTx(tx, tenantId, articuloIds);
    },
    { timeout: 15_000, maxWait: 10_000 },
  );
}
