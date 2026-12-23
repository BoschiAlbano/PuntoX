import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { TIPO_COMPROBANTE_COMPRA } from "@/lib/constants/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";

/** Renglón de la NC: lo que el proveedor acredita de un artículo. */
export interface RenglonNotaCreditoProveedor {
  articuloId: bigint | number;
  /** Unidades acreditadas (en unidades de la tienda). */
  cantidad: number;
  /** Importe acreditado por este renglón. */
  subtotal: number;
}

export interface CrearNotaCreditoProveedorParams {
  /**
   * Transacción en la que se registra la NC. Si no se pasa, la función abre la
   * suya (timeout de 30 s), igual que `crearCompra()`.
   */
  tx?: Prisma.TransactionClient;
  /** Comercio de la sesión (nunca del body). */
  tenantId: bigint | number;
  usuarioId: bigint;
  /** Empleado que registra la NC (queda en el comprobante). */
  empleadoId: bigint;
  /** Sucursal donde se registra. La función no la busca ni pide caja. */
  sucursalId: bigint;
  proveedorId: bigint | number;
  /** Compra a la que se aplica la NC: tiene que ser del comercio y del mismo proveedor. */
  compraOrigenId: bigint | number;
  /** Pedido B2B de origen (SPEC-PROV-009). */
  pedidoB2BId?: bigint | number;
  /** Número de la NC del proveedor (ej. "NC A 0003-00000890"). Hasta 300 caracteres. */
  observacion: string;
  renglones: RenglonNotaCreditoProveedor[];
  /** Total de la NC. Los renglones tienen que sumarlo (a $0,01): el ajuste de centavos lo hace quien llama. */
  total: number;
  /** Fecha de la NC. Por defecto, ahora. */
  fecha?: Date;
}

/** Pasa un importe a centavos enteros, para comparar sin errores de coma flotante. */
const centavos = (monto: number) => Math.round(monto * 100);

/**
 * Registra una Nota de Crédito de proveedor (comprobante tipo 13,
 * `NOTA_CREDITO_PROVEEDOR`, SPEC-PROV-009 D9). Va al haber de la cuenta
 * corriente con el proveedor: el saldo baja por el total, y `GET
 * /api/proveedores/cta-cte` la toma directo del comprobante.
 *
 * No mueve plata ni mercadería (D24): no toca stock, `PrecioCosto`, listas ni
 * caja, y por eso no pide caja abierta ni crea un `Movimiento` (que necesita
 * una caja). Tampoco lleva percepciones. Guarda `MueveStock = false`,
 * `CompraOrigenId`, `PedidoB2BId` y el número de la NC del proveedor en
 * `Observacion`. La numeración es por comercio, como las compras.
 *
 * Errores de negocio con `createError.*`: proveedor o compra inexistente (404),
 * compra de otro proveedor, datos inválidos o renglones que no suman el total
 * (400, R6). Devuelve el comprobante creado.
 */
export async function crearNotaCreditoProveedor(params: CrearNotaCreditoProveedorParams) {
  const { tx, renglones, total, observacion } = params;

  // Validaciones puras: antes de abrir la transacción
  if (!observacion.trim()) {
    throw createError.validation("Falta el número de la nota de crédito del proveedor");
  }
  if (renglones.length === 0) {
    throw createError.validation("La nota de crédito necesita al menos un renglón");
  }
  if (
    renglones.some(
      (r) =>
        !Number.isFinite(r.cantidad) ||
        r.cantidad <= 0 ||
        !Number.isFinite(r.subtotal) ||
        r.subtotal < 0,
    )
  ) {
    throw createError.validation("Los renglones de la nota de crédito no son válidos");
  }
  if (!Number.isFinite(total) || total <= 0) {
    throw createError.validation("El total de la nota de crédito tiene que ser mayor a cero");
  }

  // R6: los renglones suman el total de la NC (a $0,01)
  const sumaRenglones = renglones.reduce((suma, r) => suma + centavos(r.subtotal), 0);
  if (Math.abs(sumaRenglones - centavos(total)) > 1) {
    throw createError.validation(
      `Los renglones de la nota de crédito ($${sumaRenglones / 100}) no suman su total ($${total})`,
    );
  }

  if (tx) return registrar(tx, params);
  return prisma.$transaction((nueva) => registrar(nueva, params), { timeout: 30000 });
}

async function registrar(
  tx: Prisma.TransactionClient,
  {
    tenantId,
    usuarioId,
    empleadoId,
    sucursalId,
    proveedorId,
    compraOrigenId,
    pedidoB2BId,
    observacion,
    renglones,
    total,
    fecha: fechaNc,
  }: CrearNotaCreditoProveedorParams,
) {
  const tenantIdBigInt = BigInt(tenantId);
  const proveedorIdBigInt = BigInt(proveedorId);
  const fecha = fechaNc ?? new Date();

  await configurarTimeoutLocks(tx);

  // El proveedor es del comercio (puede estar dado de baja: la NC igual se registra)
  const proveedor = await tx.proveedor.findFirst({
    where: { Id: proveedorIdBigInt, TenantId: tenantIdBigInt },
    select: { Id: true },
  });
  if (!proveedor) throw createError.notFound("Proveedor no encontrado");

  // La compra de origen es del comercio y del mismo proveedor
  const compra = await tx.comprobante.findFirst({
    where: {
      Id: BigInt(compraOrigenId),
      TenantId: tenantIdBigInt,
      EstaEliminado: false,
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
    },
    select: { Id: true, Comprobante_Compra: { select: { ProveedorId: true } } },
  });
  if (!compra || !compra.Comprobante_Compra) throw createError.notFound("Compra no encontrada");
  if (compra.Comprobante_Compra.ProveedorId !== proveedorIdBigInt) {
    throw createError.validation("La compra de origen es de otro proveedor");
  }

  // Los artículos son del comercio (aunque hoy estén dados de baja: ya se compraron)
  const articuloIds = [...new Set(renglones.map((r) => BigInt(r.articuloId)))];
  const articulos = await tx.articulo.findMany({
    where: { Id: { in: articuloIds }, TenantId: tenantIdBigInt },
    select: { Id: true, Codigo: true, Descripcion: true, Iva: { select: { Porcentaje: true } } },
  });
  if (articulos.length !== articuloIds.length) {
    throw createError.notFound("Uno o más artículos no fueron encontrados");
  }

  const numero = await getNextNumeroComprobante(
    tenantIdBigInt,
    TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
    // Numeración por comercio (sin sucursal), igual que las compras
    null,
    tx,
  );

  const comprobante = await tx.comprobante.create({
    data: {
      EmpleadoId: empleadoId,
      UsuarioId: usuarioId,
      Fecha: fecha,
      Numero: numero,
      SubTotal: total,
      Descuento: 0,
      Total: total,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
      EstaEliminado: false,
      TenantId: tenantIdBigInt,
      SucursalId: sucursalId,
    },
  });

  await tx.comprobante_Compra.create({
    data: {
      Id: comprobante.Id,
      ProveedorId: proveedorIdBigInt,
      FechaEntrega: fecha,
      Iva27: 0,
      PrecepcionTemp: 0,
      PrecepcionPyP: 0,
      PrecepcionIva: 0,
      PrecepcionIB: 0,
      EstadoFactura: 1,
      CompraOrigenId: compra.Id,
      MueveStock: false,
      Observacion: observacion.trim().slice(0, 300),
      ...(pedidoB2BId !== undefined ? { PedidoB2BId: BigInt(pedidoB2BId) } : {}),
    },
  });

  for (const renglon of renglones) {
    const articulo = articulos.find((a) => a.Id === BigInt(renglon.articuloId))!;
    const precio = Math.round((renglon.subtotal / renglon.cantidad) * 100) / 100;
    await tx.detalleComprobante.create({
      data: {
        ComprobanteId: comprobante.Id,
        ArticuloId: articulo.Id,
        Codigo: String(articulo.Codigo),
        Descripcion: articulo.Descripcion,
        Cantidad: renglon.cantidad,
        Iva: Number(articulo.Iva?.Porcentaje ?? 0),
        Precio: precio,
        SubTotal: renglon.subtotal,
        Costo: precio,
        EstaEliminado: false,
        TenantId: tenantIdBigInt,
      },
    });
  }

  return comprobante;
}
