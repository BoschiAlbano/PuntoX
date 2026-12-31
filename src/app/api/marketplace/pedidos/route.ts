/**
 * /api/marketplace/pedidos — Mis pedidos de la tienda (SPEC-PROV-005, §5.2, D3 a D9,
 * D11, D12, D17, D19, D20, R2, R4).
 *
 * - GET: pedidos de la tienda, paginados (`?estado=&proveedorId=&page=&limit=`).
 *   Con `?Id=` devuelve el detalle: renglones (pedido, reservado, a reponer, facturado),
 *   estado, la factura (SPEC-PROV-006 D10) y la línea de tiempo con solo los eventos
 *   `VisibleTienda`, sin nombres de empleados. Nunca expone quién facturó ni notas internas.
 *   Lista y detalle suman `entrega: { fecha, zonaId, zonaNombre, texto }` (SPEC-PROV-007, D8, D11):
 *   la fecha estimada de entrega (o de retiro) que calculó el servidor; todo `null` sin zonas.
 *   SPEC-PROV-009 (D12): la lista suma, en cada fila, `recepcionConfirmada` y `estadoDiferencia`, y al
 *   lado de `data` y `pagination` el campo `sinConfirmar` (pedidos entregados sin confirmar de toda la
 *   tienda, para el número del menú).
 *   SPEC-PROV-013 (D7): cada renglón del detalle suma `precioLista` (null en los pedidos viejos),
 *   `promocion: { nombre } | null` y `porcentaje`. Un artículo que pasó el tope va en dos renglones.
 * - POST: envía el pedido (`enviarPedido`). Con `totalVisto`, si el total subió responde 409
 *   `PRECIOS_CAMBIARON` y no crea nada.
 * - PATCH: `{ id, accion: "CANCELAR" }` cancela un pedido de la tienda (`cancelarPedido`).
 *
 * Solo para tiendas. El comercio sale siempre de la sesión: toda lectura filtra por
 * `TiendaTenantId` (incluye los pedidos internos cargados a nombre de la tienda) y uno
 * ajeno responde 404. El body nunca trae precios, totales ni disponible (R2): el
 * esquema es estricto y los rechaza; todo lo calcula `enviarPedido`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import { cancelarPedido, enviarPedido } from "@/lib/pedidos/crearPedido";
import { resumenPedido, textoEstado } from "@/lib/pedidos/estado";
import {
  linkDeLaFactura,
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import { estadoPagoDeFactura } from "@/lib/pedidos/estadoPago";
import { entregaDelPedido, SELECT_ENTREGA_PEDIDO } from "@/lib/pedidos/entrega";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { contarPedidosSinConfirmar } from "@/lib/marketplace/recepcion/sinConfirmar";
import {
  enviarPedidoSchema,
  listarPedidosTiendaQuerySchema,
  modificarPedidoTiendaSchema,
} from "@/lib/validations/pedido.schema";
import { redondearCantidad } from "@/lib/stock/cantidad";
import type {
  AccionPedidoB2B,
  EstadoPedidoB2B,
  OrigenPedidoB2B,
} from "../../../../../prisma/generated/prisma";

/** Renglón tal como lo guarda el pedido, con el artículo para saber si descuenta stock. */
interface DetalleGuardado {
  CantidadPedida: unknown;
  CantidadReservada: unknown;
  Articulo: { DescuentaStock: boolean };
}

/**
 * Lo reservado y lo que queda "a reponer" de un renglón (D4). Solo un pedido `PENDIENTE`
 * tiene reserva; en revisión, rechazado o cancelado no hay nada reservado ni a reponer.
 * Un artículo que no descuenta stock nunca queda a reponer (`STOCK-11`).
 */
function reservaDelRenglon(estado: EstadoPedidoB2B, d: DetalleGuardado) {
  const cantidad = Number(d.CantidadPedida);
  const reservada = estado === "PENDIENTE" ? Number(d.CantidadReservada) : 0;
  const aReponer =
    estado === "PENDIENTE" && d.Articulo.DescuentaStock
      ? Math.max(redondearCantidad(cantidad - reservada), 0)
      : 0;
  return { cantidad, reservada, aReponer };
}

/** La reserva del pedido ya venció y se liberó (D11): solo en un pedido `PENDIENTE`. */
function reservaVencida(p: { Estado: EstadoPedidoB2B; ReservaVencida: boolean }): boolean {
  return p.Estado === "PENDIENTE" && p.ReservaVencida;
}

/** Acciones cuyo detalle es interno del proveedor. */
const SIN_DETALLE_PARA_TIENDA: AccionPedidoB2B[] = ["CREAR_INTERNO", "FACTURAR", "DESHACER_ENTREGA"];

/** Texto de la línea de tiempo: la tienda ve al proveedor por su nombre, nunca a un empleado (D19). */
function textoEvento(accion: AccionPedidoB2B, origen: OrigenPedidoB2B, proveedor: string): string {
  switch (accion) {
    case "ENVIAR":
      return origen === "MARKETPLACE" ? "Enviaste el pedido" : `${proveedor} cargó el pedido`;
    case "CREAR_INTERNO":
      return `${proveedor} cargó el pedido a tu nombre`;
    case "AUTOVENTA":
      return `${proveedor} te vendió y entregó la mercadería en el momento`;
    case "DESHACER_ENTREGA":
      return `${proveedor} deshizo la entrega`;
    case "ACEPTAR":
      return `${proveedor} aceptó el pedido`;
    case "RECHAZAR":
      return `${proveedor} rechazó el pedido`;
    case "CANCELAR":
      return "Cancelaste el pedido";
    case "FACTURAR":
      return `${proveedor} facturó el pedido`;
    case "FECHA_ENTREGA":
      return `${proveedor} cambió la fecha de entrega`;
    default:
      return `${proveedor}: ${accion.toLowerCase().replace(/_/g, " ")}`;
  }
}

/** Nombre de cada proveedor distinto (una consulta por comercio, no por pedido). */
async function nombresDeProveedores(ids: bigint[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.map(String))];
  const nombres = await Promise.all(unicos.map((id) => nombreDelProveedor(prisma, BigInt(id))));
  return new Map(unicos.map((id, i) => [id, nombres[i]] as const));
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const params = req.nextUrl.searchParams;
    const { Id, estado, proveedorId, page, limit } = listarPedidosTiendaQuerySchema.parse({
      Id: params.get("Id") || undefined,
      estado: params.get("estado") || undefined,
      proveedorId: params.get("proveedorId") || undefined,
      page: params.get("page") || undefined,
      limit: params.get("limit") || undefined,
    });
    const TiendaTenantId = BigInt(tenantId);

    // Detalle de un pedido (R4: uno de otra tienda es igual que uno inexistente)
    if (Id !== undefined) {
      const pedido = await prisma.pedidoB2B.findFirst({
        where: { Id: BigInt(Id), TiendaTenantId },
        select: {
          Id: true,
          NumeroPedido: true,
          ProveedorTenantId: true,
          PersonaClienteId: true,
          Origen: true,
          Estado: true,
          CondicionPago: true,
          FormaEntrega: true,
          Total: true,
          MontoMinimoAplicado: true,
          NotasTienda: true,
          MotivoRechazo: true,
          FechaCreacion: true,
          FechaAceptacion: true,
          ReservaVencida: true,
          AvisoFacturaPendiente: true,
          ...SELECT_ENTREGA_PEDIDO,
          ComprobanteVenta: { select: SELECT_COMPROBANTE_PEDIDO },
          SucursalEntrega: { select: { Id: true, Nombre: true, Direccion: true } },
          Deposito: { select: { Id: true, Nombre: true, Direccion: true } },
          Detalles: {
            orderBy: { Id: "asc" },
            select: {
              Id: true,
              ArticuloId: true,
              CodigoSnapshot: true,
              DescripcionSnapshot: true,
              NombreUnidadVentaSnapshot: true,
              UnidadesPorBultoSnapshot: true,
              CantidadPedida: true,
              CantidadReservada: true,
              CantidadFacturada: true,
              AgregadoAlFacturar: true,
              PrecioUnitario: true,
              Subtotal: true,
              PrecioListaSnapshot: true,
              PorcentajeDescuento: true,
              Promocion: { select: { Nombre: true } },
              Articulo: { select: { DescuentaStock: true } },
            },
          },
          // D19: solo lo visible para la tienda; sin usuario ni comprobante
          Eventos: {
            where: { VisibleTienda: true },
            orderBy: [{ Fecha: "asc" }, { Id: "asc" }],
            select: {
              Id: true,
              Fecha: true,
              Accion: true,
              EstadoNuevo: true,
              Detalle: true,
            },
          },
        },
      });
      if (!pedido) throw createError.notFound("Pedido no encontrado");

      const proveedor = await nombreDelProveedor(prisma, pedido.ProveedorTenantId);

      // D10: la factura. Mientras ARCA no la autorice y el aviso esté pendiente, "se está
      // corrigiendo" y sin link. Nada interno del proveedor (quién facturó, notas).
      const comprobante = pedido.ComprobanteVenta;
      const corrigiendo = pedido.Estado === "FACTURADO" && pedido.AvisoFacturaPendiente;
      // D10: estado de pago de la factura. La cuenta corriente es la del cliente vinculado de este
      // pedido en el proveedor; ambos ids salen del pedido ya filtrado por la tienda de la sesión.
      const pago =
        comprobante && !comprobante.EstaEliminado
          ? await estadoPagoDeFactura(
              prisma,
              pedido.ProveedorTenantId,
              pedido.PersonaClienteId,
              comprobante.Id,
            )
          : null;
      const factura = comprobante
        ? {
            numero: numeroDeLaFactura(comprobante),
            tipo: tipoDeLaFactura(comprobante),
            total: Number(comprobante.Total),
            fecha: comprobante.Fecha,
            link: corrigiendo
              ? null
              : await linkDeLaFactura(comprobante, pedido.ProveedorTenantId, req.nextUrl.origin),
            corrigiendo,
            pago,
          }
        : null;
      const renglones = pedido.Detalles.map((d) => ({
        id: Number(d.Id),
        articuloId: Number(d.ArticuloId),
        codigo: d.CodigoSnapshot,
        descripcion: d.DescripcionSnapshot,
        unidadVenta: { nombre: d.NombreUnidadVentaSnapshot, unidades: d.UnidadesPorBultoSnapshot },
        ...reservaDelRenglon(pedido.Estado, d),
        cantidadFacturada: Number(d.CantidadFacturada),
        agregadoAlFacturar: d.AgregadoAlFacturar,
        precioUnitario: Number(d.PrecioUnitario),
        subtotal: Number(d.Subtotal),
        precioLista: d.PrecioListaSnapshot === null ? null : Number(d.PrecioListaSnapshot),
        promocion: d.Promocion ? { nombre: d.Promocion.Nombre } : null,
        porcentaje: d.PorcentajeDescuento === null ? null : Number(d.PorcentajeDescuento),
      }));

      return NextResponse.json({
        id: Number(pedido.Id),
        numero: pedido.NumeroPedido,
        numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
        proveedor: { id: Number(pedido.ProveedorTenantId), nombre: proveedor },
        origen: pedido.Origen,
        estado: pedido.Estado,
        estadoTexto: textoEstado(pedido.Estado),
        resumen: resumenPedido(pedido),
        motivoRechazo: pedido.Estado === "RECHAZADO" ? pedido.MotivoRechazo : null,
        condicionPago: pedido.CondicionPago,
        formaEntrega: pedido.FormaEntrega,
        total: Number(pedido.Total),
        montoMinimo: Number(pedido.MontoMinimoAplicado),
        notas: pedido.NotasTienda,
        fechaCreacion: pedido.FechaCreacion,
        fechaAceptacion: pedido.FechaAceptacion,
        reservaVencida: reservaVencida(pedido),
        entrega: entregaDelPedido(pedido),
        factura,
        sucursalEntrega: pedido.SucursalEntrega
          ? {
              id: Number(pedido.SucursalEntrega.Id),
              nombre: pedido.SucursalEntrega.Nombre,
              direccion: pedido.SucursalEntrega.Direccion,
            }
          : null,
        // Dónde retirar: solo si el pedido es de retiro (D17)
        depositoRetiro:
          pedido.FormaEntrega === "RETIRO"
            ? {
                id: Number(pedido.Deposito.Id),
                nombre: pedido.Deposito.Nombre,
                direccion: pedido.Deposito.Direccion,
              }
            : null,
        renglones,
        hayAReponer: renglones.some((r) => r.aReponer > 0),
        lineaDeTiempo: pedido.Eventos.map((e) => ({
          id: Number(e.Id),
          fecha: e.Fecha,
          accion: e.Accion,
          texto: textoEvento(e.Accion, pedido.Origen, proveedor),
          estadoNuevo: e.EstadoNuevo,
          estadoNuevoTexto: e.EstadoNuevo ? textoEstado(e.EstadoNuevo) : null,
          // La tienda ve el motivo de la revisión en el envío (decisión de Albano, spec 1.7.4);
          // el alta interna y la factura no llevan detalle para la tienda (la factura va en `factura`)
          detalle: SIN_DETALLE_PARA_TIENDA.includes(e.Accion) ? null : e.Detalle,
        })),
      });
    }

    // Lista paginada: siempre por la tienda de la sesión
    const where = {
      TiendaTenantId,
      ...(estado && estado.length > 0 ? { Estado: { in: estado } } : {}),
      ...(proveedorId !== undefined ? { ProveedorTenantId: BigInt(proveedorId) } : {}),
    };
    const [total, sinConfirmar, filas] = await Promise.all([
      prisma.pedidoB2B.count({ where }),
      // D12: el número del menú; siempre de toda la tienda, no del filtro de la lista
      contarPedidosSinConfirmar(TiendaTenantId),
      prisma.pedidoB2B.findMany({
        where,
        orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          Id: true,
          NumeroPedido: true,
          ProveedorTenantId: true,
          Origen: true,
          Estado: true,
          CondicionPago: true,
          FormaEntrega: true,
          Total: true,
          MotivoRechazo: true,
          FechaCreacion: true,
          ReservaVencida: true,
          RecepcionConfirmada: true,
          EstadoDiferencia: true,
          ...SELECT_ENTREGA_PEDIDO,
          Detalles: {
            select: {
              ArticuloId: true,
              CantidadPedida: true,
              CantidadReservada: true,
              Articulo: { select: { DescuentaStock: true } },
            },
          },
        },
      }),
    ]);

    const nombres = await nombresDeProveedores(filas.map((f) => f.ProveedorTenantId));
    const data = filas.map((f) => ({
      id: Number(f.Id),
      numero: f.NumeroPedido,
      numeroTexto: formatearNumeroPedido(f.NumeroPedido),
      proveedor: {
        id: Number(f.ProveedorTenantId),
        nombre: nombres.get(String(f.ProveedorTenantId)) ?? "Tu proveedor",
      },
      origen: f.Origen,
      estado: f.Estado,
      estadoTexto: textoEstado(f.Estado),
      resumen: resumenPedido(f),
      motivoRechazo: f.Estado === "RECHAZADO" ? f.MotivoRechazo : null,
      condicionPago: f.CondicionPago,
      formaEntrega: f.FormaEntrega,
      total: Number(f.Total),
      // Artículos distintos: uno que pasó el tope de su promoción va en dos renglones
      cantidadRenglones: new Set(f.Detalles.map((d) => d.ArticuloId)).size,
      reservaVencida: reservaVencida(f),
      entrega: entregaDelPedido(f),
      hayAReponer: f.Detalles.some((d) => reservaDelRenglon(f.Estado, d).aReponer > 0),
      fechaCreacion: f.FechaCreacion,
      // SPEC-PROV-009: la marca "Sin confirmar" y el estado de la diferencia informada
      recepcionConfirmada: f.RecepcionConfirmada,
      estadoDiferencia: f.EstadoDiferencia,
    }));

    // `sinConfirmar` va al lado de `data` y `pagination`: no cambia el formato paginado (D12)
    return NextResponse.json({ ...createPaginationResponse(data, total, { page, limit }), sinConfirmar });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const body = await req.json().catch(() => null);
    const datos = enviarPedidoSchema.parse(body);

    // R2: precios, total, mínimo y motivos los calcula `enviarPedido`
    const pedido = await enviarPedido(prisma, {
      tiendaTenantId: tenantId,
      usuarioId,
      proveedorId: datos.proveedorId,
      renglones: datos.renglones,
      condicionPago: datos.condicionPago,
      sucursalEntregaId: datos.sucursalEntregaId,
      notas: datos.notas,
      formaEntrega: datos.formaEntrega,
      totalVisto: datos.totalVisto,
    });

    return NextResponse.json({ pedido }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const body = await req.json().catch(() => null);
    const datos = modificarPedidoTiendaSchema.parse(body);

    // R4: `cancelarPedido` busca el pedido por `TiendaTenantId`; uno ajeno es 404
    const pedido = await cancelarPedido(prisma, {
      pedidoId: datos.id,
      tiendaTenantId: tenantId,
      usuarioId,
    });

    return NextResponse.json({ pedido });
  } catch (error) {
    return handleError(error);
  }
}
