/**
 * Pendientes para la caja de las entregas (SPEC-PROV-008, D15 y PD9).
 *
 * Cuando quien marca una parada (o anula un pedido) no puede usar la caja abierta del depósito,
 * o la factura todavía no tiene CAE, la NC y el cobro quedan como `PendienteCaja`. Acá se
 * listan y se resuelven con la caja abierta de esa sucursal (CAJA-3, CAJA-6):
 *
 * - `NC_POR_EMITIR`: emite la NC o la devolución con `acreditarComprobante(tx, …)` y, en la misma
 *   transacción, registra la baja de lo roto o vencido que esperaba con ella (R11).
 * - `COBRO_POR_REGISTRAR`: registra el recibo aplicado a la factura, hasta lo que ésta debe; lo que
 *   sobra va a un segundo recibo sin factura (R4).
 *
 * Un pendiente se resuelve una sola vez (R9). ARCA va después del commit, en quien llama: acá solo
 * se avisa si la NC emitida hay que enviarla (`notaCredito.enviarAArca`).
 */
import { z } from "zod";
import type {
  EstadoPendienteCaja,
  Prisma,
  TipoPendienteCaja,
} from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import {
  acreditarComprobante,
  type ComprobanteAcreditado,
} from "@/lib/comprobantes/acreditar";
import { disponiblesPorLinea, type PedidoNotaCredito } from "@/lib/comprobantes/notaCredito";
import { SELECT_ACREDITADO, aLineaFactura, acreditadoDe } from "@/lib/comprobantes/notaCredito.db";
import { SELECT_DEVUELTO, devueltoDe } from "@/lib/comprobantes/devolucion.db";
import { ESTADO_FACTURA, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { estadoCuentaCorriente, hoyArgentina, leerMovimientosCtaCte } from "@/lib/cuentaCorriente";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import { registrarEventoPedido } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { registrarPagoCuentaCorriente } from "@/lib/services/comprobantes";
import { bloquearContador, getNextNumeroComprobante } from "@/lib/services/contadores";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import {
  MOTIVO_BAJA_ROTURA_REPARTO,
  MOTIVO_BAJA_VENCIDO_REPARTO,
  registrarBaja,
} from "@/lib/stock/bajas";
import {
  OPCIONES_TX,
  TIPOS_FACTURA,
  aCentavos,
  cajaDelDeposito,
  itemsDeAcreditacion,
  leerOrigen,
  leerPedidoBloqueado,
  repartirFormasPago,
  validarCobro,
  type CajaDelDeposito,
  type CobroEntrega,
  type FilaEntrega,
  type FormaPagoEntrega,
  type OrigenPedido,
  type PedidoEntrega,
} from "./parada";

type Tx = Prisma.TransactionClient;
type Id = bigint | number;

// ---------------------------------------------------------------------------
// Datos guardados en el pendiente (los escribe parada.ts y anular.ts)
// ---------------------------------------------------------------------------

const renglonNcSchema = z.object({
  detalleId: z.number(),
  articuloId: z.number(),
  descripcion: z.string(),
  cantidadFacturada: z.number(),
  cantidadEntregada: z.number(),
  cantidad: z.number().positive(),
  motivo: z.string().nullable(),
});

/**
 * `Datos` de un `NC_POR_EMITIR`. Con `anulacion`, acredita el comprobante entero (D7). Con
 * `diferencia` (SPEC-PROV-009 D11), es la NC de una diferencia aceptada: al resolverla se guarda
 * en `NotaCreditoDiferenciaId` y no pisa la NC de la entrega del pedido.
 */
const datosNcSchema = z.object({
  tipo: z.enum(["nota-credito", "devolucion"]),
  comprobanteOrigenId: z.number(),
  renglones: z.array(renglonNcSchema),
  anulacion: z.boolean().optional(),
  diferencia: z.boolean().optional(),
});

const formaPagoSchema = z.object({
  tipoPago: z.number(),
  monto: z.number(),
  chequeId: z.number().optional(),
});

/** `Datos` de un `COBRO_POR_REGISTRAR`. */
const datosCobroSchema = z.object({
  monto: z.number(),
  formasPago: z.array(formaPagoSchema),
  facturaImputadaId: z.number(),
  clienteId: z.number(),
});

export type DatosNcPendiente = z.infer<typeof datosNcSchema>;
export type DatosCobroPendiente = z.infer<typeof datosCobroSchema>;

/** Lee el JSON de un pendiente; si no tiene la forma esperada es un error nuestro (500). */
function leerDatos<T extends z.ZodTypeAny>(schema: T, datos: unknown, tipo: string): z.infer<T> {
  const r = schema.safeParse(datos);
  if (!r.success) throw createError.internal(`Los datos del pendiente ${tipo} no son válidos`);
  return r.data;
}

// ---------------------------------------------------------------------------
// Emitir la NC o la devolución de un pedido (lo usan resolver y anular)
// ---------------------------------------------------------------------------

/**
 * Controles del comprobante de venta del pedido antes de acreditarlo: tiene que ser una factura
 * (NC) o un presupuesto o remito (devolución), y la factura no puede estar pendiente de cobro ni
 * anulada. Devuelve el modo de la acreditación.
 */
export function controlarOrigenAcreditable(origen: OrigenPedido): {
  esFactura: boolean;
  modo: "nota-credito" | "devolucion";
} {
  const esFactura = TIPOS_FACTURA.includes(origen.TipoComprobante);
  const esPresupuestoORemito =
    origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.PRESUPUESTO ||
    origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.REMITO;
  if (!esFactura && !esPresupuestoORemito) {
    throw createError.validation("El comprobante del pedido no se puede acreditar");
  }
  if (esFactura) {
    if (!origen.Comprobante_Factura) throw createError.notFound("Factura no encontrada");
    if (origen.Comprobante_Factura.Estado === ESTADO_FACTURA.PENDIENTE) {
      throw createError.validation(
        "La factura todavía está pendiente de cobro: cobrala antes de emitir una Nota de Crédito.",
      );
    }
    if (origen.Comprobante_Factura.Estado === ESTADO_FACTURA.ANULADO) {
      throw createError.validation("La factura está anulada.");
    }
  }
  return { esFactura, modo: esFactura ? "nota-credito" : "devolucion" };
}

/** COMP-3: una factura sin CAE, con ARCA habilitada, no se puede acreditar todavía. */
export function esperaArcaDe(
  origen: Pick<OrigenPedido, "TipoComprobante" | "FacturaElectronica">,
  arcaHabilitada: boolean,
): boolean {
  return (
    TIPOS_FACTURA.includes(origen.TipoComprobante) &&
    arcaHabilitada &&
    origen.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
  );
}

/** Todos los renglones del comprobante, enteros. */
export function itemsTotales(origen: OrigenPedido): PedidoNotaCredito[] {
  return origen.DetalleComprobante.map((l) => ({
    detalleId: Number(l.Id),
    cantidad: Number(l.Cantidad),
  }));
}

/**
 * Lo que acredita anular un pedido (D7, D27): lo que queda sin acreditar de cada renglón, después
 * de las NC o devoluciones ya emitidas (por ejemplo, la de una entrega parcial). Sin nada por
 * acreditar, la lista viene vacía. `acreditarComprobante` vuelve a controlarlo con el origen bloqueado.
 */
export async function itemsRestantes(tx: Tx, origen: OrigenPedido): Promise<PedidoNotaCredito[]> {
  const esFactura = TIPOS_FACTURA.includes(origen.TipoComprobante);
  const yaAcreditado = esFactura
    ? acreditadoDe(
        await tx.comprobante_NotaCredito.findMany({
          where: {
            ComprobanteId: origen.Id,
            Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
          },
          select: SELECT_ACREDITADO,
        }),
      )
    : devueltoDe(
        await tx.comprobante_Devolucion.findMany({
          where: {
            ComprobanteId: origen.Id,
            Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false },
          },
          select: SELECT_DEVUELTO,
        }),
      );
  const disponibles = disponiblesPorLinea(origen.DetalleComprobante.map(aLineaFactura), yaAcreditado);
  return origen.DetalleComprobante.map((l) => ({
    detalleId: Number(l.Id),
    cantidad: disponibles.get(Number(l.Id)) ?? 0,
  })).filter((i) => i.cantidad > 0);
}

export interface ParamsEmitirNc {
  tenantId: bigint;
  usuarioId: bigint;
  /** Lo que usa la acreditación: el cliente y el depósito. */
  pedido: Pick<PedidoEntrega, "PersonaClienteId" | "PersonaCliente" | "DepositoId">;
  origen: OrigenPedido;
  items: PedidoNotaCredito[];
  caja: CajaDelDeposito;
}

/**
 * Emite la NC (factura) o la devolución (presupuesto o remito) en el depósito del pedido, a cuenta
 * corriente (D6, `CTA-9`), con la caja ya tomada. Dentro de la transacción de quien llama.
 */
export async function emitirAcreditacionDePedido(
  tx: Tx,
  p: ParamsEmitirNc,
): Promise<{ comprobante: ComprobanteAcreditado; esFactura: boolean }> {
  const { esFactura, modo } = controlarOrigenAcreditable(p.origen);
  const comprobante = await acreditarComprobante(tx, {
    tipo: modo,
    origen: p.origen,
    cliente: { id: p.pedido.PersonaClienteId, persona: p.pedido.PersonaCliente.Persona },
    items: p.items,
    formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE,
    tenantId: p.tenantId,
    usuarioId: p.usuarioId,
    empleadoId: p.caja.empleadoId,
    sucursalId: p.pedido.DepositoId,
    cajaId: p.caja.cajaId,
  });
  return { comprobante, esFactura };
}

// ---------------------------------------------------------------------------
// Cobro aplicado a la factura (D8, R4)
// ---------------------------------------------------------------------------

export interface ParamsCobroEnCaja {
  tenantId: bigint;
  usuarioId: bigint;
  pedido: Pick<PedidoEntrega, "PersonaClienteId" | "DepositoId">;
  caja: CajaDelDeposito;
  facturaId: bigint;
  cobro: CobroEntrega;
  /** Medios con los que ya se cobró en la entrega: valen aunque hoy estén deshabilitados. */
  mediosPermitidos: readonly number[];
  ahora: Date;
}

export interface CobroRegistrado {
  /** Recibo aplicado a la factura (null si la factura ya no debía nada). */
  aplicadoId: number | null;
  aplicado: number;
  /** Segundo recibo, sin factura, por lo cobrado de más (R4). */
  excedenteId: number | null;
  excedente: number;
}

/**
 * Registra el cobro en la caja del depósito: lo aplicado a la factura no supera lo que ésta debe
 * hoy (ya con las NC emitidas) y lo que sobra es un segundo recibo sin factura (R4, `CTA-7`).
 */
async function registrarCobroEnCaja(tx: Tx, p: ParamsCobroEnCaja): Promise<CobroRegistrado> {
  const { pedido, caja, cobro } = p;
  const montoCentavos = aCentavos(cobro.monto);

  // R4: serializa con los demás cobros antes de leer lo que debe la factura
  await bloquearContador(tx, p.tenantId, TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE);
  const movimientos =
    (await leerMovimientosCtaCte(tx, p.tenantId, [pedido.PersonaClienteId])).get(
      pedido.PersonaClienteId.toString(),
    ) ?? [];
  const estado = estadoCuentaCorriente(movimientos, hoyArgentina(p.ahora));
  const deLaFactura = estado.estadosPago.find((e) => e.comprobanteId === Number(p.facturaId));
  const pendienteCentavos = Math.max(aCentavos(deLaFactura?.pendiente ?? 0), 0);
  const aplicadoCentavos = Math.min(montoCentavos, pendienteCentavos);
  const excedenteCentavos = montoCentavos - aplicadoCentavos;
  const [formasAplicado, formasExcedente] = repartirFormasPago(cobro.formasPago, aplicadoCentavos);

  const registrarRecibo = async (formas: FormaPagoEntrega[], centavos: number, factura?: bigint) => {
    const numero = await getNextNumeroComprobante(
      p.tenantId,
      TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      pedido.DepositoId,
      tx,
    );
    return registrarPagoCuentaCorriente(
      tx,
      p.tenantId,
      p.usuarioId,
      caja.empleadoId,
      pedido.DepositoId,
      caja.cajaId,
      Number(pedido.PersonaClienteId),
      centavos / 100,
      formas,
      numero,
      {
        operacion: "ENTREGA",
        mediosPermitidos: p.mediosPermitidos,
        ...(factura !== undefined ? { facturaImputadaId: factura } : {}),
      },
    );
  };

  const aplicado =
    aplicadoCentavos > 0 ? await registrarRecibo(formasAplicado, aplicadoCentavos, p.facturaId) : null;
  const excedente =
    excedenteCentavos > 0 ? await registrarRecibo(formasExcedente, excedenteCentavos) : null;
  return {
    aplicadoId: aplicado ? Number(aplicado.Id) : null,
    aplicado: aplicadoCentavos / 100,
    excedenteId: excedente ? Number(excedente.Id) : null,
    excedente: excedenteCentavos / 100,
  };
}

// ---------------------------------------------------------------------------
// Listar
// ---------------------------------------------------------------------------

export interface ListarPendientesParams {
  tenantId: Id;
  /** La sucursal activa de la sesión. */
  sucursalId: Id;
  /** Por defecto, los que esperan. */
  estado?: EstadoPendienteCaja;
  page?: number;
  limit?: number;
}

export interface PendienteListado {
  id: number;
  tipo: TipoPendienteCaja;
  estado: EstadoPendienteCaja;
  pedidoId: number;
  numeroPedido: string;
  cliente: string;
  paradaId: number | null;
  datos: unknown;
  /** Una NC cuya factura todavía no tiene CAE: se habilita sola cuando lo tenga (D15). */
  esperaArca: boolean;
  fechaCreacion: string;
  fechaResuelto: string | null;
  comprobanteId: number | null;
}

/** Nombre del cliente en una línea. */
function nombreDe(persona: { Nombre?: string | null; Apellido?: string | null } | null | undefined): string {
  return [persona?.Nombre, persona?.Apellido].filter(Boolean).join(" ").trim() || "Cliente";
}

/**
 * Los pendientes de la sucursal activa, del más viejo al más nuevo. "Esperando ARCA" se calcula
 * al leer: la NC se habilita sola cuando la factura tiene CAE (D15, PD9).
 */
export async function listarPendientes(params: ListarPendientesParams) {
  const tenantId = BigInt(params.tenantId);
  const sucursalId = BigInt(params.sucursalId);
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(params.limit ?? 20)));
  const where = {
    TenantId: tenantId,
    SucursalId: sucursalId,
    Estado: params.estado ?? ("PENDIENTE" as const),
  };

  const [total, filas] = await Promise.all([
    prisma.pendienteCaja.count({ where }),
    prisma.pendienteCaja.findMany({
      where,
      orderBy: { FechaCreacion: "asc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        Tipo: true,
        Estado: true,
        PedidoId: true,
        ParadaId: true,
        Datos: true,
        EsperaArca: true,
        FechaCreacion: true,
        FechaResuelto: true,
        ComprobanteId: true,
        Pedido: {
          select: {
            NumeroPedido: true,
            PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
          },
        },
      },
    }),
  ]);

  // Solo las NC que esperaban a ARCA al crearse: se mira si la factura ya tiene CAE
  const origenes = new Set<bigint>();
  for (const f of filas) {
    if (f.Tipo === "NC_POR_EMITIR" && f.EsperaArca && f.Estado === "PENDIENTE") {
      const datos = datosNcSchema.safeParse(f.Datos);
      if (datos.success) origenes.add(BigInt(datos.data.comprobanteOrigenId));
    }
  }
  const sinCae = new Set<string>();
  if (origenes.size > 0) {
    const facturas = await prisma.comprobante.findMany({
      where: { Id: { in: [...origenes] }, TenantId: tenantId },
      select: { Id: true, FacturaElectronica: { select: { Estado: true } } },
    });
    for (const c of facturas) {
      if (c.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO) {
        sinCae.add(c.Id.toString());
      }
    }
  }

  const data: PendienteListado[] = filas.map((f) => {
    const datos = f.Tipo === "NC_POR_EMITIR" ? datosNcSchema.safeParse(f.Datos) : null;
    const esperaArca =
      f.EsperaArca &&
      f.Estado === "PENDIENTE" &&
      datos?.success === true &&
      sinCae.has(String(datos.data.comprobanteOrigenId));
    return {
      id: Number(f.Id),
      tipo: f.Tipo,
      estado: f.Estado,
      pedidoId: Number(f.PedidoId),
      numeroPedido: formatearNumeroPedido(f.Pedido.NumeroPedido),
      cliente: nombreDe(f.Pedido.PersonaCliente.Persona),
      paradaId: f.ParadaId === null ? null : Number(f.ParadaId),
      datos: f.Datos,
      esperaArca,
      fechaCreacion: f.FechaCreacion.toISOString(),
      fechaResuelto: f.FechaResuelto ? f.FechaResuelto.toISOString() : null,
      comprobanteId: f.ComprobanteId === null ? null : Number(f.ComprobanteId),
    };
  });

  return {
    data,
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

// ---------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------

export interface ResolverPendienteParams {
  tenantId: Id;
  usuarioId: Id;
  /** La sucursal activa de la sesión: tiene que ser la del pendiente (CAJA-3). */
  sucursalId: Id;
  pendienteId: Id;
  /** Solo en un cobro: monto y medios corregidos si quien lo trajo cobró otra cosa (D15). */
  datos?: CobroEntrega;
}

export interface ResultadoResolver {
  pendienteId: number;
  tipo: TipoPendienteCaja;
  pedidoId: number;
  /** La NC o la devolución emitida (NC por emitir). */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    /** La ruta la envía a ARCA después del commit (no va dentro de la transacción). */
    enviarAArca: boolean;
  } | null;
  /** El cobro registrado (cobro por registrar). */
  cobro: CobroRegistrado | null;
  /** Bajas registradas junto con la NC (R11). */
  bajas: number;
}

/** Arma las filas de `itemsDeAcreditacion()` a partir de lo guardado en el pendiente. */
function filasDe(renglones: DatosNcPendiente["renglones"]): FilaEntrega[] {
  return renglones.map((r) => ({
    detalleId: BigInt(r.detalleId),
    articuloId: BigInt(r.articuloId),
    descripcion: r.descripcion,
    unidad: "",
    facturada: r.cantidadFacturada,
    entregada: r.cantidadEntregada,
    diferencia: r.cantidad,
    motivo: r.motivo as FilaEntrega["motivo"],
  }));
}

/**
 * Resuelve un pendiente con la caja abierta de su sucursal (PD9): emite la NC (con su baja) o
 * registra el cobro, todo en una transacción. 400 sin esa caja, 409 si ya estaba resuelto (R9) o
 * si la NC espera a ARCA, 404 si no es de este comercio.
 */
export async function resolverPendiente(params: ResolverPendienteParams): Promise<ResultadoResolver> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const sucursalId = BigInt(params.sucursalId);
  const pendienteId = BigInt(params.pendienteId);

  // Lectura sin locks: va antes de abrir la transacción, como en la NC de hoy
  const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantId);
  const ahora = new Date();

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);

    const pendiente = await tx.pendienteCaja.findFirst({
      where: { Id: pendienteId, TenantId: tenantId },
      select: {
        Id: true,
        Tipo: true,
        Estado: true,
        SucursalId: true,
        PedidoId: true,
        ParadaId: true,
        Datos: true,
      },
    });
    if (!pendiente) throw createError.notFound("Pendiente no encontrado");
    if (pendiente.Estado !== "PENDIENTE") {
      throw createError.conflict(
        pendiente.Estado === "RESUELTO" ? "Este pendiente ya está resuelto" : "Este pendiente fue descartado",
        { estado: pendiente.Estado },
      );
    }
    if (pendiente.SucursalId !== sucursalId) {
      throw createError.validation(
        "Este pendiente es de otra sucursal: cambiá a la sucursal del depósito para resolverlo",
      );
    }
    if (params.datos && pendiente.Tipo !== "COBRO_POR_REGISTRAR") {
      throw createError.validation("Solo un cobro por registrar se puede corregir");
    }

    const pedido = await leerPedidoBloqueado(tx, tenantId, pendiente.PedidoId);

    // CAJA-3: la caja abierta del depósito que el usuario puede usar; si no, 400
    const caja = await cajaDelDeposito(tx, tenantId, usuarioId, pendiente.SucursalId);
    if (!caja) {
      throw createError.validation(
        "Para resolverlo necesitás tener abierta la caja de este depósito: abrila o pedile a quien la tenga",
      );
    }

    // R9: se resuelve una sola vez; la gana quien lo toma primero
    const { count } = await tx.pendienteCaja.updateMany({
      where: { Id: pendiente.Id, TenantId: tenantId, Estado: "PENDIENTE" },
      data: { Estado: "RESUELTO", UsuarioResolvioId: usuarioId, FechaResuelto: ahora },
    });
    if (count === 0) throw createError.conflict("Este pendiente ya está resuelto");

    const numeroPedido = formatearNumeroPedido(pedido.NumeroPedido);
    const base = { pendienteId: Number(pendiente.Id), tipo: pendiente.Tipo, pedidoId: Number(pedido.Id) };

    // ------------------------------------------------------------------ NC o devolución
    if (pendiente.Tipo === "NC_POR_EMITIR") {
      const datos = leerDatos(datosNcSchema, pendiente.Datos, pendiente.Tipo);
      if (pedido.ComprobanteVentaId === null || BigInt(datos.comprobanteOrigenId) !== pedido.ComprobanteVentaId) {
        throw createError.conflict("El comprobante del pendiente no es el del pedido");
      }
      const origen = await leerOrigen(tx, tenantId, pedido.ComprobanteVentaId);
      const { esFactura } = controlarOrigenAcreditable(origen);
      if (esperaArcaDe(origen, arcaHabilitada)) {
        throw createError.conflict(
          "La factura todavía no está autorizada por ARCA: la nota de crédito se puede emitir cuando tenga CAE",
          { esperaArca: true },
        );
      }

      // Otra NC del pedido pudo acreditar una parte mientras este pendiente esperaba
      const restantes = await itemsRestantes(tx, origen);
      const items = datos.anulacion
        ? restantes
        : itemsDeAcreditacion(filasDe(datos.renglones), origen, restantes);
      if (items.length === 0) {
        throw createError.conflict("El comprobante ya está acreditado por completo: no queda nada por acreditar");
      }
      const { comprobante } = await emitirAcreditacionDePedido(tx, {
        tenantId,
        usuarioId,
        pedido,
        origen,
        items,
        caja,
      });

      // R11: la baja de lo roto o vencido esperaba con su NC (no hay baja al anular)
      let bajas = 0;
      if (!datos.anulacion) {
        for (const r of datos.renglones) {
          if (r.motivo !== "ROTURA" && r.motivo !== "VENCIDO") continue;
          await registrarBaja(tx, {
            tenantId,
            sucursalId: pedido.DepositoId,
            articuloId: BigInt(r.articuloId),
            cantidad: r.cantidad,
            motivo: r.motivo === "ROTURA" ? MOTIVO_BAJA_ROTURA_REPARTO : MOTIVO_BAJA_VENCIDO_REPARTO,
            usuarioId,
            observacion: numeroPedido,
          });
          bajas += 1;
        }
      }

      await tx.pedidoB2B.updateMany({
        where: { Id: pedido.Id, ProveedorTenantId: tenantId },
        data: datos.diferencia
          ? { NotaCreditoDiferenciaId: comprobante.Id }
          : { NotaCreditoId: comprobante.Id },
      });
      if (pendiente.ParadaId !== null) {
        await tx.paradaReparto.updateMany({
          where: { Id: pendiente.ParadaId, TenantId: tenantId },
          data: { NotaCreditoId: comprobante.Id },
        });
      }
      await tx.pendienteCaja.updateMany({
        where: { Id: pendiente.Id, TenantId: tenantId },
        data: { ComprobanteId: comprobante.Id },
      });
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_EMITIDA",
        usuarioId,
        comprobanteId: comprobante.Id,
        detalle: `Se emitió ${esFactura ? "la nota de crédito" : "la devolución"} por ${formatearPesos(Number(comprobante.Total))} (pendiente de caja)`,
      });

      return {
        ...base,
        notaCredito: {
          id: Number(comprobante.Id),
          numero: comprobante.Numero,
          total: Number(comprobante.Total),
          esDevolucion: !esFactura,
          enviarAArca: esFactura && arcaHabilitada,
        },
        cobro: null,
        bajas,
      };
    }

    // ------------------------------------------------------------------ cobro
    const guardado = leerDatos(datosCobroSchema, pendiente.Datos, pendiente.Tipo);
    if (pedido.ComprobanteVentaId === null || BigInt(guardado.facturaImputadaId) !== pedido.ComprobanteVentaId) {
      throw createError.conflict("La factura del pendiente no es la del pedido");
    }
    if (BigInt(guardado.clienteId) !== pedido.PersonaClienteId) {
      throw createError.conflict("El cliente del pendiente no es el del pedido");
    }
    const cobro: CobroEntrega = params.datos ?? {
      monto: guardado.monto,
      formasPago: guardado.formasPago,
    };
    validarCobro(cobro, pedido.CondicionPago);

    const registrado = await registrarCobroEnCaja(tx, {
      tenantId,
      usuarioId,
      pedido,
      caja,
      facturaId: pedido.ComprobanteVentaId,
      cobro,
      mediosPermitidos: guardado.formasPago.map((f) => f.tipoPago),
      ahora,
    });
    const reciboId = registrado.aplicadoId ?? registrado.excedenteId;
    if (reciboId !== null && pendiente.ParadaId !== null) {
      await tx.paradaReparto.updateMany({
        where: { Id: pendiente.ParadaId, TenantId: tenantId },
        data: { CobroId: BigInt(reciboId) },
      });
    }
    await tx.pendienteCaja.updateMany({
      where: { Id: pendiente.Id, TenantId: tenantId },
      data: { ComprobanteId: reciboId === null ? null : BigInt(reciboId) },
    });
    await registrarEventoPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      accion: "COBRO_REGISTRADO",
      usuarioId,
      comprobanteId: reciboId === null ? null : BigInt(reciboId),
      detalle: `Cobro de ${formatearPesos(redondear2(Number(cobro.monto)))} registrado`,
    });

    return { ...base, notaCredito: null, cobro: registrado, bajas: 0 };
  }, OPCIONES_TX);
}
