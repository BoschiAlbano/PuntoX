import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { buscarCajaAbierta } from "@/lib/caja/buscarCajaAbierta";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import {
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createPresupuesto,
  createRemito,
  createCuentaCorrienteCliente,
  ensureConsumerFinal,
  type CreateComprobanteData,
} from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import {
  comprobanteDescuentaStock,
  errorClienteFacturaA,
} from "@/lib/comprobantes/reglasVenta";

/** Transacción de Prisma que recibe el gancho `alConfirmar`. */
export type TransaccionVenta = Prisma.TransactionClient;

export interface CrearVentaParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal donde se registra la venta: la función no la busca. */
  sucursalId: bigint;
  /** Body ya validado con `createComprobanteBaseSchema`. */
  datos: CreateComprobanteData;
  /**
   * Opciones del flujo que llama. `descuentaStock`, si viene, reemplaza a la
   * regla de la Configuración del comercio (control de stock, creador y aviso
   * de stock bajo). Sin la opción, manda la Configuración.
   */
  opciones?: { descuentaStock?: boolean };
  /**
   * Gancho opcional: corre dentro de la transacción, después de crear el
   * comprobante y antes de confirmarla. Si lanza un error, no queda nada
   * guardado (ni ARCA ni aviso de stock bajo).
   */
  alConfirmar?: (
    tx: TransaccionVenta,
    comprobante: Prisma.ComprobanteGetPayload<object>,
  ) => Promise<void>;
}

/**
 * Registra una venta: valida receptor, artículos, stock, formas de pago y caja;
 * crea el comprobante según su tipo en una sola transacción; después avisa
 * stock bajo y pide el CAE a ARCA si corresponde. Los errores de negocio se
 * lanzan con `createError.*`. Devuelve el comprobante, si es diferido y el
 * resultado de ARCA (null si no se autorizó).
 */
export async function crearVenta({
  tenantId,
  usuarioId,
  empleadoId,
  sucursalId,
  datos: data,
  opciones,
  alConfirmar,
}: CrearVentaParams) {
  // La Nota de Crédito se emite desde la factura, donde no hay forma de
  // asociarla a la equivocada ni de acreditar de más.
  if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO) {
    throw createError.validation(
      "La Nota de Crédito se emite desde el detalle de la factura",
    );
  }
  const tenantIdBigInt = BigInt(tenantId);

  // Si clienteId es null o undefined, usar 0 para Consumidor Final
  if (data.clienteId === null || data.clienteId === undefined) {
    data.clienteId = 0;
  }

  // Prepare client ID (will be resolved in transaction if 0)
  let clienteIdFinal = data.clienteId || 0;

  // Factura A: el cliente tiene que ser RI o monotributista y tener CUIT.
  // Si no, ARCA la rechaza y la venta quedaba guardada sin CAE.
  if (data.tipoComprobante === TIPO_COMPROBANTE_VENTA.FACTURA_A) {
    const receptor = clienteIdFinal
      ? await prisma.persona.findFirst({
          where: { Id: BigInt(clienteIdFinal), TenantId: tenantIdBigInt },
          select: {
            Dni: true,
            Persona_Cliente: {
              select: { CondicionIva: { select: { Descripcion: true } } },
            },
          },
        })
      : null;
    const errorReceptor = errorClienteFacturaA(
      receptor
        ? {
            documento: receptor.Dni,
            condicionIva: receptor.Persona_Cliente?.CondicionIva?.Descripcion,
          }
        : null,
    );
    if (errorReceptor) {
      throw createError.validation(errorReceptor);
    }
  }

  // Validar artículos y stock
  const articulosIds = data.detalles.map((d) => BigInt(d.articuloId));

  const [articulos, configuracion] = await Promise.all([
    prisma.articulo.findMany({
      where: {
        Id: { in: articulosIds },
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
      },
      include: {
        Iva: true,
        ArticuloStock: {
          where: {
            SucursalId: sucursalId,
          },
        },
        ArticulosCombo: {
          include: {
            Componente: {
              include: {
                ArticuloStock: {
                  where: { SucursalId: sucursalId },
                },
              },
            },
          },
        },
      },
    }),
    prisma.configuracion.findFirst({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
      },
    }),
  ]);

  // El mismo artículo puede venir en varios renglones
  if (articulos.length !== new Set(data.detalles.map((d) => d.articuloId)).size) {
    throw createError.notFound("Uno o más productos no fueron encontrados");
  }

  // Si el comprobante no descuenta stock (según Configuración, o según la
  // opción del flujo que llama), tampoco se controla que alcance
  const descuentaStock =
    opciones?.descuentaStock ??
    comprobanteDescuentaStock(data.tipoComprobante, configuracion);

  // Validar stock si corresponde (acumulado)
  const stockRequerido = new Map<number, { required: number; available: number; permitsNegative: boolean; name: string; comboNames: string[] }>();

  for (const detalle of data.detalles) {
    if (!descuentaStock) break;
    const articulo = articulos.find((a) => Number(a.Id) === detalle.articuloId);
    if (!articulo || !articulo.DescuentaStock) continue;

    if (articulo.EsCombo && articulo.ArticulosCombo && articulo.ArticulosCombo.length > 0) {
      for (const item of articulo.ArticulosCombo) {
        const componente = item.Componente;
        if (!componente) continue;

        const compId = Number(componente.Id);
        const reqQty = detalle.cantidad * Number(item.CantidadRequerida);
        const available = componente.ArticuloStock[0]?.Stock ? Number(componente.ArticuloStock[0].Stock) : 0;

        if (!stockRequerido.has(compId)) {
          stockRequerido.set(compId, { required: 0, available, permitsNegative: componente.PermiteStockNegativo, name: componente.Descripcion, comboNames: [] });
        }

        const entry = stockRequerido.get(compId)!;
        entry.required += reqQty;
        entry.comboNames.push(articulo.Descripcion);
      }
    } else {
      const artId = Number(articulo.Id);
      const reqQty = detalle.cantidad;
      const available = articulo.ArticuloStock[0]?.Stock ? Number(articulo.ArticuloStock[0].Stock) : 0;

      if (!stockRequerido.has(artId)) {
        stockRequerido.set(artId, { required: 0, available, permitsNegative: articulo.PermiteStockNegativo, name: articulo.Descripcion, comboNames: [] });
      }

      const entry = stockRequerido.get(artId)!;
      entry.required += reqQty;
    }
  }

  // Ejecutar la validación real con los totales consolidados
  for (const [_, req] of stockRequerido.entries()) {
    if (req.available < req.required && !req.permitsNegative) {
      // Formatear mensaje para que sea claro si el componente es parte de un combo
      const comboContext = req.comboNames.length > 0
        ? ` (requerido por: ${Array.from(new Set(req.comboNames)).join(", ")})`
        : "";

      throw createError.validation(
        `Stock insuficiente para ${req.name}${comboContext}. Requerido: ${req.required}, Disponible: ${req.available}`,
      );
    }
  }

  // Calcular totales
  const subtotal = data.detalles.reduce((sum, d) => sum + d.subtotal, 0);
  const descuento = data.descuento || 0;
  const subtotalConDescuento = subtotal - descuento;

  // Calcular IVA
  let iva21 = 0;
  let iva105 = 0;

  for (const detalle of data.detalles) {
    const articulo = articulos.find(
      (a) => Number(a.Id) === detalle.articuloId,
    );
    if (!articulo) continue;

    const porcentajeIva = Number(articulo.Iva.Porcentaje);
    const baseImponible = detalle.subtotal * (1 - (subtotal > 0 ? descuento / subtotal : 0));

    detalle.iva = porcentajeIva;
    // Guardamos el costo total del renglón (precio de costo * cantidad)
    detalle.costo = Number(articulo.PrecioCosto) * detalle.cantidad;

    if (porcentajeIva === 21) {
      iva21 += (baseImponible * 21) / 121;
      // detalle.iva = (baseImponible * 21) / 121;
    } else if (porcentajeIva === 10.5) {
      iva105 += (baseImponible * 10.5) / 110.5;
      // detalle.iva = (baseImponible * 10.5) / 110.5;
    }
  }

  const total = subtotalConDescuento;

  // Determinar si es venta diferida (PuestoCajaSeparado activo y tipo es Factura A/B/C)
  const esDiferido =
    !!configuracion?.PuestoCajaSeparado &&
    (
      [
        TIPO_COMPROBANTE_VENTA.FACTURA_A,
        TIPO_COMPROBANTE_VENTA.FACTURA_B,
        TIPO_COMPROBANTE_VENTA.FACTURA_C,
      ] as number[]
    ).includes(data.tipoComprobante);

  // Validar formas de pago (solo si no es diferido)
  const totalFormasPago = data.formasPago.reduce(
    (sum, fp) => sum + fp.monto,
    0,
  );

  if (!esDiferido && Math.abs(totalFormasPago - total) > 0.01) {
    throw createError.validation(
      `El total de formas de pago (${totalFormasPago}) no coincide con el total de la venta (${total})`,
    );
  }

  // Find Open Caja (solo si no es diferido)
  let cajaId: bigint | undefined;

  if (!esDiferido) {
    const caja = await buscarCajaAbierta({
      tenantId: tenantIdBigInt,
      usuarioId,
      sucursalId,
    });

    if (!caja) {
      throw createError.validation("No tienes una caja abierta");
    }

    cajaId = caja.Id;
  }

  if (
    data.tipoComprobante ===
      TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE &&
    !cajaId
  ) {
    throw createError.validation(
      "No tienes una caja abierta para realizar cobros en cuenta corriente.",
    );
  }

  // Transaction
  const resultado = await prisma.$transaction(async (tx) => {
    // 0. Resolver cliente
    let cliente = null;
    if (clienteIdFinal == 0) {
      clienteIdFinal = await ensureConsumerFinal(tx, tenantIdBigInt);
    } else {
      // Verificar que el cliente exista y sea de este comercio (antes no
      // se filtraba por tenant: una venta podía quedar a nombre de un
      // cliente de otro comercio y mostrar sus datos en el comprobante).
      cliente = await tx.persona.findFirst({
        where: { Id: clienteIdFinal, TenantId: tenantIdBigInt },
      });
      if (!cliente) {
        throw new Error("Cliente no encontrado");
      }
    }

    switch (data.tipoComprobante) {
      case TIPO_COMPROBANTE_VENTA.FACTURA_A: {
        // Obtener próximo número dentro de la transacción
        const numeroA = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        const comprobante = await createFacturaA(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroA,
          clienteIdFinal,
          iva21,
          iva105,
          !!descuentaStock,
          sucursalId,
          cajaId,
          esDiferido,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      case TIPO_COMPROBANTE_VENTA.FACTURA_B: {
        const numeroB = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        const comprobante = await createFacturaB(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroB,
          clienteIdFinal,
          iva21,
          iva105,
          !!descuentaStock,
          sucursalId,
          cajaId,
          esDiferido,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      case TIPO_COMPROBANTE_VENTA.FACTURA_C: {
        const numeroC = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        const comprobante = await createFacturaC(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroC,
          clienteIdFinal,
          !!descuentaStock,
          sucursalId,
          cajaId,
          esDiferido,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      case TIPO_COMPROBANTE_VENTA.PRESUPUESTO: {
        const numeroP = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        const comprobante = await createPresupuesto(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroP,
          clienteIdFinal,
          !!descuentaStock,
          sucursalId,
          cajaId,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      case TIPO_COMPROBANTE_VENTA.REMITO: {
        const numeroR = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        const comprobante = await createRemito(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroR,
          clienteIdFinal,
          !!descuentaStock,
          sucursalId,
          cajaId,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      case TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE: {
        if (!cliente) {
          throw new Error("Cliente no encontrado");
        }
        // Nota: Cuenta Corriente Cliente usa comprobante pero ¿usa numeración?
        // Revisando createCuentaCorrienteCliente... sí, usa numero.
        const numeroCC = await getNextNumeroComprobante(
          tenantIdBigInt,
          data.tipoComprobante,
          null,
          tx,
        );
        // Caja y sucursal en el orden de la firma (antes iban invertidas: E12)
        const comprobante = await createCuentaCorrienteCliente(
          tx,
          data,
          tenantIdBigInt,
          usuarioId,
          empleadoId,
          numeroCC,
          clienteIdFinal,
          cajaId!,
          sucursalId,
        );
        await alConfirmar?.(tx, comprobante);
        return comprobante;
      }
      default:
        throw new Error("Tipo de comprobante no soportado");
    }
  });

  // Post-transacción: verificar stock bajo y emitir notificaciones (fire-and-forget)
  // Solo si el comprobante descontó stock y la preferencia está habilitada
  if (descuentaStock && configuracion?.NotificacionesStockBajo !== false) {
    const affectedArticuloIds = data.detalles
      .filter((d) =>
        articulos.find((a) => Number(a.Id) === d.articuloId)?.DescuentaStock,
      )
      .map((d) => BigInt(d.articuloId));

    if (affectedArticuloIds.length > 0) {
      triggerStockBajoNotifications(
        tenantIdBigInt,
        sucursalId,
        affectedArticuloIds,
      ).catch((err) =>
        console.error("[stockBajo] Error al verificar notificaciones:", err),
      );
    }
  }

  // Integración con ARCA (Facturación Electrónica)
  let arcaResult = null;
  if (
    !esDiferido &&
    requiereAutorizacionAfip(data.tipoComprobante)
  ) {
    try {
      const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantIdBigInt);
      if (arcaHabilitada) {
        arcaResult = await autorizarComprobante(resultado.Id, tenantIdBigInt, sucursalId);
        if (!arcaResult.success) {
          console.warn(
            `[ARCA] Comprobante ${resultado.Id} rechazado:`,
            `\n  Errores: ${arcaResult.errores}`,
            `\n  Observaciones: ${arcaResult.observaciones}`,
            `\n  Resultado: ${arcaResult.resultado}`,
          );
        }
      }
    } catch (err) {
      console.error("[ARCA] Error no manejado al autorizar comprobante:", err);
    }
  }

  return { comprobante: resultado, esDiferido, arcaResult };
}
