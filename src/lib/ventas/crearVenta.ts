import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  exigirCajaParaEscritura,
  resolverSesionCaja,
} from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import {
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createPresupuesto,
  createRemito,
  createCuentaCorrienteCliente,
  ensureConsumerFinal,
  assertTiposPagoValidos,
  assertVencimientoPagoValido,
  calcularVencimientoPago,
  tieneParteCuentaCorriente,
  type CreateComprobanteData,
  type VencimientoPagoOpcion,
} from "@/lib/services/comprobantes";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import {
  isFacturacionElectronicaHabilitada,
  type AutorizacionFiscalResultado,
} from "@/lib/services/facturacion.service";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import {
  respuestaFiscalSinEnvio,
  type CompatArca,
  type RespuestaFiscal,
} from "@/lib/facturacion/respuestaFiscal";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { disponible } from "@/lib/stock/disponible";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  comprobanteDescuentaStock,
  errorClienteFacturaA,
} from "@/lib/comprobantes/reglasVenta";

/** Transacción de Prisma que recibe el gancho `alConfirmar`. */
export type TransaccionVenta = Prisma.TransactionClient;

/**
 * Opciones del flujo que llama a `crearVenta()`. Todas están apagadas por
 * defecto: sin ellas, la venta se comporta igual que siempre (SPEC-PROV-006 R7).
 */
export interface OpcionesCrearVenta {
  /**
   * Reemplaza la regla de la Configuración del comercio: controla el stock,
   * descuenta al crear y avisa stock bajo. Sin la opción, manda la Configuración.
   */
  descuentaStock?: boolean;
  /**
   * SPEC-CTA-001 D9: vencimiento de la parte en cuenta corriente. Sin la opción,
   * el plazo del cliente (D2). Sin parte en cuenta corriente no se guarda nada (R5).
   */
  vencimientoPago?: VencimientoPagoOpcion;
  /**
   * SPEC-PROV-006 D6: reserva del propio pedido por id de artículo (`articuloId`
   * → cantidad). El control previo de stock la suma al disponible, así la reserva
   * del pedido que se factura no frena su propia venta. Con combos, el llamador
   * pasa los ids de los COMPONENTES (el control se hace por componente), no el del combo.
   */
  reservaPropia?: Map<number, number>;
  /**
   * SPEC-PROV-006 PD2: corre al empezar la transacción principal, después de
   * tomar el timeout de locks y la autorización/lock de la caja, y antes de
   * resolver el cliente, numerar, crear el comprobante y descontar stock. Si lanza,
   * la transacción se revierte entera. Sirve, por ejemplo, para liberar una reserva.
   */
  antesDeComprobante?: (tx: TransaccionVenta) => Promise<void>;
  /**
   * SPEC-PROV-006 D8: con `false`, la venta nunca queda diferida, aunque el
   * comercio use puesto de caja separado: se emite como una venta normal (con su
   * caja y sus formas de pago). Por defecto `true`, como siempre.
   */
  permitirDiferido?: boolean;
  /**
   * SPEC-PROV-006 D3: saltea el control de `ActivarCtaCte` del cliente (venta
   * contra entrega a cuenta corriente). El Consumidor Final sigue rechazado y el
   * plazo del cliente se sigue usando para el vencimiento.
   */
  permitirCtaCteSinActivar?: boolean;
}

export interface CrearVentaParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal donde se registra la venta: la función no la busca. */
  sucursalId: bigint;
  /** Body ya validado con `createComprobanteBaseSchema`. */
  datos: CreateComprobanteData;
  /** Opciones del flujo que llama (ver `OpcionesCrearVenta`). */
  opciones?: OpcionesCrearVenta;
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
 * Autoriza la escritura de la venta dentro de la transacción y devuelve la caja
 * donde se registra (undefined en la venta diferida).
 *
 * - Venta con cobro: `exigirCajaParaEscritura` (auth compartida + lock compartido
 *   de la sucursal + caja abierta + modalidad), con `caja:set` y `ventas:set`.
 * - Venta diferida: no exige caja ni `caja:set` (la toma quien cobra), pero sí
 *   toma la autorización y el lock de la sucursal para serializar el alta de la
 *   pendiente frente al cierre, y exige `ventas:set` y acceso a la sucursal.
 */
async function autorizarEscrituraVenta(
  tx: TransaccionVenta,
  params: { tenantId: bigint; usuarioId: bigint; sucursalId: bigint },
  esDiferido: boolean,
): Promise<bigint | undefined> {
  if (!esDiferido) {
    const sesion = await exigirCajaParaEscritura(tx, params, {
      permisoDominio: SET_PERMISSIONS.VENTAS,
    });
    return sesion.caja.Id;
  }

  const { autorizacion } = await resolverSesionCaja(tx, params, "escritura");
  const tienePermisoVentas =
    autorizacion.esSuperAdmin ||
    autorizacion.esAdministrador ||
    autorizacion.permisos.includes(SET_PERMISSIONS.VENTAS);
  if (
    !autorizacion.usuarioActivo ||
    !autorizacion.accesoSucursal ||
    !autorizacion.sucursalActiva ||
    !tienePermisoVentas
  ) {
    throw createError.forbidden("No tenés permiso para realizar esta operación");
  }
  return undefined;
}

/**
 * Registra una venta: valida receptor, artículos, stock y formas de pago; crea el
 * comprobante según su tipo en una sola transacción; después avisa stock bajo y
 * pide el CAE a ARCA si corresponde. Los errores de negocio se lanzan con
 * `createError.*`. Devuelve el comprobante, si es diferido, el resultado crudo de ARCA
 * (`arcaResult`, null si no se llamó o falló con una excepción) y el bloque `fiscal` con
 * el estado real (`Sí`, `Por verificar`, `No aplica`…), más `arcaCompat` con los campos de siempre.
 *
 * Caja (SPEC-CAJA-001 T07): la sesión de caja, el modo, los permisos y el lock de
 * la sucursal se resuelven DENTRO de la transacción, antes del contador. Ninguna
 * lectura previa autoriza la escritura. La venta diferida (`PuestoCajaSeparado`)
 * no exige caja abierta, pero también toma la autorización y el lock de la
 * sucursal, y no admite formas de pago (se cobran después). ARCA va después del
 * commit, sin locks.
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

  // Medios soportados (1..5), sin coerción: antes de leer o escribir nada.
  assertTiposPagoValidos(data.formasPago);

  // Un cobro de cuenta corriente (tipo 7) no se paga con más cuenta corriente
  // (CTA-PAY-02; spec 2.2.1): deuda no es dinero.
  if (
    data.tipoComprobante === TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE &&
    data.formasPago.some((fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)
  ) {
    throw createError.validation("No se puede cobrar una deuda con cuenta corriente");
  }

  // Si clienteId es null o undefined, usar 0 para Consumidor Final
  if (data.clienteId === null || data.clienteId === undefined) {
    data.clienteId = 0;
  }

  // Prepare client ID (will be resolved in transaction if 0)
  let clienteIdFinal = data.clienteId || 0;

  // Vencimiento de pago (SPEC-CTA-001): formato de la fecha pedida y cuenta
  // corriente del Consumidor Final, antes de leer o escribir nada.
  assertVencimientoPagoValido(opciones?.vencimientoPago);
  const tieneCuentaCorriente = tieneParteCuentaCorriente(data.formasPago);
  if (tieneCuentaCorriente && clienteIdFinal === 0) {
    throw createError.validation("El cliente no tiene habilitada la cuenta corriente");
  }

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

  // Validar stock si corresponde (acumulado). Se controla contra el disponible
  // (`STOCK-1`): sin reservas ni mercadería en la calle es igual al stock.
  const stockRequerido = new Map<
    number,
    {
      required: number;
      available: number;
      reserved: number;
      enCalle: number;
      permitsNegative: boolean;
      name: string;
      comboNames: string[];
    }
  >();

  // Disponible de una fila más la reserva propia del pedido (D6), si el flujo la pasa.
  const disponibleConReservaPropia = (
    fila: Parameters<typeof disponible>[0],
    articuloId: number,
  ) =>
    redondearCantidad(
      disponible(fila) + Math.max(opciones?.reservaPropia?.get(articuloId) ?? 0, 0),
    );

  for (const detalle of data.detalles) {
    if (!descuentaStock) break;
    const articulo = articulos.find((a) => Number(a.Id) === detalle.articuloId);
    if (!articulo || !articulo.DescuentaStock) continue;

    if (articulo.EsCombo && articulo.ArticulosCombo && articulo.ArticulosCombo.length > 0) {
      for (const item of articulo.ArticulosCombo) {
        const componente = item.Componente;
        if (!componente) continue;

        const compId = Number(componente.Id);
        // Mismo redondeo que el descuento de `createBaseComprobante` (PD3)
        const reqQty = redondearCantidad(detalle.cantidad * Number(item.CantidadRequerida));
        const fila = componente.ArticuloStock[0];
        const available = disponibleConReservaPropia(fila, compId);

        if (!stockRequerido.has(compId)) {
          stockRequerido.set(compId, {
            required: 0,
            available,
            reserved: Number(fila?.CantidadReservada ?? 0),
            enCalle: Number(fila?.CantidadEnCalle ?? 0),
            permitsNegative: componente.PermiteStockNegativo,
            name: componente.Descripcion,
            comboNames: [],
          });
        }

        const entry = stockRequerido.get(compId)!;
        entry.required = redondearCantidad(entry.required + reqQty);
        entry.comboNames.push(articulo.Descripcion);
      }
    } else {
      const artId = Number(articulo.Id);
      const reqQty = redondearCantidad(detalle.cantidad);
      const fila = articulo.ArticuloStock[0];
      const available = disponibleConReservaPropia(fila, artId);

      if (!stockRequerido.has(artId)) {
        stockRequerido.set(artId, {
          required: 0,
          available,
          reserved: Number(fila?.CantidadReservada ?? 0),
          enCalle: Number(fila?.CantidadEnCalle ?? 0),
          permitsNegative: articulo.PermiteStockNegativo,
          name: articulo.Descripcion,
          comboNames: [],
        });
      }

      const entry = stockRequerido.get(artId)!;
      entry.required = redondearCantidad(entry.required + reqQty);
    }
  }

  // Ejecutar la validación real con los totales consolidados. Con stock negativo
  // permitido la venta pasa, pero si se come lo reservado avisa (D25).
  const avisosStock: string[] = [];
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
    if (req.permitsNegative && req.reserved > 0 && req.available < req.required) {
      avisosStock.push(`Hay ${req.reserved} reservadas para pedidos de ${req.name}`);
    }
    if (req.permitsNegative && req.enCalle > 0 && req.available < req.required) {
      avisosStock.push(`Hay ${req.enCalle} en la calle de ${req.name}`);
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

  // Determinar si es venta diferida (PuestoCajaSeparado activo y tipo es Factura A/B/C).
  // El diferido solo depende de la Configuración: con `permitirDiferido: false` (venta
  // desde un pedido B2B, D8) esa configuración se ignora y la venta se emite normal,
  // con su caja y sus formas de pago (si no hay caja abierta, falla como cualquier venta).
  const esDiferido =
    opciones?.permitirDiferido !== false &&
    !!configuracion?.PuestoCajaSeparado &&
    (
      [
        TIPO_COMPROBANTE_VENTA.FACTURA_A,
        TIPO_COMPROBANTE_VENTA.FACTURA_B,
        TIPO_COMPROBANTE_VENTA.FACTURA_C,
      ] as number[]
    ).includes(data.tipoComprobante);

  // Una venta diferida se cobra después desde Caja: si el payload trae formas de
  // pago se rechaza antes de escribir (hoy quedaban guardadas y huérfanas).
  if (esDiferido && data.formasPago.length > 0) {
    throw createError.validation(
      "Una venta diferida no lleva formas de pago: se cobra después desde Caja",
    );
  }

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

  // Transaction
  const resultado = await prisma.$transaction(
    async (tx) => {
      // 0. Timeout de locks, autorización y lock de la caja de la sucursal. Va
      // antes que el contador: el orden de locks es único.
      await configurarTimeoutLocks(tx);
      const cajaId = await autorizarEscrituraVenta(
        tx,
        { tenantId: tenantIdBigInt, usuarioId, sucursalId },
        esDiferido,
      );

      // 0.b Gancho del flujo que llama (p. ej. liberar la reserva de un pedido):
      // antes de numerar, crear el comprobante y descontar stock. Si lanza, se
      // revierte toda la transacción.
      await opciones?.antesDeComprobante?.(tx);

      // 1. Resolver cliente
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

      // PQ2 y D2: vender a cuenta corriente exige un cliente con la cuenta
      // corriente activa (nunca el Consumidor Final); de ahí sale el plazo.
      let fechaVencimientoPago: Date | null = null;
      if (tieneCuentaCorriente) {
        const clienteCtaCte = esConsumidorFinal(cliente)
          ? null
          : await tx.persona_Cliente.findFirst({
              where: {
                Id: BigInt(clienteIdFinal),
                Persona: { TenantId: tenantIdBigInt },
              },
              select: { ActivarCtaCte: true, DiasPlazoPago: true },
            });
        // `permitirCtaCteSinActivar` (D3) saltea solo el control de `ActivarCtaCte`:
        // el Consumidor Final sigue sin cuenta corriente.
        const sinCuentaCorriente = opciones?.permitirCtaCteSinActivar
          ? !cliente || esConsumidorFinal(cliente)
          : !clienteCtaCte?.ActivarCtaCte;
        if (sinCuentaCorriente) {
          throw createError.validation("El cliente no tiene habilitada la cuenta corriente");
        }
        fechaVencimientoPago = calcularVencimientoPago({
          formasPago: data.formasPago,
          fechaComprobante: data.fecha ? new Date(data.fecha) : new Date(),
          diasPlazoPago: clienteCtaCte?.DiasPlazoPago,
          opcion: opciones?.vencimientoPago,
        });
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
            fechaVencimientoPago,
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
            fechaVencimientoPago,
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
            fechaVencimientoPago,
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
            fechaVencimientoPago,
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
            fechaVencimientoPago,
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
    },
    // Margen para el lock de caja (hasta 5 s) y el resto de la venta
    { timeout: 30000 },
  );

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

  // Integración con ARCA (Facturación Electrónica). Post-commit y sin locks: ninguna
  // falla fiscal deshace la venta; el estado real va en el bloque `fiscal`.
  let arcaResult: AutorizacionFiscalResultado | null = null;
  let respuesta: { fiscal: RespuestaFiscal; compat: CompatArca };
  if (!requiereAutorizacionAfip(data.tipoComprobante)) {
    respuesta = respuestaFiscalSinEnvio("venta", "No aplica");
  } else {
    let arcaHabilitada = false;
    let errorConfiguracion = false;
    try {
      arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantIdBigInt);
    } catch (err) {
      console.error("[ARCA] No se pudo leer la configuración fiscal:", err);
      errorConfiguracion = true;
    }

    if (errorConfiguracion) {
      respuesta = respuestaFiscalSinEnvio("venta", "No", {
        detalle: "no se pudo leer la configuración fiscal del comercio",
      });
    } else if (!arcaHabilitada) {
      respuesta = respuestaFiscalSinEnvio("venta", "No aplica", {
        mensaje: "La venta quedó registrada. El comercio no tiene ARCA habilitada.",
      });
    } else if (esDiferido) {
      // La factura se autoriza recién al cobrarla (así no se pide CAE de una venta que puede no cobrarse)
      respuesta = respuestaFiscalSinEnvio("venta", "No", {
        mensaje:
          "La venta quedó registrada; la factura se autorizará en ARCA cuando se cobre.",
      });
    } else {
      const post = await autorizarPostCommit({
        comprobanteId: resultado.Id,
        tenantId: tenantIdBigInt,
        sucursalId,
        operacion: "venta",
        usuarioId,
      });
      arcaResult = post.resultado;
      respuesta = post;
    }
  }

  return {
    comprobante: resultado,
    esDiferido,
    /** Resultado crudo de ARCA (compatibilidad). `null` si no se llamó o si lanzó una excepción. */
    arcaResult,
    /** Estado fiscal real y uniforme (SPEC-FISC-003). */
    fiscal: respuesta.fiscal,
    /** Campos de siempre (`arcaStatus`, `arcaErrores`…) calculados desde el estado real. */
    arcaCompat: respuesta.compat,
    /** Avisos de stock negativo permitido con reservas (SPEC-PROV-005 D25); `[]` si no hay. */
    avisosStock,
  };
}
