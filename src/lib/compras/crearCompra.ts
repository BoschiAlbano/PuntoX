import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { buscarCajaAbierta } from "@/lib/caja/buscarCajaAbierta";
import {
  TIPO_COMPROBANTE_COMPRA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import type { CompraInput } from "@/lib/validations/compra.schema";

/** Transacción de Prisma que recibe el gancho `alConfirmar`. */
export type TransaccionCompra = Prisma.TransactionClient;

export interface CrearCompraParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal donde se registra la compra: la función no la busca. */
  sucursalId: bigint;
  /** Body ya validado con `createCompraSchema`. */
  datos: CompraInput;
  /**
   * Gancho opcional: corre dentro de la transacción, al final y antes de
   * confirmarla. Si lanza un error, no queda nada guardado.
   */
  alConfirmar?: (
    tx: TransaccionCompra,
    comprobante: Prisma.ComprobanteGetPayload<object>,
  ) => Promise<void>;
}

/**
 * Registra una compra a proveedor: cabecera, renglones, suba de stock, costos,
 * listas de precios, formas de pago, caja y cuenta corriente del proveedor,
 * todo en una sola transacción. Los errores de negocio se lanzan con
 * `createError.*`. Devuelve el comprobante creado.
 */
export async function crearCompra({
  tenantId,
  usuarioId,
  empleadoId,
  sucursalId,
  datos: data,
  alConfirmar,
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

  // Verificar caja abierta
  const caja = await buscarCajaAbierta({
    tenantId: tenantIdBigInt,
    usuarioId,
    sucursalId,
  });
  if (!caja) throw createError.validation("No tienes una caja abierta");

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
        },
      });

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
        // puede haber creado el registro en esta misma compra)
        await tx.articuloStock.upsert({
          where: {
            ArticuloId_SucursalId: {
              ArticuloId: articulo.Id,
              SucursalId: sucursalId,
            },
          },
          update: { Stock: { increment: detalle.cantidad } },
          create: {
            ArticuloId: articulo.Id,
            SucursalId: sucursalId,
            Stock: detalle.cantidad,
            TenantId: tenantIdBigInt,
          },
        });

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

      // 5. Formas de pago + actualización Caja por tipo
      for (const pago of data.formasPago) {
        await tx.formaPago.create({
          data: {
            ComprobanteId: comprobante.Id,
            TipoPago: pago.tipoPago,
            Monto: pago.monto,
            EstaEliminado: false,
            TenantId: tenantIdBigInt,
          },
        });

        // Determinar el campo TotalSalidaXxx según el tipo de pago
        let fieldToUpdate: string | undefined;
        switch (pago.tipoPago) {
          case TIPO_PAGO.EFECTIVO:
            fieldToUpdate = "TotalSalidaEfectivo";
            break;
          case TIPO_PAGO.TARJETA:
            fieldToUpdate = "TotalSalidaTarjeta";
            break;
          case TIPO_PAGO.CHEQUE:
            fieldToUpdate = "TotalSalidaCheque";
            break;
          case TIPO_PAGO.CUENTA_CORRIENTE:
            fieldToUpdate = "TotalSalidaCtaCte";
            break;
          case TIPO_PAGO.TRANSFERENCIA:
            fieldToUpdate = "TotalSalidaTransf";
            break;
        }

        if (fieldToUpdate) {
          // Actualizar campo de salida en Caja
          await tx.caja.update({
            where: { Id: caja.Id },
            data: { [fieldToUpdate]: { increment: pago.monto } },
          });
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
      const movimiento = await tx.movimiento.create({
        data: {
          CajaId: caja.Id,
          ComprobanteId: comprobante.Id,
          UsuarioId: usuarioId,
          Monto: subtotalCompra,
          Fecha: fechaCompra,
          Descripcion: `Compra a proveedor: ${proveedor.RazonSocial} - Comprobante #${numero}`,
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
