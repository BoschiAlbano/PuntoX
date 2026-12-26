import prisma from "@/DB/prisma";
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { guardarLineaDePago, validarLineasDePago } from "@/lib/pagos/lineas";
import type { OperacionPago } from "@/lib/pagos/medios";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import type { CompraInput } from "@/lib/validations/compra.schema";

/** Transacción de Prisma que recibe el gancho `alConfirmar`. */
export type TransaccionCompra = Prisma.TransactionClient;

/**
 * Renglón de la compra. `cantidadStock` es opcional y solo la usan los flujos
 * internos (recepción de un pedido B2B, SPEC-PROV-009 R2): lo que suma a
 * `ArticuloStock`, si es distinto de lo que se compró. No está en el esquema Zod
 * de `POST /api/compras`: un cliente no puede mandarla.
 */
export type DetalleCompraParams = CompraInput["detalles"][number] & {
  /** Unidades que entran al stock. Por defecto, `cantidad`. Admite 0. */
  cantidadStock?: number;
};

/** Cuerpo de la compra: el validado con `createCompraSchema`, con `cantidadStock` por renglón. */
export type DatosCompraParams = Omit<CompraInput, "detalles"> & {
  detalles: DetalleCompraParams[];
};

export interface CrearCompraParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal donde se registra la compra: la función no la busca. */
  sucursalId: bigint;
  /** Body ya validado con `createCompraSchema` (más `cantidadStock` por renglón, opcional). */
  datos: DatosCompraParams;
  /** Pedido B2B que originó la compra (se guarda en `Comprobante_Compra.PedidoB2BId`). */
  pedidoB2BId?: bigint | number;
  /** Reglas de pago que se aplican (SPEC-PAGO-001). Por defecto, las de la compra. */
  operacionPago?: Extract<OperacionPago, "COMPRA" | "RECEPCION">;
  /** Medios que valen aunque estén deshabilitados: el proveedor ya cobró con ellos (PD9). */
  mediosPermitidos?: readonly number[];
  /**
   * Observación de la compra (ej. "Factura A 0003-00004567 de Distribuidora Norte").
   * Se guarda en `Comprobante_Compra.Observacion` (hasta 300 caracteres) y también
   * en la descripción del `Movimiento` de la compra, que es lo que se ve en la
   * cuenta del proveedor.
   */
  observacion?: string;
  /**
   * Gancho opcional: corre dentro de la transacción, al final y antes de
   * confirmarla. Si lanza un error, no queda nada guardado.
   */
  alConfirmar?: (
    tx: TransaccionCompra,
    comprobante: Prisma.ComprobanteGetPayload<object>,
  ) => Promise<void>;
}

/** Medios de pago válidos (1..5). */
const TIPOS_PAGO_VALIDOS: number[] = Object.values(TIPO_PAGO);

/** Acumulador de salidas de la caja por medio. La cuenta corriente no es plata. */
const CAMPO_SALIDA_POR_MEDIO: Record<number, string> = {
  [TIPO_PAGO.EFECTIVO]: "TotalSalidaEfectivo",
  [TIPO_PAGO.TARJETA]: "TotalSalidaTarjeta",
  [TIPO_PAGO.CHEQUE]: "TotalSalidaCheque",
  [TIPO_PAGO.TRANSFERENCIA]: "TotalSalidaTransf",
};

/**
 * Registra una compra a proveedor: cabecera, renglones, suba de stock, costos,
 * listas de precios, formas de pago, caja y cuenta corriente del proveedor,
 * todo en una sola transacción. Los errores de negocio se lanzan con
 * `createError.*`. Devuelve el comprobante creado.
 *
 * Caja (SPEC-CAJA-001 T08): adentro de la transacción, primero el timeout de
 * locks, después la autorización y el lock de la caja de la sucursal (403/409) y
 * recién entonces el contador y las escrituras. La línea de cuenta corriente es
 * deuda con el proveedor, no una salida de dinero: no suma a la caja ni genera
 * DetalleCaja; se cuenta cuando se le paga.
 */
export async function crearCompra({
  tenantId,
  usuarioId,
  empleadoId,
  sucursalId,
  datos: data,
  pedidoB2BId,
  observacion,
  alConfirmar,
  operacionPago = "COMPRA",
  mediosPermitidos,
}: CrearCompraParams) {
  const tenantIdBigInt = BigInt(tenantId);

  // Verificar proveedor
  const proveedor = await prisma.proveedor.findFirst({
    where: {
      Id: BigInt(data.proveedorId),
      TenantId: tenantIdBigInt,
      EstaEliminado: false,
    },
  });
  if (!proveedor) throw createError.notFound("Proveedor no encontrado");

  // Obtener configuración del tenant
  const configuracion = await prisma.configuracion.findFirst({
    where: { TenantId: tenantIdBigInt, EstaEliminado: false },
  });
  void configuracion;

  // Medios de pago válidos (1..5): el esquema ya lo exige, esto cubre a otros callers
  if (data.formasPago.some((fp) => !TIPOS_PAGO_VALIDOS.includes(fp.tipoPago))) {
    throw createError.validation("Medio de pago inválido");
  }

  // Unidades para el stock: si vienen, tienen que ser un número >= 0 (por defecto, la cantidad)
  if (
    data.detalles.some(
      (d) =>
        d.cantidadStock !== undefined &&
        (!Number.isFinite(d.cantidadStock) || d.cantidadStock < 0),
    )
  ) {
    throw createError.validation("La cantidad para el stock no puede ser negativa");
  }

  // Buscar artículos
  const articulosIds = data.detalles.map((d) => BigInt(d.articuloId));
  const articulos = await prisma.articulo.findMany({
    where: {
      Id: { in: articulosIds },
      TenantId: tenantIdBigInt,
      EstaEliminado: false,
    },
    include: {
      Iva: true,
      Precios: true,
      ArticuloStock: { where: { SucursalId: sucursalId } },
    },
  });

  // El mismo artículo puede venir en varios renglones
  if (articulos.length !== new Set(data.detalles.map((d) => d.articuloId)).size) {
    throw createError.notFound("Uno o más artículos no fueron encontrados");
  }

  // Calcular totales
  const subtotalCompra = data.detalles.reduce(
    (sum, d) => sum + d.subtotal,
    0,
  );
  const totalFormasPago = data.formasPago.reduce(
    (sum, fp) => sum + fp.monto,
    0,
  );
  if (Math.abs(totalFormasPago - subtotalCompra) > 0.01) {
    throw createError.validation(
      `El total de formas de pago ($${totalFormasPago}) no coincide con el total ($${subtotalCompra})`,
    );
  }

  // --- TRANSACTION ---
  const resultado = await prisma.$transaction(
    async (tx) => {
      const fechaCompra = new Date(data.fecha);

      // 0. Timeout de locks, autorización y lock de la caja de la sucursal (403/409).
      // Va antes que el contador: el orden de locks es único.
      await configurarTimeoutLocks(tx);
      const { caja } = await exigirCajaParaEscritura(
        tx,
        { tenantId: tenantIdBigInt, usuarioId, sucursalId },
        { permisoDominio: SET_PERMISSIONS.COMPRAS },
      );

      // 0b. Medios habilitados, tarjetas y plataformas del comercio (SPEC-PAGO-001)
      const lineas = await validarLineasDePago(tx, data.formasPago, {
        tenantId: tenantIdBigInt,
        operacion: operacionPago,
        mediosPermitidos,
      });

      // 1. Número de comprobante
      const numero = await getNextNumeroComprobante(
        tenantIdBigInt,
        TIPO_COMPROBANTE_COMPRA.COMPRA,
        null,
        tx,
      );

      // 2. Cabecera Comprobante
      const comprobante = await tx.comprobante.create({
        data: {
          EmpleadoId: empleadoId,
          UsuarioId: usuarioId,
          Fecha: fechaCompra,
          Numero: numero,
          SubTotal: subtotalCompra,
          Descuento: 0,
          Total: subtotalCompra,
          Iva21: 0,
          Iva105: 0,
          TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
          EstaEliminado: false,
          TenantId: tenantIdBigInt,
          SucursalId: sucursalId,
        },
      });

      // 3. Comprobante_Compra (datos adicionales de compra)
      await tx.comprobante_Compra.create({
        data: {
          Id: comprobante.Id,
          ProveedorId: BigInt(data.proveedorId),
          FechaEntrega: fechaCompra,
          Iva27: 0,
          PrecepcionTemp: 0,
          PrecepcionPyP: 0,
          PrecepcionIva: 0,
          PrecepcionIB: 0,
          EstadoFactura: 1, // Pendiente
          ...(pedidoB2BId !== undefined ? { PedidoB2BId: BigInt(pedidoB2BId) } : {}),
          // La observación se guarda recortada al largo de la columna (300)
          ...(observacion?.trim() ? { Observacion: observacion.trim().slice(0, 300) } : {}),
        },
      });

      // 3b. Orden de locks (ver `productos/bajaArticulos.ts`): por artículo, Id ascendente,
      // primero la fila de `Articulo` y después `ArticuloStock`. Se toman TODAS las filas de
      // Articulo juntas, en UNA sentencia ascendente y con FOR NO KEY UPDATE (el modo del
      // `UPDATE PrecioCosto` de 4c, que choca con el FOR SHARE de los reservadores), antes de
      // tocar cualquier ArticuloStock. Sin esto, el upsert de stock (4b) retenía la fila de stock
      // y recién después pedía la de Articulo: ciclo con un reservador (Articulo SHARE → stock),
      // y renglones desordenados podían cruzarse con la baja. El orden de los renglones no cambia.
      const idsOrdenados = [...new Set(articulosIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      await tx.$queryRaw(
        Prisma.sql`SELECT "Id" FROM "Articulo"
          WHERE "Id" IN (${Prisma.join(idsOrdenados)}) AND "TenantId" = ${tenantIdBigInt}
          ORDER BY "Id" FOR NO KEY UPDATE`,
      );

      // 4. Renglones (DetalleComprobante) + Stock + Precios
      for (const detalle of data.detalles) {
        const articulo = articulos.find(
          (a) => Number(a.Id) === detalle.articuloId,
        )!;

        // 4a. Crear renglon
        await tx.detalleComprobante.create({
          data: {
            ComprobanteId: comprobante.Id,
            ArticuloId: articulo.Id,
            Codigo: detalle.codigo,
            Descripcion: detalle.descripcion,
            Cantidad: detalle.cantidad,
            Iva: Number(articulo.Iva?.Porcentaje ?? 0),
            Precio: detalle.costoUnitario,
            SubTotal: detalle.subtotal,
            Costo: detalle.costoUnitario,
            EstaEliminado: false,
            TenantId: tenantIdBigInt,
          },
        });

        // 4b. Incrementar stock (upsert: otro renglón del mismo artículo
        // puede haber creado el registro en esta misma compra). Entra
        // `cantidadStock` (lo recibido, R2 de SPEC-PROV-009); por defecto, lo comprado.
        const unidadesStock = detalle.cantidadStock ?? detalle.cantidad;
        if (unidadesStock > 0) {
          await tx.articuloStock.upsert({
            where: {
              ArticuloId_SucursalId: {
                ArticuloId: articulo.Id,
                SucursalId: sucursalId,
              },
            },
            update: { Stock: { increment: unidadesStock } },
            create: {
              ArticuloId: articulo.Id,
              SucursalId: sucursalId,
              Stock: unidadesStock,
              TenantId: tenantIdBigInt,
            },
          });
        }

        // 4c. Actualizar PrecioCosto siempre
        await tx.articulo.update({
          where: { Id: articulo.Id },
          data: { PrecioCosto: detalle.costoUnitario },
        });

        // 4d. Recalcular PreciosLista usando los porcentajes enviados por el cliente
        if (detalle.preciosListaActualizados.length > 0) {
          await Promise.all(
            detalle.preciosListaActualizados.map((pl) =>
              tx.precioLista.updateMany({
                where: {
                  ArticuloId: articulo.Id,
                  ListaPrecioId: BigInt(pl.ListaPrecioId),
                },
                data: {
                  PrecioFinal: pl.PrecioFinal,
                  PorcentajeGanancia: pl.PorcentajeGanancia,
                },
              }),
            ),
          );
        } else {
          // Fallback: recalcular desde los porcentajes existentes en DB
          for (const pl of articulo.Precios) {
            const ganancia = Number(pl.PorcentajeGanancia);
            const nuevoPrecioFinal = detalle.costoUnitario * (1 + ganancia / 100);
            await tx.precioLista.update({
              where: { Id: pl.Id },
              data: { PrecioFinal: Math.round(nuevoPrecioFinal * 100) / 100 },
            });
          }
        }
      }

      // Compra 100% a cuenta corriente: no hay acumulador que sumar, pero igual se
      // confirma que la sesión siga abierta (el Movimiento va a esta caja).
      if (data.formasPago.every((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) {
        const abierta = await tx.caja.count({
          where: { Id: caja.Id, TenantId: tenantIdBigInt, FechaCierre: null },
        });
        if (abierta === 0) {
          throw createError.conflict("La caja ya fue cerrada: no se puede registrar la compra");
        }
      }

      // 5. Una FormaPago por línea (varias del mismo medio) + salidas de caja por medio
      for (const pago of lineas) {
        await guardarLineaDePago(tx, pago, {
          tenantId: tenantIdBigInt,
          comprobanteId: comprobante.Id,
        });

        // La cuenta corriente es crédito del proveedor, no plata que sale de la caja
        if (pago.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) continue;

        // Acumulador de salida: solo si la caja sigue abierta (0 filas = 409)
        const campo = CAMPO_SALIDA_POR_MEDIO[pago.tipoPago];
        const actualizada = await tx.caja.updateMany({
          where: { Id: caja.Id, TenantId: tenantIdBigInt, FechaCierre: null },
          data: { [campo]: { increment: pago.monto } },
        });
        if (actualizada.count === 0) {
          throw createError.conflict("La caja ya fue cerrada: no se puede registrar la compra");
        }

        // Actualizar o crear DetalleCaja (registra en negativo porque es salida)
        const existingDetalle = await tx.detalleCaja.findFirst({
          where: {
            CajaId: caja.Id,
            TipoPago: pago.tipoPago,
            TenantId: tenantIdBigInt,
            EstaEliminado: false,
          },
        });
        if (existingDetalle) {
          await tx.detalleCaja.update({
            where: { Id: existingDetalle.Id },
            data: { Monto: { decrement: pago.monto } },
          });
        } else {
          await tx.detalleCaja.create({
            data: {
              CajaId: caja.Id,
              TipoPago: pago.tipoPago,
              Monto: -pago.monto,
              EstaEliminado: false,
              TenantId: tenantIdBigInt,
            },
          });
        }
      }

      // 6. Movimiento de SALIDA en caja (egreso de dinero)
      const observacionLimpia = observacion?.trim().slice(0, 400);
      const descripcionMovimiento =
        `Compra a proveedor: ${proveedor.RazonSocial} - Comprobante #${numero}` +
        (observacionLimpia ? ` - ${observacionLimpia}` : "");
      const movimiento = await tx.movimiento.create({
        data: {
          CajaId: caja.Id,
          ComprobanteId: comprobante.Id,
          UsuarioId: usuarioId,
          Monto: subtotalCompra,
          Fecha: fechaCompra,
          Descripcion: descripcionMovimiento,
          TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
          EstaEliminado: false,
          TenantId: tenantIdBigInt,
          SucursalId: sucursalId,
        },
      });

      // 7. Cta Cte Proveedor
      const hasCtaCte = data.formasPago.some(
        (fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE,
      );
      if (hasCtaCte) {
        await tx.movimiento_CuentaCorrienteProveedor.create({
          data: {
            Id: movimiento.Id,
            ProveedorId: BigInt(data.proveedorId),
          },
        });
        await tx.comprobante_CtaCteProveedor.create({
          data: {
            Id: comprobante.Id,
            ProveedorId: BigInt(data.proveedorId),
            Estado: 1, // Ej: 1 para Deuda Pendiente
          },
        });
      }

      // 8. Gancho del flujo que llama (dentro de la misma transacción)
      await alConfirmar?.(tx, comprobante);

      return comprobante;
    },
    { timeout: 30000 },
  );

  // Post-transacción: resolver notificaciones de stock bajo para artículos repuestos (fire-and-forget)
  const articuloIdsAfectados = data.detalles.map((d) =>
    BigInt(d.articuloId),
  );
  resolveStockNotifications(
    BigInt(tenantId),
    sucursalId,
    articuloIdsAfectados,
  ).catch((err) =>
    console.error(
      "[stockBajo] Error al resolver notificaciones de stock:",
      err,
    ),
  );

  return resultado;
}
