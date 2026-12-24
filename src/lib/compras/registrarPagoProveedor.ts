import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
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
import type { LineaPago, OperacionPago } from "@/lib/pagos/medios";
import { getNextNumeroComprobante } from "@/lib/services/contadores";

/** Acumulador de salidas de la caja por medio (la cuenta corriente no es plata). */
const CAMPO_SALIDA_POR_MEDIO: Record<number, string> = {
  [TIPO_PAGO.EFECTIVO]: "TotalSalidaEfectivo",
  [TIPO_PAGO.TARJETA]: "TotalSalidaTarjeta",
  [TIPO_PAGO.CHEQUE]: "TotalSalidaCheque",
  [TIPO_PAGO.TRANSFERENCIA]: "TotalSalidaTransf",
};

export interface RegistrarPagoProveedorParams {
  /**
   * Transacción en la que se registra el pago. Si no se pasa, la función abre la
   * suya (timeout de 30 s), igual que `crearCompra()`.
   */
  tx?: Prisma.TransactionClient;
  /** Comercio de la sesión (nunca del body). */
  tenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal cuya caja abierta paga (la función la resuelve y la bloquea). */
  sucursalId: bigint;
  /**
   * Proveedor al que se le paga. Quien llama valida que sea del comercio (se le
   * puede pagar deuda aunque esté dado de baja).
   */
  proveedorId: bigint | number;
  monto: number;
  /** Medios con los que se paga: efectivo, tarjeta, cheque o transferencia (nunca cuenta corriente). */
  formasPago: LineaPago[];
  /** Reglas de pago que se aplican (SPEC-PAGO-001). Por defecto, las del pago a proveedor. */
  operacionPago?: Extract<OperacionPago, "PAGO_PROVEEDOR" | "PAGO_RECEPCION">;
  /** Medios que valen aunque estén deshabilitados: el proveedor ya cobró con ellos (PD9). */
  mediosPermitidos?: readonly number[];
  /** SPEC-PROV-009: pedido B2B de origen del pago (queda en `Comprobante_CtaCteProveedor`). */
  pedidoB2BId?: bigint | number;
  /** SPEC-PROV-009 R11: cobro del proveedor que registra este pago. */
  cobroProveedorId?: bigint | number;
  /** Fecha del pago. Por defecto, ahora. */
  fecha?: Date;
}

/**
 * Registra un pago a un proveedor (comprobante tipo 9, `CTA_CORRIENTE_PROVEEDOR`):
 * baja la deuda de la cuenta corriente con el proveedor y es una salida de la
 * caja abierta de la sucursal. Cabecera, enlace con el proveedor, formas de pago,
 * acumuladores y detalle de caja, movimiento de salida y vínculo de cuenta
 * corriente, todo en una sola transacción. Errores de negocio con `createError.*`.
 *
 * Caja (SPEC-CAJA-001 T08): adentro de la transacción, primero el timeout de
 * locks, después la autorización y el lock de la caja (403/409) y recién
 * entonces el contador y las escrituras. La numeración es por comercio (sin
 * sucursal), igual que ventas y compras.
 *
 * Es el pago de `POST /api/proveedores/cta-cte`, extraído para reusarlo en
 * "Registrar pago" de la recepción en la tienda (SPEC-PROV-009 D16).
 * Devuelve el comprobante creado.
 */
export async function registrarPagoProveedor(params: RegistrarPagoProveedorParams) {
  const { tx, formasPago, monto } = params;

  // Los medios tienen que ser plata y sumar el monto: una deuda no se paga con otra deuda
  if (formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) {
    throw createError.validation("No se puede pagar una deuda con cuenta corriente");
  }
  if (formasPago.some((fp) => !(fp.tipoPago in CAMPO_SALIDA_POR_MEDIO))) {
    throw createError.validation("Medio de pago inválido");
  }
  const totalPago = formasPago.reduce((sum, fp) => sum + fp.monto, 0);
  if (Math.abs(totalPago - monto) > 0.01) {
    throw createError.validation("Los pagos no cuadran");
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
    monto,
    formasPago,
    operacionPago = "PAGO_PROVEEDOR",
    mediosPermitidos,
    pedidoB2BId,
    cobroProveedorId,
    fecha: fechaPago,
  }: RegistrarPagoProveedorParams,
) {
  const tenantIdBigInt = BigInt(tenantId);
  const fecha = fechaPago ?? new Date();

  // Timeout de locks, autorización y lock de la caja de la sucursal (403/409).
  // Va antes que el contador: el orden de locks es único.
  await configurarTimeoutLocks(tx);
  const { caja } = await exigirCajaParaEscritura(
    tx,
    { tenantId: tenantIdBigInt, usuarioId, sucursalId },
    { permisoDominio: SET_PERMISSIONS.PROVEEDORES },
  );

  const lineas = await validarLineasDePago(tx, formasPago, {
    tenantId: tenantIdBigInt,
    operacion: operacionPago,
    mediosPermitidos,
  });

  const numero = await getNextNumeroComprobante(
    tenantIdBigInt,
    TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
    // Numeración por comercio (sin sucursal), igual que ventas y compras: pasarle la
    // sucursal reiniciaría la serie histórica de pagos a proveedor.
    null,
    tx,
  );

  const comprobante = await tx.comprobante.create({
    data: {
      TenantId: tenantIdBigInt,
      UsuarioId: usuarioId,
      EmpleadoId: empleadoId,
      SucursalId: sucursalId,
      Fecha: fecha,
      Numero: numero,
      SubTotal: monto,
      Descuento: 0,
      Total: monto,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
      EstaEliminado: false,
    },
  });

  // 2. Asociar el comprobante a Cta Cte Proveedor
  await tx.comprobante_CtaCteProveedor.create({
    data: {
      Id: comprobante.Id,
      ProveedorId: BigInt(proveedorId),
      Estado: 1, // Ej: Registrado
      ...(pedidoB2BId !== undefined ? { PedidoB2BId: BigInt(pedidoB2BId) } : {}),
      ...(cobroProveedorId !== undefined ? { CobroProveedorId: BigInt(cobroProveedorId) } : {}),
    },
  });

  // 3. Crear formas de pago y descontar caja
  for (const fp of lineas) {
    if (!fp.monto) continue;

    await guardarLineaDePago(tx, fp, {
      tenantId: tenantIdBigInt,
      comprobanteId: comprobante.Id,
    });

    // Acumulador de salida: solo si la caja sigue abierta (0 filas = 409)
    const campo = CAMPO_SALIDA_POR_MEDIO[fp.tipoPago];
    const actualizada = await tx.caja.updateMany({
      where: { Id: caja.Id, TenantId: tenantIdBigInt, FechaCierre: null },
      data: { [campo]: { increment: fp.monto } },
    });
    if (actualizada.count === 0) {
      throw createError.conflict("La caja ya fue cerrada: no se puede registrar el pago");
    }

    // 4. Detalle de Caja (Registro negativo por ser Salida)
    const detalleParams = {
      CajaId: caja.Id,
      TipoPago: fp.tipoPago,
      TenantId: tenantIdBigInt,
      EstaEliminado: false,
    };

    const existingDetalle = await tx.detalleCaja.findFirst({
      where: detalleParams,
    });

    if (existingDetalle) {
      await tx.detalleCaja.update({
        where: { Id: existingDetalle.Id },
        data: { Monto: { decrement: fp.monto } }, // Decrement as it is an outflow
      });
    } else {
      await tx.detalleCaja.create({
        data: {
          ...detalleParams,
          Monto: -fp.monto,
        },
      });
    }
  }

  // 5. Movimiento de Salida (Egreso de Dinero a Favor del Prov)
  const movimiento = await tx.movimiento.create({
    data: {
      CajaId: caja.Id,
      TenantId: tenantIdBigInt,
      UsuarioId: usuarioId,
      SucursalId: sucursalId,
      ComprobanteId: comprobante.Id,
      Monto: monto,
      Fecha: fecha,
      Descripcion: `Pago Cta Cte Proveedor - Comp #${numero}`,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      EstaEliminado: false,
    },
  });

  // 6. Vinculación exclusiva a Movimiento Cta Cte Proveedor
  await tx.movimiento_CuentaCorrienteProveedor.create({
    data: {
      Id: movimiento.Id,
      ProveedorId: BigInt(proveedorId),
    },
  });

  return comprobante;
}
