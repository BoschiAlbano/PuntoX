/**
 * Pedidos B2B que recibe el proveedor (SPEC-PROV-005, §5.2, D8, D10, D17, D19).
 *
 * - GET: la bandeja paginada (`?estado=&origen=&q=&clienteId=&page=&limit=`) o, con
 *   `?Id=`, el detalle completo con la línea de tiempo.
 * - POST: pedido `INTERNO` para un cliente del proveedor; con `?validar=true` solo
 *   devuelve errores y avisos, sin guardar (200). Si guarda, 201.
 * - PATCH `{ id, accion }`: `ACEPTAR`, `RECHAZAR` (con `motivo`) o `CAMBIAR_FORMA_ENTREGA`.
 *
 * El comercio sale siempre de la sesión (R4): toda lectura filtra por
 * `ProveedorTenantId` y un pedido ajeno es "no existe". Los estados y la reserva los
 * mueven las funciones de `@/lib/pedidos/crearPedido` (D18, R1); acá no se escribe nada.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import {
  aceptarPedido,
  cambiarFormaEntrega,
  crearPedidoInterno,
  rechazarPedido,
} from "@/lib/pedidos/crearPedido";
import { resumenPedido, textoEstado } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, leerNumeroPedido } from "@/lib/pedidos/numero";
import {
  crearPedidoInternoSchema,
  listarPedidosProveedorQuerySchema,
  modificarPedidoProveedorSchema,
  validarInternoQuerySchema,
} from "@/lib/validations/pedido.schema";

/** Estados en los que lo que quedó sin reservar de un renglón es "a reponer" (hoy, solo `PENDIENTE`). */
const ESTADOS_CON_RESERVA = ["PENDIENTE"] as const;

/** Parámetros de la query sin los que vienen vacíos (`?clienteId=` no es un filtro). */
function paramsDeLaQuery(req: NextRequest): Record<string, string> {
  return Object.fromEntries(
    [...req.nextUrl.searchParams].filter(([, valor]) => valor.trim() !== ""),
  );
}

/** "Nombre Apellido" de una persona. */
function nombreDePersona(p: { Nombre: string; Apellido: string }): string {
  return `${p.Nombre} ${p.Apellido}`.trim();
}

/* ------------------------------ GET ------------------------------ */

/** Lo que se lee del pedido para una fila de la bandeja. */
const selectFila = {
  Id: true,
  NumeroPedido: true,
  Origen: true,
  Estado: true,
  Total: true,
  FormaEntrega: true,
  MotivoRevision: true,
  FechaCreacion: true,
  PersonaClienteId: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  Tienda: { select: { Id: true, Nombre: true } },
} satisfies Prisma.PedidoB2BSelect;

type FilaLeida = Prisma.PedidoB2BGetPayload<{ select: typeof selectFila }>;

/**
 * Fila de la bandeja:
 * `{ id, numero, numeroTexto, cliente: { id, nombre }, tienda: { id, nombre } | null,
 * origen, estado, estadoTexto, total, formaEntrega, motivoRevision, fecha }`.
 * `tienda` es `null` si el cliente no usa PuntoX.
 */
function filaPedido(p: FilaLeida) {
  return {
    id: Number(p.Id),
    numero: p.NumeroPedido,
    numeroTexto: formatearNumeroPedido(p.NumeroPedido),
    cliente: { id: Number(p.PersonaClienteId), nombre: nombreDePersona(p.PersonaCliente.Persona) },
    tienda: p.Tienda ? { id: Number(p.Tienda.Id), nombre: p.Tienda.Nombre } : null,
    origen: p.Origen,
    estado: p.Estado,
    estadoTexto: textoEstado(p.Estado),
    total: Number(p.Total),
    formaEntrega: p.FormaEntrega,
    motivoRevision: p.MotivoRevision,
    fecha: p.FechaCreacion,
  };
}

/** Lo que se lee del pedido para el detalle (con renglones y línea de tiempo). */
function selectDetalle(proveedorTenantId: bigint) {
  return {
    Id: true,
    NumeroPedido: true,
    Origen: true,
    Estado: true,
    CondicionPago: true,
    FormaEntrega: true,
    Total: true,
    MontoMinimoAplicado: true,
    NotasTienda: true,
    NotasProveedor: true,
    MotivoRevision: true,
    DetalleRevision: true,
    MotivoRechazo: true,
    FechaReserva: true,
    FechaAceptacion: true,
    FechaCreacion: true,
    UsuarioAceptacionId: true,
    UsuarioCreadorId: true,
    PersonaClienteId: true,
    PersonaCliente: {
      select: {
        Persona: {
          select: { Nombre: true, Apellido: true, Direccion: true, Telefono: true, Mail: true },
        },
      },
    },
    Tienda: { select: { Id: true, Nombre: true } },
    SucursalEntrega: { select: { Id: true, Nombre: true, Direccion: true } },
    Deposito: { select: { Id: true, Nombre: true } },
    Detalles: {
      orderBy: { Id: "asc" },
      select: {
        Id: true,
        ArticuloId: true,
        CodigoSnapshot: true,
        DescripcionSnapshot: true,
        CodigoBarraSnapshot: true,
        NombreUnidadVentaSnapshot: true,
        UnidadesPorBultoSnapshot: true,
        CantidadPedida: true,
        CantidadReservada: true,
        PrecioUnitario: true,
        Subtotal: true,
        Articulo: { select: { DescuentaStock: true } },
      },
    },
    // Todo el historial del pedido (D19), del más viejo al más nuevo
    Eventos: {
      where: { TenantId: proveedorTenantId },
      orderBy: [{ Fecha: "asc" }, { Id: "asc" }],
      select: {
        Id: true,
        Fecha: true,
        Accion: true,
        EstadoAnterior: true,
        EstadoNuevo: true,
        UsuarioId: true,
        ComprobanteId: true,
        RepartoId: true,
        Detalle: true,
        VisibleTienda: true,
      },
    },
  } satisfies Prisma.PedidoB2BSelect;
}

type DetalleLeido = Prisma.PedidoB2BGetPayload<{ select: ReturnType<typeof selectDetalle> }>;

/** Quién hizo algo: un usuario del proveedor (con nombre), la tienda o el sistema. */
type Autor = { lado: "PROVEEDOR" | "TIENDA" | "SISTEMA"; usuario: string | null };

/**
 * Resuelve el nombre de los usuarios del proveedor que aparecen en el pedido. Un usuario
 * que no es del proveedor es de la tienda: se muestra el nombre de la tienda, nunca el de
 * su empleado. Sin usuario, es una tarea automática.
 */
async function autoresDelPedido(
  proveedorTenantId: bigint,
  pedido: DetalleLeido,
): Promise<(usuarioId: bigint | null) => Autor> {
  const ids = new Set<bigint>([pedido.UsuarioCreadorId]);
  if (pedido.UsuarioAceptacionId) ids.add(pedido.UsuarioAceptacionId);
  for (const e of pedido.Eventos) if (e.UsuarioId) ids.add(e.UsuarioId);

  const usuarios = await prisma.usuario.findMany({
    where: { Id: { in: [...ids] }, TenantId: proveedorTenantId },
    select: {
      Id: true,
      Nombre: true,
      Persona_Empleado: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
    },
  });
  const porId = new Map(
    usuarios.map((u) => [
      String(u.Id),
      u.Persona_Empleado?.Persona ? nombreDePersona(u.Persona_Empleado.Persona) : u.Nombre,
    ]),
  );

  return (usuarioId) => {
    if (usuarioId === null) return { lado: "SISTEMA", usuario: null };
    const nombre = porId.get(String(usuarioId));
    if (nombre !== undefined) return { lado: "PROVEEDOR", usuario: nombre };
    return { lado: "TIENDA", usuario: pedido.Tienda?.Nombre ?? null };
  };
}

/**
 * Detalle del pedido:
 * `{ id, numero, numeroTexto, estado, estadoTexto, resumen, origen, cliente { id, nombre,
 * direccion, telefono, mail }, tienda | null, sucursalEntrega | null, deposito,
 * condicionPago, formaEntrega, total, montoMinimoAplicado, notasTienda, notasProveedor,
 * motivoRevision, detalleRevision, motivoRechazo, fechaCreacion, fechaReserva,
 * fechaAceptacion, creadoPor, aceptadoPor, renglones, lineaDeTiempo }`.
 *
 * Renglón: `{ id, articuloId, codigo, descripcion, codigoBarra, unidad, unidadesPorBulto,
 * cantidad (pedida), reservada, aReponer, precioUnitario, subtotal }`. `aReponer` es lo que
 * quedó sin reserva, solo en un pedido `PENDIENTE` y de un artículo que descuenta stock.
 * Línea de tiempo: `{ id, fecha, accion, estadoAnterior, estadoNuevo, lado, usuario,
 * detalle, visibleTienda, comprobanteId, repartoId }`, completa y con el nombre de cada usuario.
 */
async function detallePedido(proveedorTenantId: bigint, pedido: DetalleLeido) {
  const autor = await autoresDelPedido(proveedorTenantId, pedido);
  const conReserva = (ESTADOS_CON_RESERVA as readonly string[]).includes(pedido.Estado);

  return {
    id: Number(pedido.Id),
    numero: pedido.NumeroPedido,
    numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
    estado: pedido.Estado,
    estadoTexto: textoEstado(pedido.Estado),
    resumen: resumenPedido(pedido),
    origen: pedido.Origen,
    cliente: {
      id: Number(pedido.PersonaClienteId),
      nombre: nombreDePersona(pedido.PersonaCliente.Persona),
      direccion: pedido.PersonaCliente.Persona.Direccion,
      telefono: pedido.PersonaCliente.Persona.Telefono,
      mail: pedido.PersonaCliente.Persona.Mail,
    },
    tienda: pedido.Tienda ? { id: Number(pedido.Tienda.Id), nombre: pedido.Tienda.Nombre } : null,
    sucursalEntrega: pedido.SucursalEntrega
      ? {
          id: Number(pedido.SucursalEntrega.Id),
          nombre: pedido.SucursalEntrega.Nombre,
          direccion: pedido.SucursalEntrega.Direccion,
        }
      : null,
    deposito: { id: Number(pedido.Deposito.Id), nombre: pedido.Deposito.Nombre },
    condicionPago: pedido.CondicionPago,
    formaEntrega: pedido.FormaEntrega,
    total: Number(pedido.Total),
    montoMinimoAplicado: Number(pedido.MontoMinimoAplicado),
    notasTienda: pedido.NotasTienda,
    notasProveedor: pedido.NotasProveedor,
    motivoRevision: pedido.MotivoRevision,
    detalleRevision: pedido.DetalleRevision,
    motivoRechazo: pedido.MotivoRechazo,
    fechaCreacion: pedido.FechaCreacion,
    fechaReserva: pedido.FechaReserva,
    fechaAceptacion: pedido.FechaAceptacion,
    creadoPor: autor(pedido.UsuarioCreadorId),
    aceptadoPor: pedido.UsuarioAceptacionId ? autor(pedido.UsuarioAceptacionId) : null,
    renglones: pedido.Detalles.map((d) => {
      const pedida = Number(d.CantidadPedida);
      const reservada = Number(d.CantidadReservada);
      return {
        id: Number(d.Id),
        articuloId: Number(d.ArticuloId),
        codigo: d.CodigoSnapshot,
        descripcion: d.DescripcionSnapshot,
        codigoBarra: d.CodigoBarraSnapshot,
        unidad: d.NombreUnidadVentaSnapshot,
        unidadesPorBulto: d.UnidadesPorBultoSnapshot,
        cantidad: pedida,
        reservada,
        aReponer:
          conReserva && d.Articulo.DescuentaStock ? Math.max(0, +(pedida - reservada).toFixed(2)) : 0,
        precioUnitario: Number(d.PrecioUnitario),
        subtotal: Number(d.Subtotal),
      };
    }),
    lineaDeTiempo: pedido.Eventos.map((e) => ({
      id: Number(e.Id),
      fecha: e.Fecha,
      accion: e.Accion,
      estadoAnterior: e.EstadoAnterior,
      estadoNuevo: e.EstadoNuevo,
      ...autor(e.UsuarioId),
      detalle: e.Detalle,
      visibleTienda: e.VisibleTienda,
      comprobanteId: e.ComprobanteId === null ? null : Number(e.ComprobanteId),
      repartoId: e.RepartoId === null ? null : Number(e.RepartoId),
    })),
  };
}

/**
 * GET: sin `Id`, `{ data, pagination }` con las filas de `filaPedido`, del más nuevo al
 * más viejo. `?q=` busca por número (`PED-000123`, `123`) o por nombre del cliente; los
 * filtros se combinan. Con `?Id=`, el detalle de `detallePedido` (404 si no es del proveedor).
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PEDIDOS_B2B,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    const query = listarPedidosProveedorQuerySchema.parse(paramsDeLaQuery(req));

    if (query.Id !== undefined) {
      const pedido = await prisma.pedidoB2B.findFirst({
        where: { Id: BigInt(query.Id), ProveedorTenantId },
        select: selectDetalle(ProveedorTenantId),
      });
      if (!pedido) throw createError.notFound("Pedido no encontrado");
      return NextResponse.json(await detallePedido(ProveedorTenantId, pedido));
    }

    const { page, limit } = query;
    const condiciones: Prisma.PedidoB2BWhereInput[] = [];

    if (query.q) {
      const numero = leerNumeroPedido(query.q);
      // Cada palabra tiene que estar en el nombre o en el apellido del cliente
      const palabras = query.q.split(/\s+/).filter(Boolean);
      const porNombre: Prisma.PedidoB2BWhereInput = {
        PersonaCliente: {
          Persona: {
            AND: palabras.map((palabra) => ({
              OR: [
                { Nombre: { contains: palabra, mode: "insensitive" as const } },
                { Apellido: { contains: palabra, mode: "insensitive" as const } },
              ],
            })),
          },
        },
      };
      condiciones.push(numero === null ? porNombre : { OR: [{ NumeroPedido: numero }, porNombre] });
    }

    const where: Prisma.PedidoB2BWhereInput = {
      ProveedorTenantId,
      ...(query.estado && query.estado.length > 0 ? { Estado: { in: query.estado } } : {}),
      ...(query.origen ? { Origen: query.origen } : {}),
      ...(query.clienteId !== undefined ? { PersonaClienteId: BigInt(query.clienteId) } : {}),
      ...(condiciones.length > 0 ? { AND: condiciones } : {}),
    };

    const params = { page, limit, skip: (page - 1) * limit };
    const [total, pedidos] = await Promise.all([
      prisma.pedidoB2B.count({ where }),
      prisma.pedidoB2B.findMany({
        where,
        orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
        skip: params.skip,
        take: params.limit,
        select: selectFila,
      }),
    ]);

    return NextResponse.json(createPaginationResponse(pedidos.map(filaPedido), total, params));
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ POST ------------------------------ */

/**
 * POST pedido interno (D10): `{ clienteId, renglones: [{ articuloId, cantidad }],
 * condicionPago, formaEntrega?, notas? }`. Nunca llegan precios ni totales (R2).
 *
 * - `?validar=true` → 200 `{ guardado: false, validacion }` con errores, avisos y renglones
 *   calculados; no guarda nada.
 * - Si no → 201 `{ guardado: true, pedido, avisos }`. Queda `PENDIENTE` y reserva; los
 *   motivos de revisión llegan como avisos (el proveedor ya decidió, Q3).
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PEDIDOS_B2B,
      tipoComercio: "PROVEEDOR",
    });

    const { validar } = validarInternoQuerySchema.parse(paramsDeLaQuery(req));
    const body = crearPedidoInternoSchema.parse(await req.json().catch(() => null));

    const resultado = await crearPedidoInterno(prisma, {
      proveedorTenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
      clienteId: body.clienteId,
      renglones: body.renglones,
      condicionPago: body.condicionPago,
      formaEntrega: body.formaEntrega,
      notas: body.notas,
      validar,
    });

    return NextResponse.json(resultado, { status: resultado.guardado ? 201 : 200 });
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ PATCH ------------------------------ */

/**
 * PATCH `{ id, accion }` (D8, D17):
 * - `ACEPTAR` → `{ id, numeroTexto, estado, renglones, hayAReponer }` (reserva lo que hay).
 * - `RECHAZAR` + `motivo` → `{ id, numeroTexto, estado }` (libera lo reservado).
 * - `CAMBIAR_FORMA_ENTREGA` + `formaEntrega` → `{ id, numeroTexto, estado, formaEntrega }`.
 *
 * Un pedido que no es del proveedor es un 404; una acción que el estado no permite, un 409.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PEDIDOS_B2B,
      tipoComercio: "PROVEEDOR",
    });

    const cambio = modificarPedidoProveedorSchema.parse(await req.json().catch(() => null));
    const base = {
      pedidoId: BigInt(cambio.id),
      proveedorTenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
    };

    switch (cambio.accion) {
      case "ACEPTAR":
        return NextResponse.json(await aceptarPedido(prisma, base));
      case "RECHAZAR":
        return NextResponse.json(await rechazarPedido(prisma, { ...base, motivo: cambio.motivo }));
      case "CAMBIAR_FORMA_ENTREGA":
        return NextResponse.json(
          await cambiarFormaEntrega(prisma, { ...base, formaEntrega: cambio.formaEntrega }),
        );
    }
  } catch (error) {
    return handleError(error);
  }
}
