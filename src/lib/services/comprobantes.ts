import { z } from "zod";
import { Prisma } from "../../../prisma/generated/prisma";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPOS_CREDITO_VENTA,
  TIPO_PAGO,
  ESTADO_FACTURA,
} from "@/lib/constants/comprobantes";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import { guardarLineaDePago, validarLineasDePago } from "@/lib/pagos/lineas";
import type { LineaPago, OperacionPago } from "@/lib/pagos/medios";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  CONSUMIDOR_FINAL_APELLIDO,
  CONSUMIDOR_FINAL_NOMBRE,
} from "@/lib/clientes/consumidorFinal";
import {
  fechaArgentina,
  fechaStringADb,
  sumarDias,
} from "@/lib/utils/rangoFechas";

// Types
export type TransactionClient = Omit<
  Prisma.TransactionClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

// Schemas
export const detalleComprobanteSchema = z.object({
  articuloId: z.number().int().positive(),
  codigo: z.string(),
  descripcion: z.string(),
  // A 3 decimales al entrar: control, renglón y descuento usan el mismo número (SPEC-STOCK-002, D8)
  cantidad: z.number().overwrite(redondearCantidad).positive(),
  precio: z.number().nonnegative(),
  iva: z.number().nonnegative(),
  subtotal: z.number().nonnegative(),
  costo: z.number().nonnegative().optional().default(0),
});

export const createComprobanteBaseSchema = z
  .object({
    tipoComprobante: z.number().int().min(1).max(7), // Updated range
    clienteId: z.number().int().nonnegative().nullable().optional(),
    fecha: z.string().optional(),
    descuento: z.number().nonnegative().optional().default(0),
    detalles: z.array(detalleComprobanteSchema).min(1),
    formasPago: z.array(lineaPagoSchema("VENTA")).min(0).default([]),
  })
  .refine(
    (data) => {
      const subtotal = data.detalles.reduce(
        (acc, d) => acc + d.subtotal,
        0,
      );
      const descuento = data.descuento ?? 0;
      return descuento <= subtotal;
    },
    {
      message:
        "El descuento no puede ser mayor que el subtotal de los detalles",
      path: ["descuento"],
    },
  );

export type CreateComprobanteData = z.infer<typeof createComprobanteBaseSchema>;

/**
 * Renglón de comprobante. `articuloId` null = concepto sin artículo (ej. el
 * recargo de una Nota de Débito): no mueve stock.
 */
type DetalleBase = Omit<z.infer<typeof detalleComprobanteSchema>, "articuloId"> & {
  articuloId: number | null;
};
type DatosComprobanteBase = Omit<CreateComprobanteData, "detalles"> & {
  detalles: DetalleBase[];
};

/**
 * Vencimiento que elige quien llama a `crearVenta()` (SPEC-CTA-001 D9).
 * - `PLAZO_CLIENTE` (por defecto): día del comprobante + plazo del cliente.
 * - `SIN_VENCIMIENTO`: la parte en cuenta corriente no vence hasta que se fije.
 * - `FECHA`: ese día "AAAA-MM-DD", que puede ser anterior al de la venta.
 */
export type VencimientoPagoOpcion =
  | { tipo: "PLAZO_CLIENTE" }
  | { tipo: "SIN_VENCIMIENTO" }
  | { tipo: "FECHA"; fecha: string };

/** Verdadero si alguna forma de pago es cuenta corriente. */
export function tieneParteCuentaCorriente(
  formasPago: ReadonlyArray<{ tipoPago: number }>,
): boolean {
  return formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE);
}

/**
 * Valida la opción de vencimiento antes de escribir nada: una `FECHA` tiene que
 * ser un "AAAA-MM-DD" real. Lanza 400 si no.
 */
export function assertVencimientoPagoValido(opcion?: VencimientoPagoOpcion): void {
  if (!opcion || opcion.tipo === "PLAZO_CLIENTE" || opcion.tipo === "SIN_VENCIMIENTO") {
    return;
  }
  if (opcion.tipo !== "FECHA") {
    throw createError.validation("El tipo de vencimiento de pago no es válido");
  }
  try {
    fechaStringADb(opcion.fecha);
  } catch {
    throw createError.validation(
      "La fecha de vencimiento de pago no es válida: usá el formato AAAA-MM-DD",
    );
  }
}

/**
 * Vencimiento de pago para guardar en `Comprobante.FechaVencimientoPago`
 * (SPEC-CTA-001 D2 y D9). `null` si el comprobante no tiene parte en cuenta
 * corriente (R5), si se pidió `SIN_VENCIMIENTO` o si el cliente no tiene plazo.
 * El día del comprobante se cuenta en hora Argentina (R8); plazo 0 = el mismo día.
 */
export function calcularVencimientoPago(args: {
  formasPago: ReadonlyArray<{ tipoPago: number }>;
  /** Momento del comprobante: de ahí sale el día en hora Argentina. */
  fechaComprobante: Date;
  diasPlazoPago: number | null | undefined;
  opcion?: VencimientoPagoOpcion;
}): Date | null {
  if (!tieneParteCuentaCorriente(args.formasPago)) return null;
  const opcion = args.opcion ?? { tipo: "PLAZO_CLIENTE" as const };
  assertVencimientoPagoValido(opcion);
  if (opcion.tipo === "SIN_VENCIMIENTO") return null;
  if (opcion.tipo === "FECHA") return fechaStringADb(opcion.fecha);
  if (args.diasPlazoPago === null || args.diasPlazoPago === undefined) return null;
  return fechaStringADb(
    sumarDias(fechaArgentina(args.fechaComprobante), args.diasPlazoPago),
  );
}

export async function ensureConsumerFinal(
  tx: TransactionClient,
  tenantId: bigint,
) {
  const condicionIvaConsumidorFinal = await tx.condicionIva.findFirst({
    where: {
      Descripcion: { contains: "Consumidor Final", mode: "insensitive" },
      EstaEliminado: false,
    },
  });

  let condicionIvaId = condicionIvaConsumidorFinal?.Id;

  if (!condicionIvaId) {
    const nuevaCondicionIva = await tx.condicionIva.create({
      data: {
        Descripcion: "Consumidor Final",
        EstaEliminado: false,
      },
    });
    condicionIvaId = nuevaCondicionIva.Id;
  }

  const clienteExistente = await tx.persona_Cliente.findFirst({
    where: {
      Persona: {
        TenantId: tenantId,
        Nombre: CONSUMIDOR_FINAL_NOMBRE,
        Apellido: CONSUMIDOR_FINAL_APELLIDO,
        EstaEliminado: false,
      },
    },
    include: {
      Persona: true,
    },
  });

  if (clienteExistente) {
    return Number(clienteExistente.Id);
  } else {
    // Usar una localidad dummy o por defecto
    const LOCALIDAD_DUMMY_ID = 2014010;

    // Check if dummy locality exists, if not use any
    // For now assuming it exists or catching error?
    // Ideally we should look up a valid locality ID.
    // To stay safe I'll use the ID from the original code.

    const persona = await tx.persona.create({
      data: {
        TenantId: tenantId,
        Nombre: CONSUMIDOR_FINAL_NOMBRE,
        Apellido: CONSUMIDOR_FINAL_APELLIDO,
        Direccion: "Sin dirección",
        Mail: "consumidorfinal@example.com",
        LocalidadId: BigInt(LOCALIDAD_DUMMY_ID),
        EstaEliminado: false,
      },
    });

    const cliente = await tx.persona_Cliente.create({
      data: {
        Id: persona.Id,
        CondicionIvaId: condicionIvaId!,
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
      },
    });

    return Number(cliente.Id);
  }
}

/** Medios de pago soportados (`TIPO_PAGO`, 1..5). */
const TIPOS_PAGO_VALIDOS: readonly number[] = Object.values(TIPO_PAGO);

/**
 * Exige que cada línea de pago tenga un medio soportado (1..5). Sin coerción:
 * 0, 99, decimales o desconocidos se rechazan con 400 antes de escribir, para no
 * crear FormaPago que después no suman a ningún acumulador de caja.
 */
export function assertTiposPagoValidos(
  formasPago: ReadonlyArray<{ tipoPago: number }>,
): void {
  for (const fp of formasPago) {
    if (!TIPOS_PAGO_VALIDOS.includes(fp.tipoPago)) {
      throw createError.validation(
        `Medio de pago no válido: ${fp.tipoPago}. Usá uno del 1 al 5`,
      );
    }
  }
}

/** Reglas de pago que corresponden a cada comprobante (SPEC-PAGO-001). */
function operacionDePago(tipoComprobante: number): OperacionPago {
  switch (tipoComprobante) {
    case TIPO_COMPROBANTE_VENTA.NOTA_CREDITO:
    case TIPO_COMPROBANTE_VENTA.DEVOLUCION:
      return "NOTA_CREDITO";
    case TIPO_COMPROBANTE_VENTA.NOTA_DEBITO:
      return "NOTA_DEBITO";
    case TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE:
      return "COBRO_CTA_CTE";
    default:
      return "VENTA";
  }
}

/** Campo acumulador de `Caja` según el medio y la dirección del movimiento. */
function campoAcumuladorCaja(
  tipoPago: number,
  esSalida: boolean,
): string | undefined {
  switch (tipoPago) {
    case TIPO_PAGO.EFECTIVO:
      return esSalida ? "TotalSalidaEfectivo" : "TotalEntradaEfectivo";
    case TIPO_PAGO.TARJETA:
      return esSalida ? "TotalSalidaTarjeta" : "TotalEntradaTarjeta";
    case TIPO_PAGO.CHEQUE:
      return esSalida ? "TotalSalidaCheque" : "TotalEntradaCheque";
    case TIPO_PAGO.CUENTA_CORRIENTE:
      return esSalida ? "TotalSalidaCtaCte" : "TotalEntradaCtaCte";
    case TIPO_PAGO.TRANSFERENCIA:
      return esSalida ? "TotalSalidaTransf" : "TotalEntradaTransf";
    default:
      return undefined;
  }
}

/**
 * Reclama la caja de la operación: condiciona por tenant, sucursal y
 * `FechaCierre: null` y, si hay importes, suma los acumuladores en la misma
 * sentencia. Sin filas afectadas, la caja se cerró (o no es la de esta
 * sucursal): 409 y rollback, sin escribir nada en una caja cerrada.
 *
 * Los acumuladores son proyecciones; la fuente de los importes son las FormaPago.
 */
export async function reclamarCajaAbierta(
  tx: TransactionClient,
  params: {
    cajaId: bigint;
    tenantId: bigint;
    sucursalId: bigint;
    incrementos: Record<string, number>;
  },
): Promise<void> {
  const where = {
    Id: params.cajaId,
    TenantId: params.tenantId,
    SucursalId: params.sucursalId,
    FechaCierre: null,
  };
  const campos = Object.entries(params.incrementos);
  const afectadas =
    campos.length > 0
      ? (
          await tx.caja.updateMany({
            where,
            data: Object.fromEntries(
              campos.map(([campo, monto]) => [campo, { increment: monto }]),
            ),
          })
        ).count
      : await tx.caja.count({ where });

  if (afectadas === 0) {
    throw createError.conflict(
      "La caja se cerró mientras se registraba la operación: recargá y volvé a intentar",
    );
  }
}

// Helpers
async function createBaseComprobante(
  tx: TransactionClient,
  data: DatosComprobanteBase,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  clienteId: number, // Added param
  cajaId?: bigint,
  /** Vencimiento ya calculado (D2/D9). Solo se guarda con parte en cuenta corriente (R5). */
  fechaVencimientoPago?: Date | null,
) {
  // Validaciones previas a cualquier escritura (R1, R2)
  assertTiposPagoValidos(data.formasPago);
  for (const fp of data.formasPago) {
    // D3: la deuda va siempre al cliente del comprobante
    if (
      fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE &&
      fp.clienteId != null &&
      BigInt(fp.clienteId) !== BigInt(clienteId)
    ) {
      throw createError.validation(
        "La cuenta corriente tiene que ser del cliente de la venta",
      );
    }
  }
  const formasPago = await validarLineasDePago(tx, data.formasPago, {
    tenantId,
    operacion: operacionDePago(data.tipoComprobante),
  });

  // Dirección y acumuladores de caja (Presupuesto y Remito no representan un
  // cobro real: figuran como Movimiento, pero no suman a los totales de caja
  // ni a DetalleCaja, a diferencia de una Factura, Nota de Crédito o cobro).
  // La Devolución sigue a su origen (SPEC-COMP-003 D13): deja su Movimiento de
  // salida como registro, pero tampoco resta de los totales ni del arqueo.
  // Un crédito (Nota de Crédito o Devolución) es una salida y devuelve stock.
  const esCredito = TIPOS_CREDITO_VENTA.includes(data.tipoComprobante);
  const esSalida = esCredito; // Facturas son entradas, los créditos son salidas
  const afectaTotalesCaja = !(
    [
      TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
      TIPO_COMPROBANTE_VENTA.REMITO,
      TIPO_COMPROBANTE_VENTA.DEVOLUCION,
    ] as number[]
  ).includes(data.tipoComprobante);

  // Si el comprobante descontó stock al emitirse (SPEC-COMP-003 D9): lo usan
  // la Nota de Crédito y la Devolución para devolver stock solo si lo descontó.
  const guardaDescontoStock = (
    [
      TIPO_COMPROBANTE_VENTA.FACTURA_A,
      TIPO_COMPROBANTE_VENTA.FACTURA_B,
      TIPO_COMPROBANTE_VENTA.FACTURA_C,
      TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
      TIPO_COMPROBANTE_VENTA.REMITO,
    ] as number[]
  ).includes(data.tipoComprobante);

  // Se suma por campo: varias líneas del mismo medio son filas FormaPago
  // distintas, pero el acumulador sube una sola vez por sentencia.
  const incrementosCaja: Record<string, number> = {};
  for (const fp of afectaTotalesCaja ? data.formasPago : []) {
    if (!fp.monto) continue;
    const campo = campoAcumuladorCaja(fp.tipoPago, esSalida);
    if (campo) incrementosCaja[campo] = (incrementosCaja[campo] ?? 0) + fp.monto;
  }

  // La caja se reclama antes que el comprobante (orden de escritura: Caja,
  // Comprobante, FormaPago, Movimiento). Si se cerró, 409 sin escribir nada.
  if (cajaId) {
    await reclamarCajaAbierta(tx, {
      cajaId,
      tenantId,
      sucursalId,
      incrementos: incrementosCaja,
    });
  }

  // Totals
  const subtotal = data.detalles.reduce((sum, d) => sum + d.subtotal, 0);
  const descuento = data.descuento || 0;
  const subtotalConDescuento = subtotal - descuento;

  // IVA Calc (Placeholder, passed values should be prioritized if we added them to schema)

  const total = subtotalConDescuento;
  const fecha = data.fecha ? new Date(data.fecha) : new Date();
  const vencimientoPago =
    fechaVencimientoPago && tieneParteCuentaCorriente(data.formasPago)
      ? fechaVencimientoPago
      : null;

  const comprobante = await tx.comprobante.create({
    data: {
      ...(vencimientoPago ? { FechaVencimientoPago: vencimientoPago } : {}),
      TenantId: tenantId,
      EmpleadoId: empleadoId,
      UsuarioId: usuarioId,
      SucursalId: sucursalId,
      Fecha: fecha,
      Numero: numero,
      SubTotal: subtotal,
      Descuento: descuento,
      Total: total,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: data.tipoComprobante,
      ...(guardaDescontoStock ? { DescontoStock: descuentaStock } : {}),
      EstaEliminado: false,
    },
  });

  // Fetch articles for stock handling
  const articleIds = data.detalles
    .filter((d) => d.articuloId !== null)
    .map((d) => BigInt(d.articuloId!));
  const articulos = await tx.articulo.findMany({
    where: { Id: { in: articleIds }, TenantId: tenantId },
    select: { 
      Id: true,
      Descripcion: true,
      DescuentaStock: true,
      PermiteStockNegativo: true,
      EsCombo: true,
      ArticulosCombo: {
        select: {
          ComponenteId: true,
          CantidadRequerida: true,
          Componente: {
            select: { Descripcion: true, PermiteStockNegativo: true },
          },
        }
      }
    },
  });

  /**
   * Descuenta stock de forma atómica. Si el artículo no permite stock negativo,
   * el `UPDATE` condicional exige que alcance el **disponible** (`Stock -
   * CantidadReservada - CantidadEnCalle >= cantidad`, SPEC-PROV-005 PD2, `STOCK-1`): dos ventas simultáneas no
   * dejan el stock en negativo ni se llevan lo reservado por un pedido. Sin
   * reservas es lo mismo que `Stock >= cantidad`. Sin filas afectadas se revierte
   * la transacción (INV-01).
   */
  const descontarStock = async (
    articuloId: bigint,
    cantidad: number,
    permiteNegativo: boolean,
    descripcion: string,
  ) => {
    if (!permiteNegativo) {
      const filas = await tx.$executeRaw`
        UPDATE "ArticuloStock"
        SET "Stock" = "Stock" - ${cantidad}::numeric, "FechaActualizacion" = now()
        WHERE "TenantId" = ${tenantId}
          AND "ArticuloId" = ${articuloId}
          AND "SucursalId" = ${sucursalId}
          AND "Stock" - "CantidadReservada" - "CantidadEnCalle" >= ${cantidad}::numeric`;
      if (filas === 0) {
        throw createError.validation(`Stock insuficiente para ${descripcion}`);
      }
      return;
    }
    await tx.articuloStock.upsert({
      where: {
        ArticuloId_SucursalId: { ArticuloId: articuloId, SucursalId: sucursalId },
      },
      update: { Stock: { decrement: cantidad } },
      create: {
        ArticuloId: articuloId,
        SucursalId: sucursalId,
        TenantId: tenantId,
        Stock: -cantidad,
      },
    });
  };

  // Create Details & Update Stock
  for (const detalle of data.detalles) {
    await tx.detalleComprobante.create({
      data: {
        TenantId: tenantId,
        ComprobanteId: comprobante.Id,
        ArticuloId: detalle.articuloId === null ? null : BigInt(detalle.articuloId),
        Codigo: detalle.codigo,
        Descripcion: detalle.descripcion,
        Cantidad: detalle.cantidad,
        Iva: detalle.iva,
        Precio: detalle.precio,
        SubTotal: detalle.subtotal,
        Costo: detalle.costo || 0,
        EstaEliminado: false,
      },
    });

    if (descuentaStock && detalle.articuloId !== null) {
      const articuloId = BigInt(detalle.articuloId);
      const art = articulos.find((a) => a.Id === articuloId);
      if (art && art.DescuentaStock) {
        if (art.EsCombo && art.ArticulosCombo && art.ArticulosCombo.length > 0) {
          // Si es combo, descontar stock a sus componentes
          for (const componente of art.ArticulosCombo) {
            // Venta y devolución usan el mismo número que el control previo (PD3)
            const cantidadDescontar = redondearCantidad(
              detalle.cantidad * Number(componente.CantidadRequerida),
            );
            if (!esCredito) {
              await descontarStock(
                componente.ComponenteId,
                cantidadDescontar,
                componente.Componente?.PermiteStockNegativo ?? false,
                `${componente.Componente?.Descripcion ?? "un componente"} (combo ${art.Descripcion})`,
              );
              continue;
            }
            await tx.articuloStock.upsert({
              where: {
                ArticuloId_SucursalId: {
                  ArticuloId: componente.ComponenteId,
                  SucursalId: sucursalId,
                },
              },
              update: {
                Stock: {
                  increment: cantidadDescontar,
                },
              },
              create: {
                ArticuloId: componente.ComponenteId,
                SucursalId: sucursalId,
                TenantId: tenantId,
                Stock: cantidadDescontar,
              },
            });
          }
        } else {
          // Si no es combo, descontar normalmente
          if (!esCredito) {
            await descontarStock(
              art.Id,
              detalle.cantidad,
              art.PermiteStockNegativo,
              art.Descripcion,
            );
          } else {
            await tx.articuloStock.upsert({
              where: {
                ArticuloId_SucursalId: {
                  ArticuloId: art.Id,
                  SucursalId: sucursalId,
                },
              },
              update: {
                Stock: {
                  increment: detalle.cantidad,
                },
              },
              create: {
                ArticuloId: art.Id,
                SucursalId: sucursalId,
                TenantId: tenantId,
                Stock: detalle.cantidad,
              },
            });
          }
        }
      }
    }
  }

  // Create FormasPago
  for (const formaPago of formasPago) {
    const fp = await guardarLineaDePago(tx, formaPago, {
      tenantId,
      comprobanteId: comprobante.Id,
    });

    if (formaPago.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) {
      await tx.formaPago_CtaCte.create({
        data: {
          Id: fp.Id,
          ClienteId: BigInt(clienteId), // Siempre el cliente del comprobante (D3)
        },
      });
    } else if (formaPago.tipoPago === TIPO_PAGO.CHEQUE && formaPago.chequeId) {
      await tx.formaPago_Cheque.create({
        data: {
          Id: fp.Id,
          ChequeId: BigInt(formaPago.chequeId),
        },
      });
    }
  }

  // Create Movimiento and DetalleCaja if cajaId provided
  let movimiento;

  if (cajaId) {
    const tipoMovimiento = esSalida ? 2 : 1;

    let descripcionMov = `Venta - Comp #${numero}`;
    if (
      data.tipoComprobante === TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE
    ) {
      descripcionMov = `Pago Cta Cte - Comp #${numero}`;
    } else if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO) {
      descripcionMov = `Nota Crédito - Comp #${numero}`;
    } else if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.DEVOLUCION) {
      descripcionMov = `Devolución - Comp #${numero}`;
    } else if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO) {
      descripcionMov = `Nota Débito - Comp #${numero}`;
    } else if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.PRESUPUESTO) {
      descripcionMov = `Presupuesto - Comp #${numero}`;
    } else if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.REMITO) {
      descripcionMov = `Remito - Comp #${numero}`;
    }

    movimiento = await tx.movimiento.create({
      data: {
        CajaId: cajaId,
        TenantId: tenantId,
        SucursalId: sucursalId,
        UsuarioId: usuarioId, // el actor autenticado, no el responsable de la caja
        ComprobanteId: comprobante.Id,
        Monto: comprobante.Total, // El movimiento refleja el total del comprobante
        Fecha: new Date(),
        Descripcion: descripcionMov,
        TipoMovimiento: tipoMovimiento,
        EstaEliminado: false,
      },
    });

    // DetalleCaja (solo si el comprobante representa plata real). Los
    // acumuladores de Caja ya se sumaron al reclamar la caja.
    for (const formaPago of afectaTotalesCaja ? data.formasPago : []) {
      if (!formaPago.monto || formaPago.monto === 0) continue;

      // Update or Create DetalleCaja
      // Check if exists
      const detalleCajaParams = {
        CajaId: cajaId,
        TipoPago: formaPago.tipoPago,
        TenantId: tenantId,
      };

      const existingDetalle = await tx.detalleCaja.findFirst({
        where: {
          ...detalleCajaParams,
          EstaEliminado: false,
        },
      });

      if (existingDetalle) {
        if (esSalida) {
          await tx.detalleCaja.update({
            where: { Id: existingDetalle.Id },
            data: { Monto: { decrement: formaPago.monto } },
          });
        } else {
          await tx.detalleCaja.update({
            where: { Id: existingDetalle.Id },
            data: { Monto: { increment: formaPago.monto } },
          });
        }
      } else {
        // Create new
        // If Salida, starts negative?
        const initialMonto = esSalida ? -formaPago.monto : formaPago.monto;
        await tx.detalleCaja.create({
          data: {
            ...detalleCajaParams,
            Monto: initialMonto,
            EstaEliminado: false,
          },
        });
      }
    }
  }

  return { comprobante, movimiento };
}

// Specific Functions

export async function createFacturaA(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  iva21: number,
  iva105: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId?: bigint,
  esDiferido?: boolean,
  /** Vencimiento de pago ya calculado (SPEC-CTA-001). */
  fechaVencimientoPago?: Date | null,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    esDiferido ? undefined : cajaId,
    fechaVencimientoPago,
  );
  // Update IVA
  await tx.comprobante.update({
    where: { Id: comprobante.Id },
    data: { Iva21: iva21, Iva105: iva105 },
  });

  await tx.comprobante_Factura.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
      Estado: esDiferido ? ESTADO_FACTURA.PENDIENTE : ESTADO_FACTURA.CONFIRMADO,
    },
  });
  // Foto de lo que se imprime: se toma con la fila del tipo ya creada.
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

export async function createFacturaB(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  iva21: number,
  iva105: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId?: bigint,
  esDiferido?: boolean,
  /** Vencimiento de pago ya calculado (SPEC-CTA-001). */
  fechaVencimientoPago?: Date | null,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    esDiferido ? undefined : cajaId,
    fechaVencimientoPago,
  );
  await tx.comprobante.update({
    where: { Id: comprobante.Id },
    data: { Iva21: iva21, Iva105: iva105 },
  });

  await tx.comprobante_Factura.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
      Estado: esDiferido ? ESTADO_FACTURA.PENDIENTE : ESTADO_FACTURA.CONFIRMADO,
    },
  });
  // Foto de lo que se imprime: se toma con la fila del tipo ya creada.
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

export async function createFacturaC(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId?: bigint,
  esDiferido?: boolean,
  /** Vencimiento de pago ya calculado (SPEC-CTA-001). */
  fechaVencimientoPago?: Date | null,
) {
  // Factura C has NO IVA discriminator usually, but the table has fields.
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    esDiferido ? undefined : cajaId,
    fechaVencimientoPago,
  );

  await tx.comprobante_Factura.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
      Estado: esDiferido ? ESTADO_FACTURA.PENDIENTE : ESTADO_FACTURA.CONFIRMADO,
    },
  });
  // Foto de lo que se imprime: se toma con la fila del tipo ya creada.
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

export async function createPresupuesto(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId?: bigint,
  /** Vencimiento de pago ya calculado (SPEC-CTA-001). */
  fechaVencimientoPago?: Date | null,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    cajaId,
    fechaVencimientoPago,
  );
  await tx.comprobante_Presupuesto.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
    },
  });
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

export async function createRemito(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId?: bigint,
  /** Vencimiento de pago ya calculado (SPEC-CTA-001). */
  fechaVencimientoPago?: Date | null,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    cajaId,
    fechaVencimientoPago,
  );
  await tx.comprobante_Remito.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
    },
  });
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

export async function createNotaCredito(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  iva21: number,
  iva105: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId: bigint | undefined,
  /** Factura que acredita (ver /api/comprobantes/nota-credito). */
  facturaAsociadaId: bigint,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId, // passed
    cajaId,
  );
  await tx.comprobante.update({
    where: { Id: comprobante.Id },
    data: { Iva21: iva21, Iva105: iva105 },
  });

  await tx.comprobante_NotaCredito.create({
    data: {
      Id: comprobante.Id,
      ComprobanteId: facturaAsociadaId,
    },
  });
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

/**
 * Devolución no fiscal de un presupuesto o remito de venta (SPEC-COMP-003).
 * Como la Nota de Crédito, suma stock (solo si `descuentaStock`) y es una salida,
 * pero no lleva IVA discriminado ni va a ARCA (R5).
 */
export async function createDevolucion(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  descuentaStock: boolean,
  sucursalId: bigint,
  cajaId: bigint | undefined,
  /** Presupuesto o remito que acredita. */
  origenId: bigint,
) {
  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    descuentaStock,
    sucursalId,
    clienteId,
    cajaId,
  );

  await tx.comprobante_Devolucion.create({
    data: {
      Id: comprobante.Id,
      ComprobanteId: origenId,
    },
  });
  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

/**
 * Nota de Débito: un recargo (intereses, gastos, diferencia de precio) sobre
 * una factura ya emitida. Es un renglón sin artículo con el concepto: no
 * mueve stock. Para la caja y la cuenta corriente cuenta como una venta
 * (entrada); la letra A/B/C la toma de la factura al enviarla a ARCA.
 */
export async function createNotaDebito(
  tx: TransactionClient,
  params: {
    tenantId: bigint;
    usuarioId: bigint;
    empleadoId: bigint;
    sucursalId: bigint;
    cajaId: bigint;
    numero: number;
    clienteId: number;
    facturaAsociadaId: bigint;
    concepto: string;
    /** Importe final, IVA incluido. */
    importe: number;
    /** Alícuota de IVA (%); 0 para comprobantes C. */
    alicuotaIva: number;
    tipoPago: number;
  },
) {
  const { importe, alicuotaIva, clienteId } = params;
  const data: DatosComprobanteBase = {
    tipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
    clienteId,
    descuento: 0,
    detalles: [
      {
        articuloId: null,
        codigo: "",
        descripcion: params.concepto,
        cantidad: 1,
        precio: importe,
        iva: alicuotaIva,
        subtotal: importe,
        costo: 0,
      },
    ],
    formasPago: [
      {
        tipoPago: params.tipoPago,
        monto: importe,
        ...(params.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE ? { clienteId } : {}),
      },
    ],
  };

  // D2: la ND a cuenta corriente vence el día de la nota + el plazo del cliente.
  // Sin parte en cuenta corriente no se lee nada (R5).
  let fechaVencimientoPago: Date | null = null;
  if (tieneParteCuentaCorriente(data.formasPago)) {
    const cliente = await tx.persona_Cliente.findFirst({
      where: { Id: BigInt(clienteId), Persona: { TenantId: params.tenantId } },
      select: { DiasPlazoPago: true },
    });
    fechaVencimientoPago = calcularVencimientoPago({
      formasPago: data.formasPago,
      fechaComprobante: new Date(),
      diasPlazoPago: cliente?.DiasPlazoPago,
    });
  }

  const { comprobante } = await createBaseComprobante(
    tx,
    data,
    params.tenantId,
    params.usuarioId,
    params.empleadoId,
    params.numero,
    false,
    params.sucursalId,
    clienteId,
    params.cajaId,
    fechaVencimientoPago,
  );

  const ivaContenido = (importe * alicuotaIva) / (100 + alicuotaIva);
  await tx.comprobante.update({
    where: { Id: comprobante.Id },
    data: {
      Iva21: alicuotaIva === 21 ? ivaContenido : 0,
      Iva105: alicuotaIva === 10.5 ? ivaContenido : 0,
    },
  });

  await tx.comprobante_NotaDebito.create({
    data: { Id: comprobante.Id, ComprobanteId: params.facturaAsociadaId },
  });
  await tomarFotoComprobante(tx, comprobante.Id, params.tenantId);
  return comprobante;
}

export async function createCuentaCorrienteCliente(
  tx: TransactionClient,
  data: CreateComprobanteData,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  numero: number,
  clienteId: number,
  cajaId: bigint,
  sucursalId: bigint,
) {
  // This is typically for a Payment Receipt on Account (Cobranza). Does it affect stock? PROBABLY NOT.
  // We pass descuentaStock=false
  // Movimiento logic is now handled in createBaseComprobante
  const { comprobante, movimiento } = await createBaseComprobante(
    tx,
    data,
    tenantId,
    usuarioId,
    empleadoId,
    numero,
    false,
    sucursalId,
    clienteId,
    cajaId,
  );

  if (!movimiento) {
    throw new Error("Error interno: no se generó el movimiento de caja.");
  }

  // Create Movimiento_CuentaCorriente
  const movCtaCte = await tx.movimiento_CuentaCorriente.create({
    data: {
      Id: movimiento.Id,
      ClienteId: BigInt(clienteId),
    },
  });

  // Link
  await tx.comprobante_CuentaCorriente.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
      MovimientoCuentaCorrienteId: movCtaCte.Id,
    },
  });

  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

interface OpcionesRecibo {
  facturaImputadaId?: bigint;
  esperaFactura?: boolean;
  /** Reglas de pago que se aplican; por defecto, las del cobro de cuenta corriente. */
  operacion?: Extract<OperacionPago, "COBRO_CTA_CTE" | "ENTREGA">;
  /** Medios que valen aunque estén deshabilitados: el dinero ya se cobró (SPEC-PAGO-001 PD9). */
  mediosPermitidos?: readonly number[];
}

/** Controles de un recibo antes de cualquier escritura (R1, R2, CTA-PAY-02). */
async function validarRecibo(
  tx: TransactionClient,
  tenantId: bigint,
  formasPago: LineaPago[],
  opciones?: OpcionesRecibo,
) {
  // Un cobro se aplica a una factura (D8) o espera la factura de un pedido (D10), no las dos
  if (opciones?.facturaImputadaId !== undefined && opciones.esperaFactura) {
    throw createError.validation(
      "Un cobro no puede aplicarse a una factura y esperar la factura de un pedido a la vez",
    );
  }
  assertTiposPagoValidos(formasPago);
  if (formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) {
    throw createError.validation(
      "No se puede cobrar una deuda con cuenta corriente: usá efectivo, tarjeta, cheque o transferencia",
    );
  }
  return validarLineasDePago(tx, formasPago, {
    tenantId,
    operacion: opciones?.operacion ?? "COBRO_CTA_CTE",
    mediosPermitidos: opciones?.mediosPermitidos,
  });
}

/** Escribe el comprobante tipo 7 y sus formas de pago. No toca ninguna caja. */
async function escribirRecibo(
  tx: TransactionClient,
  p: {
    tenantId: bigint;
    usuarioId: bigint;
    empleadoId: bigint;
    sucursalId: bigint;
    monto: number;
    lineas: Awaited<ReturnType<typeof validarLineasDePago>>;
    numero: number;
    fecha: Date;
  },
) {
  const comprobante = await tx.comprobante.create({
    data: {
      TenantId: p.tenantId,
      UsuarioId: p.usuarioId,
      EmpleadoId: p.empleadoId,
      SucursalId: p.sucursalId,
      Fecha: p.fecha,
      Numero: p.numero,
      SubTotal: p.monto,
      Descuento: 0,
      Total: p.monto,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      EstaEliminado: false,
    },
  });

  for (const fp of p.lineas) {
    const formaPago = await guardarLineaDePago(tx, fp, {
      tenantId: p.tenantId,
      comprobanteId: comprobante.Id,
    });

    if (fp.tipoPago === TIPO_PAGO.CHEQUE && fp.chequeId) {
      await tx.formaPago_Cheque.create({
        data: {
          Id: formaPago.Id,
          ChequeId: BigInt(fp.chequeId),
        },
      });
    }
  }
  return comprobante;
}

/** Suma cada línea al `DetalleCaja` de su medio, una línea a la vez. */
async function sumarDetalleCaja(
  tx: TransactionClient,
  p: { cajaId: bigint; tenantId: bigint; lineas: { tipoPago: number; monto: number }[] },
) {
  for (const fp of p.lineas) {
    if (!fp.monto) continue;

    const detalleCajaParams = {
      CajaId: p.cajaId,
      TipoPago: fp.tipoPago,
      TenantId: p.tenantId,
    };

    const existingDetalle = await tx.detalleCaja.findFirst({
      where: {
        ...detalleCajaParams,
        EstaEliminado: false,
      },
    });

    if (existingDetalle) {
      await tx.detalleCaja.update({
        where: { Id: existingDetalle.Id },
        data: { Monto: { increment: fp.monto } },
      });
    } else {
      await tx.detalleCaja.create({
        data: {
          ...detalleCajaParams,
          Monto: fp.monto,
          EstaEliminado: false,
        },
      });
    }
  }
}

/**
 * Recibo de cobro de cuenta corriente de un cliente (comprobante tipo 7), emitido e ingresado en
 * la caja en un solo paso. El de la calle va en dos: `emitirReciboARendir()` ahora e
 * `ingresarRecibosEnCaja()` al recibir la rendición (SPEC-CALLE-003 D3).
 *
 * Corre dentro de la transacción de la ruta, con la sesión de caja ya resuelta
 * (lock `caja:{tenant}:{sucursal}` tomado). La cuenta corriente es deuda, no plata:
 * cobrar deuda con medio 4 se rechaza (400) antes de escribir. Cada línea de pago es
 * una FormaPago y suma una sola vez al acumulador de su medio, aunque haya varias
 * del mismo medio. Si la caja se cerró, 409 sin cambios parciales.
 *
 * `opciones` (SPEC-CTA-001): `facturaImputadaId` aplica el cobro a esa factura (D8, la
 * ruta ya la validó) y `esperaFactura` marca un cobro que espera la factura de un pedido
 * (D10, solo flujos del portal). Las dos juntas se rechazan (400).
 */
export async function registrarPagoCuentaCorriente(
  tx: TransactionClient,
  tenantId: bigint,
  usuarioId: bigint,
  empleadoId: bigint,
  sucursalId: bigint,
  cajaId: bigint,
  clienteId: number,
  monto: number,
  formasPago: LineaPago[],
  numero: number,
  opciones?: OpcionesRecibo,
) {
  const lineas = await validarRecibo(tx, tenantId, formasPago, opciones);

  // La caja se reclama antes que el comprobante: si se cerró, 409 sin escribir nada.
  await reclamarCajaAbierta(tx, {
    cajaId,
    tenantId,
    sucursalId,
    incrementos: incrementosDeCaja(formasPago.map((fp) => ({ ...fp, esSalida: false }))),
  });

  const fecha = new Date();
  const comprobante = await escribirRecibo(tx, {
    tenantId,
    usuarioId,
    empleadoId,
    sucursalId,
    monto,
    lineas,
    numero,
    fecha,
  });

  // Movimiento de entrada (con sucursal y el actor autenticado)
  const movimiento = await tx.movimiento.create({
    data: {
      CajaId: cajaId,
      TenantId: tenantId,
      SucursalId: sucursalId,
      UsuarioId: usuarioId,
      ComprobanteId: comprobante.Id,
      Monto: monto, // Total del pago
      Fecha: fecha,
      Descripcion: `Pago Cta Cte - Comp #${numero}`,
      TipoMovimiento: 1, // Entrada
      EstaEliminado: false,
    },
  });

  await sumarDetalleCaja(tx, { cajaId, tenantId, lineas: formasPago });

  const movCtaCte = await tx.movimiento_CuentaCorriente.create({
    data: {
      Id: movimiento.Id,
      ClienteId: BigInt(clienteId),
    },
  });

  await tx.comprobante_CuentaCorriente.create({
    data: {
      Id: comprobante.Id,
      ClienteId: BigInt(clienteId),
      MovimientoCuentaCorrienteId: movCtaCte.Id,
      // Solo si vienen: la columna tiene su default (sin factura, sin espera)
      ...(opciones?.facturaImputadaId !== undefined && {
        FacturaImputadaId: opciones.facturaImputadaId,
      }),
      ...(opciones?.esperaFactura && { EsperaFactura: true }),
    },
  });

  await tomarFotoComprobante(tx, comprobante.Id, tenantId);
  return comprobante;
}

/** Junta por acumulador de `Caja`; cada línea suma una sola vez. */
function incrementosDeCaja(
  lineas: { tipoPago: number; monto: number; esSalida: boolean }[],
): Record<string, number> {
  const incrementos: Record<string, number> = {};
  for (const l of lineas) {
    if (!l.monto) continue;
    const campo = campoAcumuladorCaja(l.tipoPago, l.esSalida);
    if (campo) incrementos[campo] = (incrementos[campo] ?? 0) + l.monto;
  }
  return incrementos;
}

/**
 * Primer paso del cobro en la calle (SPEC-CALLE-003 D3): emite el recibo, que baja la deuda en el
 * momento, y lo deja en la rendición de quien cobró. No necesita ni toca ninguna caja (R2).
 */
export async function emitirReciboARendir(
  tx: TransactionClient,
  p: {
    tenantId: bigint;
    usuarioId: bigint;
    empleadoId: bigint;
    sucursalId: bigint;
    clienteId: bigint;
    rendicionId: bigint;
    monto: number;
    formasPago: LineaPago[];
    numero: number;
    /** El pedido por el que se cobró (COMP-6). */
    pedidoId?: bigint;
    facturaImputadaId?: bigint;
    /** Espera la factura de `pedidoId` (D14). */
    esperaFactura?: boolean;
    mediosPermitidos?: readonly number[];
  },
) {
  if (p.esperaFactura && p.pedidoId === undefined) {
    throw createError.validation("Un cobro que espera su factura necesita el pedido");
  }
  const lineas = await validarRecibo(tx, p.tenantId, p.formasPago, { ...p, operacion: "ENTREGA" });
  const comprobante = await escribirRecibo(tx, { ...p, lineas, fecha: new Date() });
  await tx.comprobante_CuentaCorriente.create({
    data: {
      Id: comprobante.Id,
      ClienteId: p.clienteId,
      RendicionCalleId: p.rendicionId,
      ...(p.pedidoId !== undefined && { PedidoB2BId: p.pedidoId }),
      ...(p.facturaImputadaId !== undefined && { FacturaImputadaId: p.facturaImputadaId }),
      ...(p.esperaFactura && { EsperaFactura: true }),
    },
  });
  await tomarFotoComprobante(tx, comprobante.Id, p.tenantId);
  return comprobante;
}

/** Plata que entra o sale de la caja, para sus proyecciones. */
export interface FlujoCaja {
  tipoPago: number;
  monto: number;
  esSalida: boolean;
}

/**
 * Suma flujos a los acumuladores y al `DetalleCaja` de la caja abierta, una vez por medio. La
 * fuente (FormaPago, gasto o `MovimientoRendicion`) la escribe quien llama. 409 si se cerró.
 */
export async function sumarFlujosACaja(
  tx: TransactionClient,
  p: { cajaId: bigint; tenantId: bigint; sucursalId: bigint; flujos: FlujoCaja[] },
): Promise<void> {
  const centavos = (n: number) => Math.round(n * 100) / 100;
  const incrementos = Object.fromEntries(
    Object.entries(incrementosDeCaja(p.flujos)).map(([campo, monto]) => [campo, centavos(monto)]),
  );
  await reclamarCajaAbierta(tx, { ...p, incrementos });
  const netos = new Map<number, number>();
  for (const f of p.flujos) {
    netos.set(f.tipoPago, centavos((netos.get(f.tipoPago) ?? 0) + (f.esSalida ? -f.monto : f.monto)));
  }
  await sumarDetalleCaja(tx, {
    ...p,
    lineas: [...netos].map(([tipoPago, monto]) => ({ tipoPago, monto })),
  });
}

/**
 * Segundo paso del cobro en la calle (SPEC-CALLE-003 D12): crea el movimiento de caja de cada
 * recibo, a nombre de quien cobró. En bloque: la cantidad de consultas no depende de los recibos
 * (PD7). Las proyecciones de la caja las suma quien llama, con `sumarFlujosACaja()`.
 */
export async function ingresarRecibosEnCaja(
  tx: TransactionClient,
  p: {
    tenantId: bigint;
    sucursalId: bigint;
    cajaId: bigint;
    usuarioId: bigint;
    recibos: { id: bigint; numero: number; clienteId: bigint; monto: number }[];
  },
): Promise<void> {
  if (p.recibos.length === 0) return;
  const fecha = new Date();
  const movimientos = await tx.movimiento.createManyAndReturn({
    data: p.recibos.map((r) => ({
      CajaId: p.cajaId,
      TenantId: p.tenantId,
      SucursalId: p.sucursalId,
      UsuarioId: p.usuarioId,
      ComprobanteId: r.id,
      Monto: r.monto,
      Fecha: fecha,
      Descripcion: `Pago Cta Cte - Comp #${r.numero}`,
      TipoMovimiento: 1, // Entrada
      EstaEliminado: false,
    })),
    select: { Id: true, ComprobanteId: true },
  });
  const clientes = new Map(p.recibos.map((r) => [r.id, r.clienteId]));
  await tx.movimiento_CuentaCorriente.createMany({
    data: movimientos.map((m) => ({ Id: m.Id, ClienteId: clientes.get(m.ComprobanteId)! })),
  });
  const vinculados = await tx.$executeRaw`
    UPDATE "Comprobante_CuentaCorriente" c
    SET "MovimientoCuentaCorrienteId" = m."Id"
    FROM "Movimiento" m
    WHERE m."Id" = ANY(${movimientos.map((m) => m.Id)}::bigint[])
      AND c."Id" = m."ComprobanteId"
      AND c."MovimientoCuentaCorrienteId" IS NULL`;
  // R3: un recibo que ya entró en una caja no entra en otra
  if (vinculados !== p.recibos.length) {
    throw createError.conflict("Un cobro de la rendición ya había entrado en una caja");
  }
}

// Errores.
// Falta calcular el iva en detalle de  comprobante.
