/**
 * "Enviar a entregas": un pedido B2B desde una venta del POS (SPEC-PROV-008, D13, PD10).
 *
 * POST `entregas:set`, solo proveedores: `{ comprobanteId }`. Crea un pedido `INTERNO` ya
 * `FACTURADO` con esa factura, presupuesto o remito y sus renglones, para que entre en "Para
 * entregar" y en una carga como cualquier otro. 201 con `{ pedido }`.
 *
 * Reglas:
 * - el comprobante es del comercio de la sesión (si no, 404) y es una factura A, B o C (sin anular
 *   ni pendiente de cobro), un presupuesto o un remito de venta, a un cliente identificado (no el
 *   Consumidor Final): si no, 400;
 * - un comprobante tiene un solo pedido: si ya lo tiene, 409 con el número;
 * - el pedido queda en la sucursal donde se hizo la venta (la mercadería salió de ahí y la NC o
 *   devolución vuelve ahí); si el comprobante no la tiene, en el depósito del perfil del proveedor;
 * - no reserva stock (la venta ya lo descontó): `CantidadFacturada` = lo vendido;
 * - la condición de pago sale de la venta: con cuenta corriente, `CTA_CTE`; cobrada en el mostrador,
 *   `ANTICIPADO` (no hay nada que cobrar al entregar); sin ningún pago, `CONTRA_ENTREGA`.
 *
 * Una transacción: el número de pedido, el pedido con sus renglones y el evento `ENVIAR_A_ENTREGAS`
 * (T4) se confirman juntos. El comercio sale siempre de la sesión.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { CondicionPagoPedido, Prisma } from "../../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { ESTADO_FACTURA, SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { OPCIONES_TX } from "@/lib/entregas/parada";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { crearPedidoConEstadoInicial } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos, tomarNumeroPedido } from "@/lib/pedidos/numero";
import { fechaParaPedido } from "@/lib/reparto/contexto";
import { pedidoDesdeFacturaSchema } from "@/lib/validations/entregas.schema";

/** Comprobantes de venta que pueden salir en el reparto (los mismos con los que se factura un pedido). */
const TIPOS_DE_ENTREGA: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
];

const TIPOS_FACTURA: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

const NOMBRE_TIPO: Record<number, string> = {
  [TIPO_COMPROBANTE_VENTA.FACTURA_A]: "Factura A",
  [TIPO_COMPROBANTE_VENTA.FACTURA_B]: "Factura B",
  [TIPO_COMPROBANTE_VENTA.FACTURA_C]: "Factura C",
  [TIPO_COMPROBANTE_VENTA.PRESUPUESTO]: "Presupuesto",
  [TIPO_COMPROBANTE_VENTA.REMITO]: "Remito",
};

/** Cliente (con su persona) del comprobante, sea factura, presupuesto o remito. */
const selectCliente = {
  ClienteId: true,
  Persona_Cliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
} as const;

/** Condición de pago del pedido según cómo se pagó la venta (D13). */
function condicionDePago(formasPago: ReadonlyArray<{ TipoPago: number }>): CondicionPagoPedido {
  if (formasPago.some((f) => f.TipoPago === TIPO_PAGO.CUENTA_CORRIENTE)) return "CTA_CTE";
  if (formasPago.length > 0) return "ANTICIPADO";
  return "CONTRA_ENTREGA";
}

/**
 * POST `{ comprobanteId }` → 201 `{ pedido: { id, numero, numeroTexto, estado, total,
 * comprobanteId, condicionPago, depositoId } }`.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);
    const UsuarioId = BigInt(usuarioId);
    const { comprobanteId } = pedidoDesdeFacturaSchema.parse(await req.json().catch(() => null));
    const ComprobanteId = BigInt(comprobanteId);

    const pedido = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);

      const comprobante = await tx.comprobante.findFirst({
        where: { Id: ComprobanteId, TenantId, EstaEliminado: false },
        select: {
          Id: true,
          Fecha: true,
          UsuarioId: true,
          SucursalId: true,
          TipoComprobante: true,
          Total: true,
          Comprobante_Factura: { select: { ...selectCliente, Estado: true } },
          Comprobante_Presupuesto: { select: selectCliente },
          Comprobante_Remito: { select: selectCliente },
          FormaPago: { where: { EstaEliminado: false }, select: { TipoPago: true } },
          DetalleComprobante: {
            where: { EstaEliminado: false },
            orderBy: { Id: "asc" },
            select: {
              ArticuloId: true,
              Descripcion: true,
              Cantidad: true,
              Precio: true,
              SubTotal: true,
              Articulo: { select: { Codigo: true, CodigoBarra: true, CodigoBarraGenerado: true, Descripcion: true } },
            },
          },
        },
      });
      if (!comprobante) throw createError.notFound("Comprobante no encontrado");

      if (!TIPOS_DE_ENTREGA.includes(comprobante.TipoComprobante)) {
        throw createError.validation(
          "Solo se puede enviar a entregas una factura, un presupuesto o un remito de venta",
        );
      }
      if (TIPOS_FACTURA.includes(comprobante.TipoComprobante)) {
        const estado = comprobante.Comprobante_Factura?.Estado;
        if (estado === ESTADO_FACTURA.ANULADO) throw createError.validation("La factura está anulada");
        if (estado === ESTADO_FACTURA.PENDIENTE) {
          throw createError.validation("La factura todavía está pendiente de cobro: cobrala antes de enviarla a entregas");
        }
      }

      const cliente =
        comprobante.Comprobante_Factura ?? comprobante.Comprobante_Presupuesto ?? comprobante.Comprobante_Remito;
      if (!cliente || esConsumidorFinal(cliente.Persona_Cliente?.Persona)) {
        throw createError.validation(
          "El comprobante tiene que ser de un cliente identificado: el Consumidor Final no se puede enviar a entregas",
        );
      }

      // D13: un comprobante, un pedido
      const existente = await tx.pedidoB2B.findFirst({
        where: { ComprobanteVentaId: comprobante.Id, ProveedorTenantId: TenantId },
        select: { NumeroPedido: true },
      });
      if (existente) {
        throw createError.conflict(
          `Este comprobante ya tiene el pedido ${formatearNumeroPedido(existente.NumeroPedido)}`,
          { numeroPedido: existente.NumeroPedido },
        );
      }

      const renglones = comprobante.DetalleComprobante;
      if (renglones.length === 0) throw createError.validation("El comprobante no tiene renglones");
      if (renglones.some((r) => r.ArticuloId === null || r.Articulo === null)) {
        throw createError.validation("El comprobante tiene renglones sin artículo: no se puede enviar a entregas");
      }

      // La sucursal de la venta; si el comprobante no la tiene, el depósito de pedidos del proveedor
      let depositoId = comprobante.SucursalId;
      if (depositoId === null) {
        const perfil = await tx.perfilProveedor.findFirst({
          where: { TenantId },
          select: { DepositoPedidosId: true },
        });
        if (!perfil) throw createError.conflict("Este proveedor todavía no está listo para recibir pedidos");
        depositoId = perfil.DepositoPedidosId;
      }

      // Si el cliente usa PuntoX, la tienda ve el pedido a su nombre (como un interno)
      const vinculo = await tx.vinculoComercial.findFirst({
        where: {
          ProveedorTenantId: TenantId,
          PersonaClienteId: cliente.ClienteId,
          Estado: { in: ["APROBADO", "SUSPENDIDO"] },
        },
        select: { TiendaTenantId: true, SucursalEntregaId: true },
      });

      const numero = await tomarNumeroPedido(tx, TenantId);
      const entrega = await fechaParaPedido(tx, {
        proveedorTenantId: TenantId,
        sucursalEntregaId: vinculo?.SucursalEntregaId ?? null,
        personaClienteId: cliente.ClienteId,
        formaEntrega: "REPARTO",
      });

      const condicionPago = condicionDePago(comprobante.FormaPago);
      const detalles: Prisma.DetallePedidoB2BUncheckedCreateWithoutPedidoInput[] = renglones.map((r) => {
        const cantidad = redondearCantidad(Number(r.Cantidad));
        return {
          ArticuloId: r.ArticuloId as bigint,
          CodigoSnapshot: r.Articulo?.Codigo ?? 0,
          DescripcionSnapshot: (r.Articulo?.Descripcion ?? r.Descripcion).slice(0, 250),
          CodigoBarraSnapshot: (r.Articulo?.CodigoBarra ?? "").slice(0, 100),
          CodigoBarraGeneradoSnapshot: r.Articulo?.CodigoBarraGenerado ?? false,
          NombreUnidadVentaSnapshot: "Unidad",
          UnidadesPorBultoSnapshot: 1,
          CantidadPedida: cantidad,
          CantidadReservada: 0,
          CantidadFacturada: cantidad,
          PrecioUnitario: Number(r.Precio),
          Subtotal: Number(r.SubTotal),
        };
      });

      const numeroTexto = formatearNumeroPedido(numero);
      const { pedido: creado, estado } = await crearPedidoConEstadoInicial(tx, {
        accion: "ENVIAR_A_ENTREGAS",
        enRevision: false,
        usuarioId: UsuarioId,
        comprobanteId: comprobante.Id,
        detalle: `Pedido ${numeroTexto} creado desde ${NOMBRE_TIPO[comprobante.TipoComprobante]} por ${formatearPesos(Number(comprobante.Total))}`,
        datos: {
          ProveedorTenantId: TenantId,
          PersonaClienteId: cliente.ClienteId,
          TiendaTenantId: vinculo ? vinculo.TiendaTenantId : null,
          SucursalEntregaId: vinculo ? vinculo.SucursalEntregaId : null,
          NumeroPedido: numero,
          Origen: "INTERNO",
          DepositoId: depositoId,
          CondicionPago: condicionPago,
          FormaEntrega: "REPARTO",
          FechaEntregaEstimada: entrega.fechaDb,
          ZonaRepartoId: entrega.zonaIdDb,
          Total: Number(comprobante.Total),
          MontoMinimoAplicado: 0,
          UsuarioCreadorId: UsuarioId,
          ComprobanteVentaId: comprobante.Id,
          FechaFacturacion: comprobante.Fecha,
          UsuarioFacturacionId: comprobante.UsuarioId,
          Detalles: { create: detalles },
        },
      });

      return {
        id: Number(creado.Id),
        numero,
        numeroTexto,
        estado,
        total: Number(comprobante.Total),
        comprobanteId: Number(comprobante.Id),
        condicionPago,
        depositoId: Number(depositoId),
      };
    }, OPCIONES_TX);

    return NextResponse.json({ pedido }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
