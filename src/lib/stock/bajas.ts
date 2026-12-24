/**
 * Bajas de mercadería del núcleo (SPEC-PROV-008, D16, PD3).
 *
 * `registrarBaja()` deja el registro (`BajaArticulo`) y descuenta el stock de la
 * sucursal. La usan las entregas (rotura y vencido en reparto), las devoluciones
 * y cambios (spec 13) y el faltante en calle (spec 19). No sabe de pedidos ni del
 * tipo de comercio (`SIS-4`): corre dentro de la transacción de quien la llama.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";

/** Motivo de la baja de lo roto en una entrega (SPEC-PROV-008, D6). */
export const MOTIVO_BAJA_ROTURA_REPARTO = "Rotura en reparto";
/** Motivo de la baja de lo vencido en una entrega (SPEC-PROV-008, D6). */
export const MOTIVO_BAJA_VENCIDO_REPARTO = "Vencido en reparto";

/** Largo máximo de `MotivoBajas.Descripcion` y de `BajaArticulo.Observacion`. */
const MAX_DESCRIPCION = 250;
const MAX_OBSERVACION = 400;

/** Id de la base: número o `bigint`. */
type Id = number | bigint;

/** Transacción de Prisma: solo lo que usa la baja. */
export type TxBajas = Pick<
  Prisma.TransactionClient,
  "articulo" | "articuloStock" | "sucursal" | "motivoBajas" | "bajaArticulo"
>;

export type ParamsBaja = {
  tenantId: Id;
  sucursalId: Id;
  articuloId: Id;
  /** En la unidad de venta del artículo; mayor a 0. */
  cantidad: number;
  /** Descripción del motivo (se busca o se crea en el comercio). */
  motivo: string;
  /** Quién registra la baja. */
  usuarioId: Id;
  /** A nombre de quién queda (p. ej. el faltante del preventista). */
  responsableUsuarioId?: Id | null;
  observacion?: string | null;
};

/**
 * Baja el stock de una sucursal. A diferencia de la venta, **no exige stock
 * disponible**: la mercadería ya se perdió físicamente, así que el stock puede
 * quedar negativo (y sin fila se crea en negativo).
 */
async function bajarStock(
  tx: TxBajas,
  tenantId: bigint,
  sucursalId: bigint,
  articuloId: bigint,
  cantidad: number,
): Promise<void> {
  await tx.articuloStock.upsert({
    where: { ArticuloId_SucursalId: { ArticuloId: articuloId, SucursalId: sucursalId } },
    update: { Stock: { decrement: cantidad } },
    create: {
      ArticuloId: articuloId,
      SucursalId: sucursalId,
      TenantId: tenantId,
      Stock: -cantidad,
    },
  });
}

/**
 * Registra la baja de un artículo en una sucursal: busca o crea el motivo del
 * comercio, crea el `BajaArticulo` y baja el stock si el artículo descuenta
 * (los combos, por sus componentes, como la venta). Devuelve la baja creada.
 *
 * El motivo se busca sin distinguir mayúsculas ("rotura en reparto" y "Rotura en
 * reparto" son el mismo), para no duplicar motivos escritos a mano.
 * Lanza 400 si la cantidad o el motivo son inválidos o la sucursal no es del
 * comercio, y 404 si el artículo no es del comercio.
 */
export async function registrarBaja(tx: TxBajas, params: ParamsBaja) {
  const tenantId = BigInt(params.tenantId);
  const sucursalId = BigInt(params.sucursalId);
  const articuloId = BigInt(params.articuloId);

  if (!Number.isFinite(params.cantidad) || redondearCantidad(params.cantidad) <= 0) {
    throw createError.validation("La cantidad de la baja debe ser mayor a 0");
  }
  const cantidad = redondearCantidad(params.cantidad);

  const motivoTexto = params.motivo?.trim() ?? "";
  if (!motivoTexto) throw createError.validation("La baja necesita un motivo");
  if (motivoTexto.length > MAX_DESCRIPCION) {
    throw createError.validation(`El motivo no puede superar los ${MAX_DESCRIPCION} caracteres`);
  }

  const sucursal = await tx.sucursal.count({
    where: { Id: sucursalId, TenantId: tenantId, EstaEliminado: false },
  });
  if (sucursal !== 1) {
    throw createError.validation("La sucursal de la baja no existe en este comercio");
  }

  const articulo = await tx.articulo.findFirst({
    where: { Id: articuloId, TenantId: tenantId },
    select: {
      Id: true,
      DescuentaStock: true,
      EsCombo: true,
      ArticulosCombo: { select: { ComponenteId: true, CantidadRequerida: true } },
    },
  });
  if (!articulo) throw createError.notFound("El artículo de la baja no existe");

  const motivoExistente = await tx.motivoBajas.findFirst({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      Descripcion: { equals: motivoTexto, mode: "insensitive" },
    },
    select: { Id: true },
  });
  const motivoId =
    motivoExistente?.Id ??
    (
      await tx.motivoBajas.create({
        data: { TenantId: tenantId, Descripcion: motivoTexto, EstaEliminado: false },
        select: { Id: true },
      })
    ).Id;

  const baja = await tx.bajaArticulo.create({
    data: {
      TenantId: tenantId,
      SucursalId: sucursalId,
      ArticuloId: articuloId,
      MotivoBajaId: motivoId,
      Cantidad: cantidad,
      Fecha: new Date(),
      Observacion: (params.observacion ?? "").slice(0, MAX_OBSERVACION),
      EstaEliminado: false,
      UsuarioId: BigInt(params.usuarioId),
      ResponsableUsuarioId:
        params.responsableUsuarioId == null ? null : BigInt(params.responsableUsuarioId),
    },
  });

  if (articulo.DescuentaStock) {
    if (articulo.EsCombo && articulo.ArticulosCombo.length > 0) {
      for (const componente of articulo.ArticulosCombo) {
        await bajarStock(
          tx,
          tenantId,
          sucursalId,
          componente.ComponenteId,
          redondearCantidad(cantidad * Number(componente.CantidadRequerida)),
        );
      }
    } else {
      await bajarStock(tx, tenantId, sucursalId, articuloId, cantidad);
    }
  }

  return baja;
}
