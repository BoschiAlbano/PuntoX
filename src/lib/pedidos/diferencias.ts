/**
 * El proveedor resuelve la diferencia que informó la tienda (SPEC-PROV-009, D10, D11, PD10).
 *
 * - `aceptarDiferencia()`: emite la NC (o la devolución, si la venta fue presupuesto o remito) por
 *   lo que la tienda contó de menos, con las mismas reglas que la de una parada (spec 11): en el
 *   depósito del pedido, a cuenta corriente (`CTA-9`), con `registrarBaja()` si la mercadería no
 *   volvió al depósito (`STOCK-4`) y por emitir (`PendienteCaja`) si quien acepta no puede usar la
 *   caja del depósito o la factura no tiene CAE (`CAJA-6`, `COMP-3`).
 * - `rechazarDiferencia()`: deja el comentario del proveedor y cierra la diferencia sin NC.
 *
 * Una transacción por acción (R1 de la spec 11): NC, baja, pendiente, campos del pedido y evento se
 * confirman juntos o no queda nada. Se actúa solo con `EstadoDiferencia = INFORMADA` y con el
 * pedido bloqueado (`FOR UPDATE`): una segunda aceptación o rechazo es 409. Todo filtra por el
 * comercio de la sesión (el proveedor) y **nunca escribe en el comercio de la tienda** (R4): la
 * tienda ve el resultado en los eventos del pedido y registra su NC de proveedor por su lado.
 * ARCA va después del commit, en quien llama (`notaCredito.enviarAArca`).
 */
import type { EstadoDiferenciaRecepcion, MotivoDiferenciaRecepcion, Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  MOTIVO_BAJA_ROTURA_REPARTO,
  MOTIVO_BAJA_VENCIDO_REPARTO,
  registrarBaja,
} from "@/lib/stock/bajas";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import {
  controlarOrigenAcreditable,
  emitirAcreditacionDePedido,
  esperaArcaDe,
  itemsRestantes,
} from "@/lib/entregas/pendientes";
import {
  OPCIONES_TX,
  cajaDelDeposito,
  leerOrigen,
  leerPedidoBloqueado,
  resumenDiferencias,
  type FilaEntrega,
  type OrigenPedido,
} from "@/lib/entregas/parada";
import { formatearNumeroPedido, formatearPesos } from "./numero";
import { registrarEventoPedido } from "./estado";
import type { PedidoNotaCredito } from "@/lib/comprobantes/notaCredito";
import { COMENTARIO_RECHAZO_MAX } from "@/lib/validations/pedido.schema";

type Id = bigint | number;

/** Margen para comparar cantidades con decimales. */
const TOLERANCIA = 0.0005;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface AceptarDiferenciaParams {
  /** El proveedor, de la sesión. */
  tenantId: Id;
  usuarioId: Id;
  /**
   * La sucursal activa de la sesión. No se usa para la caja: la NC sale por el depósito del pedido y
   * la caja es la de ese depósito que el usuario puede usar (CAJA-3).
   */
  sucursalId?: Id;
  pedidoId: Id;
  /** ¿La mercadería volvió al depósito? Si no, se registra una baja (D11, `STOCK-4`). */
  volvioAlDeposito: boolean;
}

export interface RechazarDiferenciaParams {
  tenantId: Id;
  usuarioId: Id;
  sucursalId?: Id;
  pedidoId: Id;
  /** Por qué se rechaza (obligatorio, hasta 500 caracteres). Lo ve la tienda. */
  comentario: string;
}

export interface ResultadoAceptarDiferencia {
  pedidoId: number;
  estadoDiferencia: "ACEPTADA";
  /** La NC o la devolución emitida en este paso, si hubo caja y CAE. */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    /** La ruta la envía a ARCA después del commit (no va dentro de la transacción). */
    enviarAArca: boolean;
  } | null;
  /** Lo que quedó esperando a la caja del depósito o a ARCA (D15 de la spec 11). */
  pendiente: { id: number; esperaArca: boolean } | null;
  /** Bajas registradas porque la mercadería no volvió al depósito. */
  bajas: number;
}

export interface ResultadoRechazarDiferencia {
  pedidoId: number;
  estadoDiferencia: "RECHAZADA";
}

/** Un renglón con diferencia: lo entregado menos lo que contó la tienda. */
interface FilaDiferencia extends FilaEntrega {
  /** Lo que contó la tienda, en unidades del proveedor. */
  recibida: number;
  /** El motivo que dio la tienda. */
  motivoRecepcion: MotivoDiferenciaRecepcion | null;
}

// ---------------------------------------------------------------------------
// Cálculos (puros)
// ---------------------------------------------------------------------------

/** Cómo se lee el estado de la diferencia en el 409 ("ya fue aceptada"). */
function textoYaResuelta(estado: EstadoDiferenciaRecepcion | null): string {
  if (estado === "ACEPTADA") return "La diferencia ya fue aceptada";
  if (estado === "RECHAZADA") return "La diferencia ya fue rechazada";
  return "Este pedido no tiene una diferencia informada por la tienda";
}

/** Solo una diferencia `INFORMADA` se acepta o se rechaza (409 si no). */
function exigirInformada(estado: EstadoDiferenciaRecepcion | null): void {
  if (estado !== "INFORMADA") {
    throw createError.conflict(textoYaResuelta(estado), { estadoDiferencia: estado });
  }
}

/** Renglón del pedido con lo que se necesita para calcular la diferencia. */
interface DetalleConRecepcion {
  Id: bigint;
  ArticuloId: bigint;
  DescripcionSnapshot: string;
  NombreUnidadVentaSnapshot: string;
  CantidadFacturada: unknown;
  CantidadEntregada: unknown;
  CantidadRecibida: unknown;
  MotivoDiferenciaRecepcion: MotivoDiferenciaRecepcion | null;
}

/**
 * Lo que hay que acreditar de cada renglón: lo entregado menos lo que contó la tienda. Lo entregado
 * es el final del renglón (un parcial ya descontó lo que cubre su NC), así que solo queda lo que no
 * cubre ninguna otra NC. Un renglón sin conteo o contado de más no tiene diferencia.
 */
export function filasDeLaDiferencia(detalles: DetalleConRecepcion[]): FilaDiferencia[] {
  const filas: FilaDiferencia[] = [];
  for (const d of detalles) {
    if (d.CantidadRecibida === null || d.CantidadRecibida === undefined) continue;
    const facturada = Number(d.CantidadFacturada);
    const entregada = d.CantidadEntregada === null || d.CantidadEntregada === undefined ? facturada : Number(d.CantidadEntregada);
    const recibida = Number(d.CantidadRecibida);
    const diferencia = redondearCantidad(Math.max(entregada - recibida, 0));
    if (diferencia <= TOLERANCIA) continue;
    filas.push({
      detalleId: d.Id,
      articuloId: d.ArticuloId,
      descripcion: d.DescripcionSnapshot,
      unidad: d.NombreUnidadVentaSnapshot,
      facturada,
      entregada,
      diferencia,
      motivo: null,
      recibida,
      motivoRecepcion: d.MotivoDiferenciaRecepcion,
    });
  }
  return filas;
}

/**
 * Pasa la diferencia (por artículo) a los renglones del comprobante de venta, con sus precios y
 * solo con lo que todavía no acreditó otra NC o devolución (`restantes`). Si el artículo está en más
 * de un renglón, empieza por el de mayor precio, como la NC de la parada.
 */
export function itemsDeLaDiferencia(
  filas: FilaDiferencia[],
  origen: OrigenPedido,
  restantes: PedidoNotaCredito[],
): PedidoNotaCredito[] {
  const disponible = new Map(restantes.map((i) => [i.detalleId, i.cantidad]));
  const porArticulo = new Map<string, number>();
  for (const f of filas) {
    const clave = f.articuloId.toString();
    porArticulo.set(clave, redondearCantidad((porArticulo.get(clave) ?? 0) + f.diferencia));
  }

  const items: PedidoNotaCredito[] = [];
  for (const [articuloId, cantidad] of porArticulo) {
    let resto = cantidad;
    const lineas = origen.DetalleComprobante.filter((l) => l.ArticuloId?.toString() === articuloId).sort(
      (a, b) => Number(b.Precio) - Number(a.Precio),
    );
    for (const linea of lineas) {
      if (resto <= TOLERANCIA) break;
      const usar = Math.min(resto, disponible.get(Number(linea.Id)) ?? 0);
      if (usar <= TOLERANCIA) continue;
      items.push({ detalleId: Number(linea.Id), cantidad: usar });
      resto = redondearCantidad(resto - usar);
    }
    if (resto > TOLERANCIA) {
      throw createError.conflict(
        "El comprobante del pedido ya no tiene la mercadería que hay que acreditar: puede que otra nota de crédito ya la haya cubierto",
      );
    }
  }
  return items;
}

/** Motivo de la baja de lo que no volvió al depósito: vencido, o rotura en reparto para el resto (D11). */
function motivoDeLaBaja(f: FilaDiferencia): string {
  return f.motivoRecepcion === "VENCIDO" ? MOTIVO_BAJA_VENCIDO_REPARTO : MOTIVO_BAJA_ROTURA_REPARTO;
}

/** `Datos` del pendiente "NC por emitir" de una diferencia: la baja espera con la NC (R11 de la spec 11). */
function datosRenglones(filas: FilaDiferencia[], volvioAlDeposito: boolean) {
  return filas.map((f) => ({
    detalleId: Number(f.detalleId),
    articuloId: Number(f.articuloId),
    descripcion: f.descripcion,
    cantidadFacturada: f.facturada,
    cantidadEntregada: f.entregada,
    cantidad: f.diferencia,
    // El resolver da de baja solo ROTURA y VENCIDO: sin baja, el renglón va sin motivo
    motivo: volvioAlDeposito ? null : f.motivoRecepcion === "VENCIDO" ? "VENCIDO" : "ROTURA",
  }));
}

// ---------------------------------------------------------------------------
// Aceptar
// ---------------------------------------------------------------------------

/**
 * Acepta la diferencia informada por la tienda y emite la NC por lo que no recibió (D11). 409 si el
 * pedido no tiene una diferencia `INFORMADA` (ya aceptada, ya rechazada o inexistente) y 404 si no
 * es del proveedor. Sin la caja del depósito, o con la factura sin CAE, la NC queda por emitir y la
 * diferencia queda aceptada igual.
 */
export async function aceptarDiferencia(params: AceptarDiferenciaParams): Promise<ResultadoAceptarDiferencia> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const pedidoId = BigInt(params.pedidoId);
  const { volvioAlDeposito } = params;

  // Lectura sin locks: va antes de abrir la transacción, como en la NC de la parada
  const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantId);

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);

    // Bloquea el pedido: dos aceptaciones (o una y un rechazo) a la vez se esperan y la segunda ve el estado nuevo
    const pedido = await leerPedidoBloqueado(tx, tenantId, pedidoId);
    exigirInformada(pedido.EstadoDiferencia);

    const filas = filasDeLaDiferencia(pedido.Detalles);
    if (filas.length === 0) {
      throw createError.conflict("No hay nada para acreditar: la tienda no contó menos de lo entregado");
    }

    // Antes de cualquier escritura de caja: el orden de locks es timeout → caja → origen → contador
    const caja = await cajaDelDeposito(tx, tenantId, usuarioId, pedido.DepositoId);
    const origen = await leerOrigen(tx, tenantId, pedido.ComprobanteVentaId);
    const { esFactura, modo } = controlarOrigenAcreditable(origen);
    const esperaArca = esperaArcaDe(origen, arcaHabilitada);
    // Solo lo que todavía no acreditó otra NC o devolución (por ejemplo, la de un parcial)
    const items = itemsDeLaDiferencia(filas, origen, await itemsRestantes(tx, origen));

    const numeroPedido = formatearNumeroPedido(pedido.NumeroPedido);
    const queAcredita = esFactura ? "la nota de crédito" : "la devolución";
    const resumen = resumenDiferencias(filas);

    let notaCredito: ResultadoAceptarDiferencia["notaCredito"] = null;
    let pendiente: ResultadoAceptarDiferencia["pendiente"] = null;
    let ncId: bigint | null = null;
    let bajas = 0;
    let textoTienda: string;

    if (caja && !esperaArca) {
      const { comprobante } = await emitirAcreditacionDePedido(tx, {
        tenantId,
        usuarioId,
        pedido,
        origen,
        items,
        caja,
      });
      ncId = comprobante.Id;
      notaCredito = {
        id: Number(comprobante.Id),
        numero: comprobante.Numero,
        total: Number(comprobante.Total),
        esDevolucion: !esFactura,
        enviarAArca: esFactura && arcaHabilitada,
      };

      // STOCK-4: si no volvió, la NC devolvió el stock al depósito y la baja lo saca (como la rotura en reparto)
      if (!volvioAlDeposito) {
        for (const f of filas) {
          await registrarBaja(tx, {
            tenantId,
            sucursalId: pedido.DepositoId,
            articuloId: f.articuloId,
            cantidad: f.diferencia,
            motivo: motivoDeLaBaja(f),
            usuarioId,
            observacion: numeroPedido,
          });
          bajas += 1;
        }
      }

      const total = formatearPesos(Number(comprobante.Total));
      textoTienda = `Se aceptó la diferencia de tu pedido ${numeroPedido} (${resumen}) y se emitió ${queAcredita} por ${total}.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_EMITIDA",
        usuarioId,
        comprobanteId: comprobante.Id,
        detalle: `Se emitió ${queAcredita} por ${total} (diferencia de la recepción: ${resumen})`,
      });
    } else {
      // D15 de la spec 11 y COMP-3: sin la caja del depósito o sin CAE, queda por emitir
      const creado = await tx.pendienteCaja.create({
        data: {
          TenantId: tenantId,
          SucursalId: pedido.DepositoId,
          Tipo: "NC_POR_EMITIR",
          PedidoId: pedido.Id,
          ParadaId: null,
          Datos: {
            tipo: modo,
            comprobanteOrigenId: Number(origen.Id),
            diferencia: true,
            renglones: datosRenglones(filas, volvioAlDeposito),
          } satisfies Prisma.InputJsonObject,
          EsperaArca: esperaArca,
          UsuarioCreadorId: usuarioId,
        },
        select: { Id: true },
      });
      pendiente = { id: Number(creado.Id), esperaArca };
      textoTienda = `Se aceptó la diferencia de tu pedido ${numeroPedido} (${resumen}). El proveedor va a emitir ${queAcredita}.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_POR_EMITIR",
        usuarioId,
        detalle: esperaArca
          ? `NC por emitir (esperando a ARCA): diferencia de la recepción, ${resumen}`
          : `NC por emitir: diferencia de la recepción, ${resumen}`,
      });
    }

    // Actualización condicional: si otro la resolvió entre medio, 409 y vuelve todo atrás
    const { count } = await tx.pedidoB2B.updateMany({
      where: { Id: pedido.Id, ProveedorTenantId: tenantId, EstadoDiferencia: "INFORMADA" },
      data: { EstadoDiferencia: "ACEPTADA", ...(ncId !== null ? { NotaCreditoDiferenciaId: ncId } : {}) },
    });
    if (count === 0) throw createError.conflict("La diferencia ya fue resuelta: actualizá el pedido");

    // Lo que ve la tienda (D23): el evento del hecho
    await registrarEventoPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      accion: "ACEPTAR_DIFERENCIA",
      usuarioId,
      comprobanteId: ncId,
      detalle: textoTienda,
    });

    return { pedidoId: Number(pedido.Id), estadoDiferencia: "ACEPTADA", notaCredito, pendiente, bajas };
  }, OPCIONES_TX);
}

// ---------------------------------------------------------------------------
// Rechazar
// ---------------------------------------------------------------------------

/**
 * Rechaza la diferencia informada por la tienda, con un comentario que ve la tienda (D11). No emite
 * nada: la deuda no cambia. 400 sin comentario, 409 si ya se resolvió y 404 si el pedido no es del
 * proveedor.
 */
export async function rechazarDiferencia(params: RechazarDiferenciaParams): Promise<ResultadoRechazarDiferencia> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const pedidoId = BigInt(params.pedidoId);

  const comentario = params.comentario?.trim() ?? "";
  if (!comentario) throw createError.validation("Indicá por qué rechazás la diferencia");
  if (comentario.length > COMENTARIO_RECHAZO_MAX) {
    throw createError.validation(`El comentario no puede superar los ${COMENTARIO_RECHAZO_MAX} caracteres`);
  }

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);

    // Bloquea el pedido, como al aceptar: una sola resolución por diferencia
    await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${pedidoId} AND "ProveedorTenantId" = ${tenantId} FOR UPDATE`;
    const pedido = await tx.pedidoB2B.findFirst({
      where: { Id: pedidoId, ProveedorTenantId: tenantId },
      select: { Id: true, NumeroPedido: true, EstadoDiferencia: true },
    });
    if (!pedido) throw createError.notFound("Pedido no encontrado");
    exigirInformada(pedido.EstadoDiferencia);

    const { count } = await tx.pedidoB2B.updateMany({
      where: { Id: pedido.Id, ProveedorTenantId: tenantId, EstadoDiferencia: "INFORMADA" },
      data: { EstadoDiferencia: "RECHAZADA", ComentarioRechazo: comentario },
    });
    if (count === 0) throw createError.conflict("La diferencia ya fue resuelta: actualizá el pedido");

    await registrarEventoPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      accion: "RECHAZAR_DIFERENCIA",
      usuarioId,
      detalle: `Se rechazó la diferencia de tu pedido ${formatearNumeroPedido(pedido.NumeroPedido)}: ${comentario}`,
    });

    return { pedidoId: Number(pedido.Id), estadoDiferencia: "RECHAZADA" };
  }, OPCIONES_TX);
}
