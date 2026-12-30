/**
 * Pedidos B2B que recibe el proveedor (SPEC-PROV-005, §5.2, D8, D10, D17, D19).
 *
 * - GET: la bandeja paginada (`?estado=&origen=&q=&clienteId=&preventistaId=&porVencerHoy=&page=&limit=`) o,
 *   con `?Id=`, el detalle completo con la línea de tiempo, la venta y la reserva; con
 *   `?Id=&paraVenta=true`, lo que el POS precarga para facturar el pedido (SPEC-PROV-006).
 * - POST: pedido `INTERNO` para un cliente del proveedor; con `?validar=true` solo
 *   devuelve errores y avisos, sin guardar (200). Si guarda, 201.
 * - PATCH `{ id, accion }`: `ACEPTAR`, `RECHAZAR` (con `motivo`), `CAMBIAR_FORMA_ENTREGA`,
 *   `VOLVER_A_RESERVAR` (reserva vencida, PROV-006 D13), `ANULAR` (PROV-008 D7), `ACEPTAR_DIFERENCIA`
 *   o `RECHAZAR_DIFERENCIA` (la diferencia que informó la tienda, PROV-009 D11).
 *
 * El comercio sale siempre de la sesión (R4): toda lectura filtra por
 * `ProveedorTenantId` y un pedido ajeno es "no existe". Los estados y la reserva los
 * mueven las funciones de `@/lib/pedidos/crearPedido` y `vencimiento` (D18, R1); acá no se
 * escribe nada.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { anularPedido } from "@/lib/entregas/anular";
import { conResultadoFiscalNc } from "@/lib/entregas/fiscalNc";
import { aceptarDiferencia, rechazarDiferencia } from "@/lib/pedidos/diferencias";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import { avisarDiferenciaResuelta } from "@/lib/marketplace/recepcion/avisos";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  aceptarPedido,
  cambiarFormaEntrega,
  crearPedidoInterno,
  rechazarPedido,
} from "@/lib/pedidos/crearPedido";
import { resumenPedido, textoEstado } from "@/lib/pedidos/estado";
import {
  linkDeLaFactura,
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import { estadoPagoDeFactura } from "@/lib/pedidos/estadoPago";
import { entregaDelPedido, SELECT_ENTREGA_PEDIDO } from "@/lib/pedidos/entrega";
import { datosParaVenta, huboCorrimientoAlFacturar, textoAvisoFactura } from "@/lib/pedidos/facturarPedido";
import { formatearNumeroPedido, leerNumeroPedido } from "@/lib/pedidos/numero";
import { volverAReservar } from "@/lib/pedidos/vencimiento";
import { linksDeFotos } from "@/lib/calle/foto";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario } from "@/lib/preventa/preventistas";
import { fechaDeDb } from "@/lib/reparto/contexto";
import { rangoDiaArgentina } from "@/lib/utils/rangoFechas";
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

/**
 * Vencimiento de la reserva y si ya venció (D11): solo un pedido `PENDIENTE` tiene reserva.
 * `vencida` es la marca que pone la tarea diaria al liberar; habilita "Volver a reservar".
 */
function reservaDelPedido(p: { Estado: string; ReservaVenceEn: Date | null; ReservaVencida: boolean }) {
  const pendiente = p.Estado === "PENDIENTE";
  return {
    venceEn: pendiente ? p.ReservaVenceEn : null,
    vencida: pendiente && p.ReservaVencida,
  };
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
  ReservaVenceEn: true,
  ReservaVencida: true,
  PersonaClienteId: true,
  PreventistaUsuarioId: true,
  EstadoDiferencia: true,
  EntregadoEnCalle: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  Tienda: { select: { Id: true, Nombre: true } },
  ...SELECT_ENTREGA_PEDIDO,
} satisfies Prisma.PedidoB2BSelect;

type FilaLeida = Prisma.PedidoB2BGetPayload<{ select: typeof selectFila }>;

/**
 * Fila de la bandeja:
 * `{ id, numero, numeroTexto, cliente: { id, nombre }, tienda: { id, nombre } | null,
 * origen, estado, estadoTexto, total, formaEntrega, motivoRevision, fecha, reservaVenceEn,
 * reservaVencida, entrega: { fecha, zonaId, zonaNombre, texto }, estadoDiferencia }`. `tienda` es `null` si el
 * cliente no usa PuntoX. `reservaVenceEn` y `reservaVencida` solo valen en un pedido `PENDIENTE`
 * (D11). `entrega` (SPEC-PROV-007): la fecha estimada de entrega o de retiro y su zona; todo
 * `null` si el proveedor no tiene zonas (R6). `estadoDiferencia` (SPEC-PROV-009): `INFORMADA`,
 * `ACEPTADA`, `RECHAZADA` o `null` si la tienda no informó ninguna. `preventista` (SPEC-CALLE-002):
 * el nombre de quien lo tomó en la calle; solo viene en esos pedidos. `entregadoEnCalle: true`: ya lo
 * entregó un preventista; solo viene en esos.
 */
function filaPedido(p: FilaLeida, preventistas: ReadonlyMap<bigint, string>) {
  const reserva = reservaDelPedido(p);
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
    reservaVenceEn: reserva.venceEn,
    reservaVencida: reserva.vencida,
    entrega: entregaDelPedido(p),
    estadoDiferencia: p.EstadoDiferencia,
    ...(p.EntregadoEnCalle && { entregadoEnCalle: true }),
    ...(p.PreventistaUsuarioId && {
      preventista: preventistas.get(p.PreventistaUsuarioId) ?? "Preventista",
    }),
  };
}

/** Nombres de quienes tomaron los pedidos de la página. */
async function preventistasDeLaPagina(
  proveedorTenantId: bigint,
  filas: readonly FilaLeida[],
): Promise<Map<bigint, string>> {
  const ids = [...new Set(filas.flatMap((p) => p.PreventistaUsuarioId ?? []))];
  if (ids.length === 0) return new Map();
  const usuarios = await prisma.usuario.findMany({
    where: { TenantId: proveedorTenantId, Id: { in: ids } },
    select: SELECT_NOMBRE_USUARIO,
  });
  return new Map(usuarios.map((u) => [u.Id, nombreDeUsuario(u)]));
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
    ReservaVenceEn: true,
    ReservaVencida: true,
    ComprobanteVentaId: true,
    FechaFacturacion: true,
    UsuarioFacturacionId: true,
    AvisoFacturaPendiente: true,
    UsuarioAceptacionId: true,
    UsuarioCreadorId: true,
    PersonaClienteId: true,
    // SPEC-PROV-009: lo que confirmó la tienda y la diferencia que informó
    RecepcionConfirmada: true,
    FechaRecepcion: true,
    EstadoDiferencia: true,
    ComentarioRechazo: true,
    NotaCreditoDiferenciaId: true,
    // Número de la NC de la diferencia, con el mismo formato que la factura (select mínimo; se valida el comercio al leerlo)
    NotaCreditoDiferencia: {
      select: {
        TenantId: true,
        Numero: true,
        FacturaElectronica: { select: { Estado: true, CAE: true, PuntoVenta: true, CbteNumero: true } },
      },
    },
    ...SELECT_ENTREGA_PEDIDO,
    ComprobanteVenta: { select: SELECT_COMPROBANTE_PEDIDO },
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
        CantidadFacturada: true,
        AgregadoAlFacturar: true,
        PrecioUnitario: true,
        Subtotal: true,
        PrecioListaSnapshot: true,
        PorcentajeDescuento: true,
        Promocion: { select: { Nombre: true } },
        CantidadEntregada: true,
        CantidadRecibida: true,
        MotivoDiferenciaRecepcion: true,
        ComentarioRecepcion: true,
        Articulo: { select: { DescuentaStock: true } },
      },
    },
    // SPEC-CALLE-002 D9: lo entregó el preventista en el momento
    EntregadoEnCalle: true,
    FechaEntregaCalle: true,
    EntregadoPorUsuarioId: true,
    PapelesPendientes: true,
    RemitoEntrega: { select: { Id: true, Numero: true, Total: true } },
    // SPEC-CALLE-003 D6: la entrega que marcó el repartidor con el teléfono
    Paradas: {
      where: { MarcadaDesdeCalle: true },
      orderBy: { Id: "desc" },
      take: 1,
      select: { UsuarioResultadoId: true, FechaResultado: true, ComprobanteEntregaPath: true },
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
  if (pedido.UsuarioFacturacionId) ids.add(pedido.UsuarioFacturacionId);
  if (pedido.EntregadoPorUsuarioId) ids.add(pedido.EntregadoPorUsuarioId);
  for (const e of pedido.Eventos) if (e.UsuarioId) ids.add(e.UsuarioId);
  for (const p of pedido.Paradas ?? []) if (p.UsuarioResultadoId) ids.add(p.UsuarioResultadoId);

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

/** Los recibos que hizo el preventista al entregar (SPEC-CALLE-002 D18), y si ya los rindió. */
async function cobrosDeLaEntrega(proveedorTenantId: bigint, pedidoId: bigint) {
  const cobros = await prisma.comprobante_CuentaCorriente.findMany({
    where: {
      PedidoB2BId: pedidoId,
      Comprobante: { TenantId: proveedorTenantId, EstaEliminado: false },
    },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      Comprobante: { select: { Numero: true, Total: true } },
      RendicionCalle: { select: { Estado: true } },
    },
  });
  return cobros.map((c) => ({
    id: Number(c.Id),
    numero: c.Comprobante.Numero,
    total: Number(c.Comprobante.Total),
    rendido: c.RendicionCalle?.Estado === "RECIBIDA",
  }));
}

/**
 * Detalle del pedido:
 * `{ id, numero, numeroTexto, estado, estadoTexto, resumen, origen, cliente { id, nombre,
 * direccion, telefono, mail }, tienda | null, sucursalEntrega | null, deposito,
 * condicionPago, formaEntrega, total, montoMinimoAplicado, notasTienda, notasProveedor,
 * motivoRevision, detalleRevision, motivoRechazo, fechaCreacion, fechaReserva,
 * fechaAceptacion, creadoPor, aceptadoPor, reserva, entrega, venta, textoAviso, recepcion,
 * renglones, lineaDeTiempo }`.
 *
 * `recepcion` (SPEC-PROV-009): `{ confirmada, fecha, estadoDiferencia ("INFORMADA" | "ACEPTADA" |
 * "RECHAZADA" | null), comentarioRechazo, notaCreditoDiferenciaId, notaCreditoDiferenciaNumero }`. Es lo que la tienda guardó en
 * el pedido: el proveedor no ve nada más de su comercio.
 *
 * `entrega`: `{ fecha ("AAAA-MM-DD" o null), zonaId, zonaNombre, texto }` (SPEC-PROV-007).
 *
 * `entregaEnLaCalle` (SPEC-CALLE-003): `{ por, fecha, foto }`, quién la marcó desde el teléfono y el link
 * (vence) de la foto o la firma; solo viene en esos pedidos.
 *
 * `entregadoEnElMomento` (SPEC-CALLE-002 D9): `{ por, fecha, papelesPendientes, remito { id, numero,
 * total } | null, cobros [{ id, numero, total, rendido }] }`, lo que entregó y cobró un preventista;
 * solo viene en esos pedidos.
 *
 * `reserva`: `{ venceEn, vencida }`, solo con valores en un pedido `PENDIENTE` (D11).
 * `venta`: `null` hasta que se factura; después `{ comprobanteId, numero ("0001-00000123"),
 * tipo ("Factura A"), total, fecha, facturadoPor (nombre o null), link (URL pública vigente o
 * null), facturaPendiente (ARCA todavía no la autorizó: la tienda no ve el link), pago { estado
 * ("PAGADA" | "PARCIAL" | "PENDIENTE"), pendiente } (D10; `null` si la factura se dio de baja) }`.
 * `textoAviso`: el mensaje para "Compartir aviso" por WhatsApp (`textoAvisoFactura` con el
 * nombre del proveedor y el link); solo en `FACTURADO` y con la factura ya lista, si no `null`.
 *
 * Renglón: `{ id, articuloId, codigo, descripcion, codigoBarra, unidad, unidadesPorBulto,
 * cantidad (pedida), reservada, aReponer, cantidadFacturada, agregadoAlFacturar,
 * precioUnitario, subtotal, precioLista, promocion ({ nombre } o null), porcentaje,
 * cantidadEntregada, cantidadRecibida, motivoRecepcion, comentarioRecepcion }`. Los tres de
 * SPEC-PROV-013 son `null` en los pedidos viejos. `cantidadRecibida`, `motivoRecepcion` y `comentarioRecepcion` son lo que
 * contó la tienda (`null` si no confirmó). `aReponer` es lo que quedó sin reserva, solo en un pedido
 * `PENDIENTE` y de un artículo que descuenta stock. `agregadoAlFacturar`: renglón que no
 * estaba en el pedido y se sumó al facturar (cantidad 0, `cantidadFacturada` > 0).
 * Línea de tiempo: `{ id, fecha, accion, estadoAnterior, estadoNuevo, lado, usuario,
 * detalle, visibleTienda, comprobanteId, repartoId }`, completa y con el nombre de cada usuario.
 */
async function detallePedido(proveedorTenantId: bigint, pedido: DetalleLeido, origen: string) {
  const autor = await autoresDelPedido(proveedorTenantId, pedido);
  const conReserva = (ESTADOS_CON_RESERVA as readonly string[]).includes(pedido.Estado);

  const comprobante = pedido.ComprobanteVenta;
  const link = comprobante ? await linkDeLaFactura(comprobante, proveedorTenantId, origen) : null;
  const facturador = pedido.UsuarioFacturacionId ? autor(pedido.UsuarioFacturacionId) : null;
  // D10: estado de pago de la factura (de la cuenta corriente del cliente de este pedido)
  const pago =
    comprobante && !comprobante.EstaEliminado
      ? await estadoPagoDeFactura(prisma, proveedorTenantId, pedido.PersonaClienteId, comprobante.Id)
      : null;
  const venta = comprobante
    ? {
        comprobanteId: Number(comprobante.Id),
        numero: numeroDeLaFactura(comprobante),
        tipo: tipoDeLaFactura(comprobante),
        total: Number(comprobante.Total),
        fecha: comprobante.Fecha,
        facturadoPor: facturador?.lado === "PROVEEDOR" ? facturador.usuario : null,
        link,
        facturaPendiente: pedido.AvisoFacturaPendiente,
        pago,
      }
    : null;

  const parada = pedido.Paradas?.[0];
  const path = parada?.ComprobanteEntregaPath;
  const entregaEnLaCalle = parada && {
    por: autor(parada.UsuarioResultadoId).usuario,
    fecha: parada.FechaResultado,
    foto: path
      ? ((await linksDeFotos(BigInt(proveedorTenantId), [path], "entregas")).get(path) ?? null)
      : null,
  };

  const entregadoEnElMomento = pedido.EntregadoEnCalle && {
    por: autor(pedido.EntregadoPorUsuarioId).usuario,
    fecha: pedido.FechaEntregaCalle,
    papelesPendientes: pedido.PapelesPendientes,
    remito: pedido.RemitoEntrega && {
      id: Number(pedido.RemitoEntrega.Id),
      numero: pedido.RemitoEntrega.Numero,
      total: Number(pedido.RemitoEntrega.Total),
    },
    cobros: await cobrosDeLaEntrega(proveedorTenantId, pedido.Id),
  };

  // "Compartir aviso": con la factura todavía sin autorizar no hay nada que compartir
  let textoAviso: string | null = null;
  const facturado =
    pedido.Estado === "FACTURADO" || (pedido.EntregadoEnCalle && comprobante !== null);
  if (facturado && !pedido.AvisoFacturaPendiente) {
    const aviso = textoAvisoFactura({
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      formaEntrega: pedido.FormaEntrega,
      sucursalNombre: pedido.Deposito.Nombre,
      proveedorNombre: await nombreDelProveedor(prisma, proveedorTenantId, ""),
      // SPEC-PROV-007 D8: el aviso dice el día; si se corrió al facturar, lo cuenta
      fechaEntrega: fechaDeDb(pedido.FechaEntregaEstimada),
      fechaCambio: huboCorrimientoAlFacturar(pedido.Eventos),
      yaEntregado: pedido.EntregadoEnCalle,
    });
    textoAviso = link ? `${aviso}. Factura: ${link}` : `${aviso}.`;
  }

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
    reserva: reservaDelPedido(pedido),
    entrega: entregaDelPedido(pedido),
    ...(entregaEnLaCalle && { entregaEnLaCalle }),
    ...(entregadoEnElMomento && { entregadoEnElMomento }),
    venta,
    textoAviso,
    recepcion: {
      confirmada: pedido.RecepcionConfirmada,
      fecha: pedido.FechaRecepcion,
      estadoDiferencia: pedido.EstadoDiferencia,
      comentarioRechazo: pedido.ComentarioRechazo,
      notaCreditoDiferenciaId:
        pedido.NotaCreditoDiferenciaId === null ? null : Number(pedido.NotaCreditoDiferenciaId),
      // Solo si la NC es del proveedor de la sesión: "0003-00000890" con CAE, el número interno si no
      notaCreditoDiferenciaNumero:
        pedido.NotaCreditoDiferencia && pedido.NotaCreditoDiferencia.TenantId === proveedorTenantId
          ? numeroDeLaFactura(pedido.NotaCreditoDiferencia)
          : null,
    },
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
          conReserva && d.Articulo.DescuentaStock ? Math.max(0, redondearCantidad(pedida - reservada)) : 0,
        cantidadFacturada: Number(d.CantidadFacturada),
        agregadoAlFacturar: d.AgregadoAlFacturar,
        precioUnitario: Number(d.PrecioUnitario),
        subtotal: Number(d.Subtotal),
        precioLista: d.PrecioListaSnapshot === null ? null : Number(d.PrecioListaSnapshot),
        promocion: d.Promocion ? { nombre: d.Promocion.Nombre } : null,
        porcentaje: d.PorcentajeDescuento === null ? null : Number(d.PorcentajeDescuento),
        cantidadEntregada: d.CantidadEntregada === null ? null : Number(d.CantidadEntregada),
        cantidadRecibida: d.CantidadRecibida === null ? null : Number(d.CantidadRecibida),
        motivoRecepcion: d.MotivoDiferenciaRecepcion,
        comentarioRecepcion: d.ComentarioRecepcion,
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
 * más viejo. `?q=` busca por número (`PED-000123`, `123`) o por nombre del cliente;
 * `?porVencerHoy=true` deja los `PENDIENTE` cuya reserva vence hoy (día argentino, D12);
 * `?zonaId=` deja los de esa zona de reparto y `?sortBy=fechaEntrega&sortOrder=` los ordena por
 * fecha de entrega (SPEC-PROV-007; sin fecha, al final); `?conDiferencias=true` deja los que tienen
 * una diferencia de la tienda sin resolver (SPEC-PROV-009); los filtros se combinan. Con `?Id=`, el detalle de `detallePedido` (404 si no es del proveedor);
 * con `?Id=&paraVenta=true`, `datosParaVenta` (lo que el POS precarga, D1).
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

    if (query.paraVenta && query.Id === undefined) {
      throw createError.validation("Indicá el pedido que querés facturar");
    }

    if (query.Id !== undefined && query.paraVenta) {
      return NextResponse.json(
        await datosParaVenta(prisma, { tenantId: ProveedorTenantId, pedidoId: query.Id }),
      );
    }

    if (query.Id !== undefined) {
      const pedido = await prisma.pedidoB2B.findFirst({
        where: { Id: BigInt(query.Id), ProveedorTenantId },
        select: selectDetalle(ProveedorTenantId),
      });
      if (!pedido) throw createError.notFound("Pedido no encontrado");
      return NextResponse.json(await detallePedido(ProveedorTenantId, pedido, req.nextUrl.origin));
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

    // D12: pendientes con la reserva vigente que vence hoy (hora Argentina, R8)
    if (query.porVencerHoy) {
      const { desde, hasta } = rangoDiaArgentina(new Date());
      condiciones.push({
        Estado: "PENDIENTE",
        ReservaVencida: false,
        ReservaVenceEn: { gte: desde, lt: hasta },
      });
    }

    const where: Prisma.PedidoB2BWhereInput = {
      ProveedorTenantId,
      ...(query.estado && query.estado.length > 0 ? { Estado: { in: query.estado } } : {}),
      ...(query.origen ? { Origen: query.origen } : {}),
      ...(query.clienteId !== undefined ? { PersonaClienteId: BigInt(query.clienteId) } : {}),
      ...(query.preventistaId !== undefined
        ? { PreventistaUsuarioId: BigInt(query.preventistaId) }
        : {}),
      // SPEC-PROV-007: la bandeja por zona de reparto (siempre del proveedor de la sesión)
      ...(query.zonaId !== undefined ? { ZonaRepartoId: BigInt(query.zonaId) } : {}),
      // SPEC-PROV-009 D11: la bandeja "Con diferencias"
      ...(query.conDiferencias ? { EstadoDiferencia: "INFORMADA" as const } : {}),
      ...(condiciones.length > 0 ? { AND: condiciones } : {}),
    };

    // `sortBy=fechaEntrega`: los más próximos primero y los que no tienen fecha al final
    const orderBy: Prisma.PedidoB2BOrderByWithRelationInput[] =
      query.sortBy === "fechaEntrega"
        ? [
            { FechaEntregaEstimada: { sort: query.sortOrder ?? "asc", nulls: "last" } },
            { FechaCreacion: "desc" },
            { Id: "desc" },
          ]
        : [{ FechaCreacion: query.sortOrder ?? "desc" }, { Id: query.sortOrder ?? "desc" }];

    const params = { page, limit, skip: (page - 1) * limit };
    const [total, pedidos] = await Promise.all([
      prisma.pedidoB2B.count({ where }),
      prisma.pedidoB2B.findMany({
        where,
        orderBy,
        skip: params.skip,
        take: params.limit,
        select: selectFila,
      }),
    ]);

    const preventistas = await preventistasDeLaPagina(ProveedorTenantId, pedidos);
    return NextResponse.json(
      createPaginationResponse(
        pedidos.map((p) => filaPedido(p, preventistas)),
        total,
        params,
      ),
    );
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
 * Avisa a la tienda que se resolvió la diferencia (SPEC-PROV-009, D23). Va después de la
 * transacción de `aceptarDiferencia` / `rechazarDiferencia` y nunca rompe la respuesta: un aviso
 * que falla se loguea.
 */
async function avisarResolucion(pedidoId: bigint, aceptada: boolean): Promise<void> {
  try {
    await avisarDiferenciaResuelta({ pedidoId, aceptada });
  } catch (error) {
    console.error("[portal-proveedor/pedidos] No se pudo avisar la resolución de la diferencia:", error);
  }
}

/**
 * PATCH `{ id, accion }` (D8, D17):
 * - `ACEPTAR` → `{ id, numeroTexto, estado, renglones, hayAReponer }` (reserva lo que hay).
 * - `VOLVER_A_RESERVAR` → `{ id, numeroTexto, estado, reservaVenceEn, renglones, hayAReponer }`;
 *   cada renglón `{ articuloId, descripcion, cantidad, reservada, aReponer }` (lo reservado
 *   frente a lo pedido). Solo en un `PENDIENTE` con la reserva vencida (D13), si no 409.
 * - `RECHAZAR` + `motivo` → `{ id, numeroTexto, estado }` (libera lo reservado).
 * - `CAMBIAR_FORMA_ENTREGA` + `formaEntrega` → `{ id, numeroTexto, estado, formaEntrega }`.
 * - `ANULAR` + `motivo?` (SPEC-PROV-008 D7; pide también `ventas:set`, porque emite la NC) →
 *   `{ pedidoId, estadoPedido, notaCredito (con `fiscal`) | null, pendiente | null }`. Solo un
 *   pedido `FACTURADO` o `NO_ENTREGADO`: acredita el total en el depósito del pedido, a cuenta
 *   corriente. Sin la caja del depósito o con la factura sin CAE queda un pendiente para la caja
 *   (D15) y el pedido se anula igual. ARCA va después del commit.
 *
 * - `ACEPTAR_DIFERENCIA` + `volvioAlDeposito` (SPEC-PROV-009 D11; pide también `ventas:set`, porque
 *   emite la NC) → `{ pedidoId, estadoDiferencia, notaCredito (con `fiscal`) | null, pendiente | null,
 *   bajas }`. Solo con una diferencia `INFORMADA` (si no, 409): NC o devolución por lo que la tienda
 *   contó de menos, en el depósito y a cuenta corriente; sin `volvioAlDeposito`, una baja. Sin la caja
 *   del depósito o con la factura sin CAE queda un pendiente para la caja y la diferencia se acepta igual.
 * - `RECHAZAR_DIFERENCIA` + `comentario` (1 a 500 caracteres) → `{ pedidoId, estadoDiferencia }`.
 *   Solo con una diferencia `INFORMADA` (si no, 409). No emite nada.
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
      case "VOLVER_A_RESERVAR":
        return NextResponse.json({
          estado: "PENDIENTE",
          ...(await volverAReservar(prisma, {
            pedidoId: base.pedidoId,
            tenantId: base.proveedorTenantId,
            usuarioId: base.usuarioId,
          })),
        });
      case "RECHAZAR":
        return NextResponse.json(await rechazarPedido(prisma, { ...base, motivo: cambio.motivo }));
      case "CAMBIAR_FORMA_ENTREGA":
        return NextResponse.json(
          await cambiarFormaEntrega(prisma, { ...base, formaEntrega: cambio.formaEntrega }),
        );
      case "ANULAR": {
        // La NC la emite el comercio con el permiso de ventas: se pide además de `pedidos_b2b:set`
        await getAuthContext({ req, permission: SET_PERMISSIONS.VENTAS, tipoComercio: "PROVEEDOR" });
        const resultado = await anularPedido({
          tenantId: base.proveedorTenantId,
          usuarioId: base.usuarioId,
          pedidoId: base.pedidoId,
          motivo: cambio.motivo,
        });
        // La NC sale por el depósito del pedido: es la sucursal de ARCA (CAJA-3)
        const deposito = resultado.notaCredito
          ? await prisma.pedidoB2B.findFirst({
              where: { Id: base.pedidoId, ProveedorTenantId: base.proveedorTenantId },
              select: { DepositoId: true },
            })
          : null;
        return NextResponse.json(
          deposito
            ? await conResultadoFiscalNc(resultado, {
                tenantId: base.proveedorTenantId,
                usuarioId: base.usuarioId,
                sucursalId: deposito.DepositoId,
              })
            : resultado,
        );
      }
      case "ACEPTAR_DIFERENCIA": {
        // La NC la emite el comercio con el permiso de ventas: se pide además de `pedidos_b2b:set`
        const ventas = await getAuthContext({
          req,
          permission: SET_PERMISSIONS.VENTAS,
          tipoComercio: "PROVEEDOR",
        });
        const resultado = await aceptarDiferencia({
          tenantId: base.proveedorTenantId,
          usuarioId: base.usuarioId,
          sucursalId: ventas.sucursalId,
          pedidoId: base.pedidoId,
          volvioAlDeposito: cambio.volvioAlDeposito,
        });
        await avisarResolucion(base.pedidoId, true);
        // La NC sale por el depósito del pedido: es la sucursal de ARCA (CAJA-3)
        const deposito = resultado.notaCredito
          ? await prisma.pedidoB2B.findFirst({
              where: { Id: base.pedidoId, ProveedorTenantId: base.proveedorTenantId },
              select: { DepositoId: true },
            })
          : null;
        return NextResponse.json(
          deposito
            ? await conResultadoFiscalNc(resultado, {
                tenantId: base.proveedorTenantId,
                usuarioId: base.usuarioId,
                sucursalId: deposito.DepositoId,
              })
            : resultado,
        );
      }
      case "RECHAZAR_DIFERENCIA": {
        const resultado = await rechazarDiferencia({
          tenantId: base.proveedorTenantId,
          usuarioId: base.usuarioId,
          pedidoId: base.pedidoId,
          comentario: cambio.comentario,
        });
        await avisarResolucion(base.pedidoId, false);
        return NextResponse.json(resultado);
      }
    }
  } catch (error) {
    return handleError(error);
  }
}
