/**
 * "Guardar conteo" de la recepción en la tienda (SPEC-PROV-009, PD5, D15, R10).
 *
 * Cualquier usuario con `marketplace:set` y `compras:set`, SIN caja, carga lo que recibió, los
 * motivos y las asociaciones. Se guarda en el pedido y en `AsociacionArticuloProveedor`. NO cambia
 * stock, compra, caja ni cuenta corriente (R1, R10): por eso este archivo nunca llama a
 * `crearCompra()` ni escribe nada de eso. Se puede repetir hasta que se confirma.
 */
import type { Prisma } from "../../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  bloquearPedidoDeLaTienda,
  exigirEstadoRecibible,
  exigirSinConfirmar,
  guardarAsociaciones,
  guardarRenglonesContados,
  prepararRenglones,
  validarArticulosTienda,
  type RenglonEntrada,
} from "./comun";
import { leerFacturaDelPedido } from "./lectura";

export interface GuardarConteoParams {
  /** Comercio de la sesión (nunca del body). */
  tiendaTenantId: bigint | number;
  usuarioId: bigint | number;
  pedidoId: bigint | number;
  renglones: readonly RenglonEntrada[];
}

export interface ResultadoConteo {
  pedidoId: number;
  fechaConteo: Date;
  /** Renglones contados. */
  renglones: number;
  /** Renglones que quedaron sin artículo de la tienda (hay que asociarlos antes de confirmar). */
  sinAsociar: number;
  /** Asociaciones guardadas o corregidas. */
  asociaciones: number;
}

/**
 * Guarda el conteo del pedido (D15). Corre dentro de la transacción de quien llama.
 *
 * - Estado `EN_REPARTO`, `ENTREGADO` o `ENTREGADO_PARCIAL` (409 si no) y sin confirmar (409).
 * - Hace falta un renglón por cada renglón facturado (400). Lo recibido va de 0 al tope y, si es
 *   menos, pide motivo (R8, D22).
 * - Un renglón con artículo lleva factor mayor que 0 con hasta 3 decimales; el artículo es de la tienda,
 *   activo y no combo (R5). Un renglón sin artículo se puede guardar: queda "Sin asociar".
 * - Guarda `CantidadRecibida`, motivo y comentario por renglón, `RecepcionContada`, `FechaConteo`
 *   y `UsuarioConteoId`, y las asociaciones (un artículo del proveedor tiene una sola por tienda).
 */
export async function guardarConteo(
  tx: Prisma.TransactionClient,
  params: GuardarConteoParams,
): Promise<ResultadoConteo> {
  // Bloquea el pedido: un conteo y una confirmación a la vez no se pisan
  await bloquearPedidoDeLaTienda(tx, params);

  const lectura = await leerFacturaDelPedido(tx, params);
  exigirEstadoRecibible(lectura);
  exigirSinConfirmar(lectura);
  const factura = lectura.factura;
  if (!factura) throw createError.conflict("El pedido todavía no tiene factura");

  const items = prepararRenglones(lectura, factura, params.renglones, { exigirAsociacion: false });
  await validarArticulosTienda(
    tx,
    params.tiendaTenantId,
    items.flatMap((i) => (i.articuloId === null ? [] : [i.articuloId])),
  );

  await guardarRenglonesContados(tx, params.pedidoId, items);
  const asociaciones = await guardarAsociaciones(tx, {
    tiendaTenantId: params.tiendaTenantId,
    proveedorTenantId: lectura.pedido.proveedorTenantId,
    items,
  });

  const fechaConteo = new Date();
  // Actualización condicional: si se confirmó en el medio, no se pisa nada (R3)
  const { count } = await tx.pedidoB2B.updateMany({
    where: {
      Id: BigInt(params.pedidoId),
      TiendaTenantId: BigInt(params.tiendaTenantId),
      RecepcionConfirmada: false,
    },
    data: {
      RecepcionContada: true,
      FechaConteo: fechaConteo,
      UsuarioConteoId: BigInt(params.usuarioId),
    },
  });
  if (count === 0) throw createError.conflict("Este pedido ya se recibió");

  return {
    pedidoId: Number(params.pedidoId),
    fechaConteo,
    renglones: items.length,
    sinAsociar: items.filter((i) => i.articuloId === null).length,
    asociaciones,
  };
}
