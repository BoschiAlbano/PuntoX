/**
 * Anular un pedido facturado (SPEC-PROV-008, D7, PD8, T17).
 *
 * Solo el proveedor y solo desde `FACTURADO` (el cliente lo canceló después de facturado) o
 * `NO_ENTREGADO` (no se va a entregar). No se anula la factura: se acredita entera con la NC (o la
 * devolución, si se facturó con presupuesto o remito) en el depósito del pedido y a cuenta
 * corriente, así que la mercadería vuelve al depósito (la NC devuelve el stock que la venta
 * descontó) y la deuda de esa factura baja a 0 o queda saldo a favor (`CTA-9`).
 *
 * - Con la caja abierta del depósito y la factura con CAE, la NC sale en la misma transacción.
 * - Sin caja, o con la factura sin CAE, queda un `PendienteCaja` y el pedido se anula igual (D15).
 *   Después lo resuelve `resolverPendiente()` y guarda `PedidoB2B.NotaCreditoId`.
 *
 * Una transacción: NC, pendiente, estado y eventos se confirman juntos o no queda nada. El estado
 * lo cambia solo `transicionarPedido()` (R2). Todo filtra por el comercio de la sesión (R8). La
 * reserva de stock ya se liberó al facturar y un pedido en estos estados no está en una carga, así
 * que no hay más stock que soltar; sí vuelven al tope las unidades en promoción (SPEC-PROV-013, PQ4).
 * ARCA va después del commit, en quien llama.
 */
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { registrarEventoPedido, transicionarPedido } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { devolverTope } from "@/lib/pedidos/topePromocion";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import type { EstadoPedidoB2B } from "../../../prisma/generated/prisma";
import {
  controlarOrigenAcreditable,
  emitirAcreditacionDePedido,
  esperaArcaDe,
  itemsRestantes,
} from "./pendientes";
import {
  OPCIONES_TX,
  cajaDelDeposito,
  exigirTransicion,
  leerOrigen,
  leerPedidoBloqueado,
} from "./parada";

type Id = bigint | number;

export interface AnularPedidoParams {
  tenantId: Id;
  usuarioId: Id;
  pedidoId: Id;
  /** Por qué se anula (opcional, hasta 200 caracteres). Lo ve la tienda en el aviso. */
  motivo?: string | null;
}

export interface ResultadoAnulacion {
  pedidoId: number;
  estadoPedido: EstadoPedidoB2B;
  /** La NC o la devolución por el total, si se emitió en este paso. */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    /** La ruta la envía a ARCA después del commit (no va dentro de la transacción). */
    enviarAArca: boolean;
  } | null;
  /** Lo que quedó esperando a la caja del depósito (D15). */
  pendiente: { id: number; esperaArca: boolean } | null;
}

/**
 * Anula el pedido (T17) y acredita el total de su comprobante de venta. 409 si el pedido no está
 * `FACTURADO` ni `NO_ENTREGADO`, o si tiene un pendiente para la caja sin resolver; 404 si no es
 * de este comercio.
 */
export async function anularPedido(params: AnularPedidoParams): Promise<ResultadoAnulacion> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const pedidoId = BigInt(params.pedidoId);
  const motivo = params.motivo?.trim() ? params.motivo.trim().slice(0, 200) : null;

  // Lectura sin locks: va antes de abrir la transacción, como en la NC de hoy
  const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantId);

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);

    // Bloquea el pedido: dos anulaciones o una entrega a la vez se esperan y la segunda ve el estado nuevo
    const pedido = await leerPedidoBloqueado(tx, tenantId, pedidoId);
    exigirTransicion(pedido, "ANULAR", undefined, "anular");

    // Un pedido facturado o no entregado no tiene pendientes; si hubiera uno, anular lo dejaría huérfano
    const pendientes = await tx.pendienteCaja.count({
      where: { TenantId: tenantId, PedidoId: pedido.Id, Estado: "PENDIENTE" },
    });
    if (pendientes > 0) {
      throw createError.conflict("El pedido tiene un pendiente para la caja sin resolver: resolvelo antes de anularlo");
    }
    if (pedido.ComprobanteVentaId === null) {
      throw createError.conflict("El pedido no tiene comprobante de venta: no hay qué acreditar");
    }

    const origen = await leerOrigen(tx, tenantId, pedido.ComprobanteVentaId);
    const { esFactura, modo } = controlarOrigenAcreditable(origen);
    // D27: solo lo que queda sin acreditar (una entrega parcial ya pudo emitir una NC)
    const items = await itemsRestantes(tx, origen);
    const nadaPorAcreditar = items.length === 0;
    const esperaArca = esperaArcaDe(origen, arcaHabilitada);

    // Antes de cualquier escritura de caja: el orden de locks es timeout → caja → origen → contador
    const caja = await cajaDelDeposito(tx, tenantId, usuarioId, pedido.DepositoId);

    const numeroPedido = formatearNumeroPedido(pedido.NumeroPedido);
    const queAcredita = esFactura ? "la nota de crédito" : "la devolución";
    let notaCredito: ResultadoAnulacion["notaCredito"] = null;
    let pendiente: ResultadoAnulacion["pendiente"] = null;
    let ncId: bigint | null = null;
    let textoNc: string;

    if (nadaPorAcreditar) {
      textoNc = `El comprobante ya estaba acreditado por completo.`;
    } else if (caja && !esperaArca) {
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
      textoNc = `Se emitió ${queAcredita} por ${formatearPesos(Number(comprobante.Total))}.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_EMITIDA",
        usuarioId,
        comprobanteId: comprobante.Id,
        detalle: `Se emitió ${queAcredita} por el total: ${formatearPesos(Number(comprobante.Total))}`,
      });
    } else {
      // D15: sin la caja del depósito, o con la factura sin CAE, la NC queda por emitir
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
            anulacion: true,
            renglones: pedido.Detalles.map((d) => ({
              detalleId: Number(d.Id),
              articuloId: Number(d.ArticuloId),
              descripcion: d.DescripcionSnapshot,
              cantidadFacturada: Number(d.CantidadFacturada),
              cantidadEntregada: 0,
              cantidad: Number(d.CantidadFacturada),
              motivo: null,
            })),
          },
          EsperaArca: esperaArca,
          UsuarioCreadorId: usuarioId,
        },
        select: { Id: true },
      });
      pendiente = { id: Number(creado.Id), esperaArca };
      textoNc = `El proveedor va a emitir ${queAcredita} por el total.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_POR_EMITIR",
        usuarioId,
        detalle: esperaArca
          ? "NC por emitir por el total (esperando a ARCA)"
          : "NC por emitir por el total",
      });
    }

    const { estadoNuevo } = await transicionarPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      tenantLado: "PROVEEDOR",
      accion: "ANULAR",
      usuarioId,
      comprobanteId: ncId,
      detalle: `Tu pedido ${numeroPedido} fue anulado.${motivo ? ` Motivo: ${motivo}.` : ""} ${textoNc}`,
      // Sin carga abierta; la NC queda asociada al pedido (PD8). Si es un pendiente, la guarda al resolverlo.
      datos: { RepartoId: null, ...(ncId !== null ? { NotaCreditoId: ncId } : {}) },
    });
    await devolverTope(tx, { proveedorTenantId: tenantId, pedidoId: pedido.Id });

    return {
      pedidoId: Number(pedido.Id),
      estadoPedido: estadoNuevo,
      notaCredito,
      pendiente,
    };
  }, OPCIONES_TX);
}
