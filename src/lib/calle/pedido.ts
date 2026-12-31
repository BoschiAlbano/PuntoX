/**
 * El pedido del preventista (SPEC-CALLE-002 D7, D12, R2, R3): enviar, agregar a uno previo y ver
 * los propios. Precios, reserva y revisión son del núcleo de pedidos; acá van la cartera, la clave
 * del envío, la visita y los avisos.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores, type DatosNotificacion } from "@/lib/notificaciones/notificar";
import { agregarAlPedido, validarAgregado } from "@/lib/pedidos/agregar";
import type { ContextoPedido, RenglonEntrada } from "@/lib/pedidos/carrito";
import {
  crearPedidoPreventista,
  enTransaccion,
  validarPedidoPreventista,
} from "@/lib/pedidos/crearPedido";
import { textoEstado } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario } from "@/lib/preventa/preventistas";
import { parseFechaDesde, sumarDias } from "@/lib/utils/rangoFechas";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { cobradoDelPedido } from "@/lib/cuentaCorriente/cobrosEnEspera";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import type { AgregarAPedidoInput, PedidoCalleInput } from "@/lib/validations/calle.schema";
import { clienteDeMiCartera, type ContextoCalle } from "./contexto";
import { loQueLleva } from "./loQueLleva";
import { unaSolaVez } from "./operacion";
import { marcarVisitaConPedido } from "./visita";

type Tx = Prisma.TransactionClient;

/** Días de "Mis pedidos". */
const DIAS_MIS_PEDIDOS = 30;

/** El mismo pedido con los artículos en otro orden es el mismo envío. */
export const renglonesEnOrden = (renglones: readonly RenglonEntrada[]) =>
  [...renglones].sort((a, b) => a.articuloId - b.articuloId).map((r) => [r.articuloId, r.cantidad]);

/** Para los avisos. El pedido ya está guardado: si no se puede leer, no es motivo para fallar. */
export async function nombrePropio(ctx: ContextoCalle): Promise<string> {
  const usuario = await prisma.usuario
    .findUnique({ where: { Id: ctx.usuarioId }, select: SELECT_NOMBRE_USUARIO })
    .catch(() => null);
  return usuario ? nombreDeUsuario(usuario) : "El vendedor";
}

/** Avisa a la administración y, si el cliente usa PuntoX, a la tienda. Después del commit. */
export async function avisar(
  ctx: ContextoCalle,
  contexto: ContextoPedido,
  pedidoId: number,
  textos: Record<"proveedor" | "tienda", Pick<DatosNotificacion, "tipo" | "titulo" | "mensaje">>,
) {
  const entidad = { entidadTipo: "PEDIDO_B2B", entidadId: String(pedidoId) };
  await Promise.all([
    notificarAdministradores(ctx.tenantId, {
      ...textos.proveedor,
      ...entidad,
      accionUrl: `/portal-proveedor/pedidos/${pedidoId}`,
    }),
    contexto.vinculo &&
      notificarAdministradores(BigInt(contexto.vinculo.tiendaTenantId), {
        ...textos.tienda,
        ...entidad,
        accionUrl: `/compras/marketplace/pedidos/${pedidoId}`,
      }),
  ]);
}

export async function validarPedidoCalle(ctx: ContextoCalle, input: PedidoCalleInput) {
  const clienteId = await clienteDeMiCartera(prisma, ctx, input.clienteId);
  return validarPedidoPreventista(prisma, {
    ...input,
    clienteId,
    proveedorTenantId: ctx.tenantId,
    usuarioId: ctx.usuarioId,
  });
}

/** Crea el pedido y deja la visita de hoy "con pedido". Reintentar con la misma clave no lo repite. */
export async function enviarPedidoCalle(ctx: ContextoCalle, input: PedidoCalleInput) {
  let contexto: ContextoPedido | null = null;
  const { respuesta, repetida } = await enTransaccion(prisma, async (tx) =>
    unaSolaVez(
      tx,
      ctx,
      {
        clave: input.clave,
        tipo: "PEDIDO",
        contenido: [
          input.clienteId,
          renglonesEnOrden(input.renglones),
          input.condicionPago,
          input.formaEntrega,
          input.notas ?? null,
        ],
      },
      async () => {
        const clienteId = await clienteDeMiCartera(tx, ctx, input.clienteId);
        const creado = await crearPedidoPreventista(tx, {
          ...input,
          clienteId,
          proveedorTenantId: ctx.tenantId,
          usuarioId: ctx.usuarioId,
        });
        await marcarVisitaConPedido(tx, ctx, {
          clienteId,
          pedidoId: BigInt(creado.pedido.id),
          ubicacion: input.ubicacion,
        });
        contexto = creado.contexto;
        const { id, numeroTexto, estado, enRevision, detalleRevision, total, hayAReponer } =
          creado.pedido;
        return { id, numeroTexto, estado, enRevision, detalleRevision, total, hayAReponer };
      },
    ),
  );

  if (!repetida && contexto) {
    const c: ContextoPedido = contexto;
    const preventista = await nombrePropio(ctx);
    const total = formatearPesos(respuesta.total);
    const tomado = `${preventista} tomó un pedido de ${c.cliente.nombre} por ${total}`;
    await avisar(ctx, c, respuesta.id, {
      proveedor: respuesta.enRevision
        ? {
            tipo: "WARNING",
            titulo: `Pedido ${respuesta.numeroTexto} en revisión`,
            mensaje: `${tomado} y necesita tu revisión: ${respuesta.detalleRevision}`,
          }
        : { tipo: "INFO", titulo: `Pedido nuevo ${respuesta.numeroTexto}`, mensaje: tomado },
      tienda: {
        tipo: "INFO",
        titulo: `Pedido ${respuesta.numeroTexto} cargado a tu nombre`,
        mensaje: `${preventista}, de ${c.proveedorNombre}, cargó un pedido por ${total}`,
      },
    });
  }
  return { ...respuesta, repetida };
}

/** El cliente de un pedido abierto o cerrado, si es de la cartera; si no, 404 (R1). */
async function clienteDelPedido(db: Tx, ctx: ContextoCalle, pedidoId: bigint): Promise<bigint> {
  const pedido = await db.pedidoB2B.findFirst({
    where: { Id: pedidoId, ProveedorTenantId: ctx.tenantId },
    select: { PersonaClienteId: true },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  return clienteDeMiCartera(db, ctx, pedido.PersonaClienteId);
}

export async function validarAgregadoCalle(
  ctx: ContextoCalle,
  id: number,
  input: AgregarAPedidoInput,
) {
  const pedidoId = BigInt(id);
  await clienteDelPedido(prisma, ctx, pedidoId);
  return validarAgregado(prisma, {
    proveedorTenantId: ctx.tenantId,
    pedidoId,
    usuarioId: ctx.usuarioId,
    renglones: input.renglones,
  });
}

/** Agrega a un pedido sin facturar de un cliente propio (D12). Vender algo cuenta como visita con pedido. */
export async function agregarAPedidoCalle(
  ctx: ContextoCalle,
  id: number,
  input: AgregarAPedidoInput,
) {
  const pedidoId = BigInt(id);
  let contexto: ContextoPedido | null = null;
  const { respuesta, repetida } = await enTransaccion(prisma, async (tx) =>
    unaSolaVez(
      tx,
      ctx,
      {
        clave: input.clave,
        tipo: "AGREGAR",
        contenido: [id, renglonesEnOrden(input.renglones)],
      },
      async () => {
        const clienteId = await clienteDelPedido(tx, ctx, pedidoId);
        const agregado = await agregarAlPedido(tx, {
          proveedorTenantId: ctx.tenantId,
          pedidoId,
          usuarioId: ctx.usuarioId,
          renglones: input.renglones,
          totalVisto: input.totalVisto,
        });
        await marcarVisitaConPedido(tx, ctx, { clienteId, pedidoId, ubicacion: input.ubicacion });
        contexto = agregado.contexto;
        return agregado.pedido;
      },
    ),
  );

  if (!repetida && contexto) {
    const c: ContextoPedido = contexto;
    const preventista = await nombrePropio(ctx);
    const sumo = `${formatearPesos(respuesta.agregado)}. Total: ${formatearPesos(respuesta.total)}`;
    const titulo = `Se agregó al pedido ${respuesta.numeroTexto}`;
    await avisar(ctx, c, respuesta.id, {
      proveedor: {
        tipo: "INFO",
        titulo,
        mensaje: `${preventista} agregó al pedido de ${c.cliente.nombre} por ${sumo}`,
      },
      tienda: {
        tipo: "INFO",
        titulo,
        mensaje: `${preventista}, de ${c.proveedorNombre}, agregó a tu pedido por ${sumo}`,
      },
    });
  }
  return { ...respuesta, repetida };
}

/** Lo que hay que saber de un pedido frenado: por qué está en revisión o por qué se rechazó. */
const motivoDe = (p: {
  Estado: string;
  DetalleRevision: string | null;
  MotivoRechazo: string | null;
}) =>
  p.Estado === "EN_REVISION" ? p.DetalleRevision : p.Estado === "RECHAZADO" ? p.MotivoRechazo : null;

const SELECT_FILA = {
  Id: true,
  NumeroPedido: true,
  Estado: true,
  Total: true,
  FechaCreacion: true,
  DetalleRevision: true,
  MotivoRechazo: true,
  EntregadoEnCalle: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
} satisfies Prisma.PedidoB2BSelect;

const filaDe = (p: Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_FILA }>) => ({
  id: Number(p.Id),
  numeroTexto: formatearNumeroPedido(p.NumeroPedido),
  cliente: nombreCliente(p.PersonaCliente.Persona),
  estado: p.Estado,
  estadoTexto:
    p.EntregadoEnCalle && p.Estado === "PENDIENTE" ? "Entregado, sin facturar" : textoEstado(p.Estado),
  motivo: motivoDe(p),
  total: Number(p.Total),
  fecha: p.FechaCreacion,
});

/** Los pedidos que tomó el preventista en los últimos 30 días, del más nuevo al más viejo. */
export async function misPedidos(ctx: ContextoCalle, f: { page: number; limit: number }) {
  const desde = parseFechaDesde(sumarDias(hoyArgentina(), -DIAS_MIS_PEDIDOS));
  const where = {
    ProveedorTenantId: ctx.tenantId,
    PreventistaUsuarioId: ctx.usuarioId,
    FechaCreacion: { gte: desde },
  };
  const [total, pedidos] = await Promise.all([
    prisma.pedidoB2B.count({ where }),
    prisma.pedidoB2B.findMany({
      where,
      orderBy: { Id: "desc" },
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: SELECT_FILA,
    }),
  ]);
  return { total, filas: pedidos.map(filaDe) };
}

export type MiPedido = Awaited<ReturnType<typeof misPedidos>>["filas"][number];

/**
 * Lo que hace falta para entregar un pedido en el momento: lo que lleva de cada artículo, lo ya
 * cobrado y si puede cobrar. `null` si el comercio no lo permite, no tiene una carga abierta en el
 * depósito del pedido o el cliente ya no es suyo.
 */
async function opcionesDeEntrega(
  ctx: ContextoCalle,
  pedido: {
    Id: bigint;
    PersonaClienteId: bigint;
    DepositoId: bigint;
    CondicionPago: string;
    Detalles: { ArticuloId: bigint; Articulo: { DescuentaStock: boolean } }[];
  },
) {
  const [perfil, carga, enCartera] = await Promise.all([
    prisma.perfilProveedor.findUnique({
      where: { TenantId: ctx.tenantId },
      select: { EntregaEnCalle: true, PreventistaCobra: true },
    }),
    prisma.cargaPreventista.count({
      where: {
        TenantId: ctx.tenantId,
        PreventistaUsuarioId: ctx.usuarioId,
        Estado: "ABIERTA",
        SucursalId: pedido.DepositoId,
      },
    }),
    prisma.carteraCliente.count({
      where: {
        TenantId: ctx.tenantId,
        PreventistaUsuarioId: ctx.usuarioId,
        PersonaClienteId: pedido.PersonaClienteId,
      },
    }),
  ]);
  if (!perfil?.EntregaEnCalle || carga === 0 || enCartera === 0) return null;
  const anticipado = pedido.CondicionPago === "ANTICIPADO";
  // PQ2: un anticipado se entrega cobrándolo; si no se puede cobrar, lo factura la caja
  if (anticipado && !perfil.PreventistaCobra) return null;

  const [lleva, cobrado] = await Promise.all([
    loQueLleva(prisma, {
      tenantId: ctx.tenantId,
      usuarioId: ctx.usuarioId,
      articuloIds: pedido.Detalles.map((d) => d.ArticuloId),
    }),
    cobradoDelPedido(prisma, { tenantId: ctx.tenantId, pedidoId: pedido.Id }),
  ]);
  return {
    puedeCobrar: perfil.PreventistaCobra,
    /** Hay que cobrar todo lo que se entrega */
    cobroObligatorio: anticipado,
    /** Cobrado en una entrega que se deshizo: se descuenta de lo que hay que cobrar */
    cobrado,
    /** Lo que queda en la carga; un artículo que no controla stock no hace falta llevarlo */
    enTuCarga: [
      ...new Set(
        pedido.Detalles.filter((d) => d.Articulo.DescuentaStock).map((d) => Number(d.ArticuloId)),
      ),
    ].map((articuloId) => ({ articuloId, queda: lleva.get(articuloId) ?? 0 })),
  };
}

/** Un pedido que tomó, o de un cliente de su cartera. */
export async function leerPedidoCalle(ctx: ContextoCalle, id: number) {
  const pedido = await prisma.pedidoB2B.findFirst({
    where: { Id: BigInt(id), ProveedorTenantId: ctx.tenantId },
    select: {
      ...SELECT_FILA,
      PersonaClienteId: true,
      PreventistaUsuarioId: true,
      Origen: true,
      CondicionPago: true,
      FormaEntrega: true,
      NotasTienda: true,
      NotasProveedor: true,
      ComprobanteVentaId: true,
      DepositoId: true,
      PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true, Telefono: true } } } },
      FechaEntregaCalle: true,
      PapelesPendientes: true,
      AvisoFacturaPendiente: true,
      RemitoEntrega: { select: { Numero: true, Total: true } },
      Detalles: {
        orderBy: { Id: "asc" },
        select: {
          Id: true,
          ArticuloId: true,
          DescripcionSnapshot: true,
          NombreUnidadVentaSnapshot: true,
          CantidadPedida: true,
          CantidadEntregada: true,
          PrecioUnitario: true,
          Subtotal: true,
          Articulo: { select: { DescuentaStock: true } },
        },
      },
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  if (pedido.PreventistaUsuarioId !== ctx.usuarioId) {
    await clienteDeMiCartera(prisma, ctx, pedido.PersonaClienteId);
  }
  const paraEntregar = pedido.Estado === "PENDIENTE" && !pedido.EntregadoEnCalle;
  return {
    ...filaDe(pedido),
    /** "Entregado en el momento" (D9): `null` si no se puede */
    entregar: paraEntregar ? await opcionesDeEntrega(ctx, pedido) : null,
    /** Lo que ya entregó, para compartir el remito y, cuando esté, la factura (D14, D15) */
    entrega: pedido.EntregadoEnCalle
      ? {
          fecha: pedido.FechaEntregaCalle,
          remitoNumero: pedido.RemitoEntrega?.Numero ?? null,
          total: Number(pedido.RemitoEntrega?.Total ?? 0),
          facturaLista: pedido.ComprobanteVentaId !== null && !pedido.AvisoFacturaPendiente,
          papelesPendientes: pedido.PapelesPendientes,
        }
      : null,
    clienteId: Number(pedido.PersonaClienteId),
    telefono: pedido.PersonaCliente.Persona.Telefono,
    condicionPago: pedido.CondicionPago,
    formaEntrega: pedido.FormaEntrega,
    notas: pedido.NotasTienda ?? pedido.NotasProveedor,
    admiteAgregar:
      (pedido.Estado === "EN_REVISION" || pedido.Estado === "PENDIENTE") &&
      pedido.ComprobanteVentaId === null &&
      !pedido.EntregadoEnCalle &&
      (pedido.Origen === "MARKETPLACE" || pedido.Origen === "PREVENTISTA"),
    renglones: pedido.Detalles.map((d) => ({
      id: Number(d.Id),
      articuloId: Number(d.ArticuloId),
      descripcion: d.DescripcionSnapshot,
      unidad: d.NombreUnidadVentaSnapshot,
      cantidad: Number(d.CantidadPedida),
      /** `null`: todavía no se entregó */
      entregada: d.CantidadEntregada === null ? null : Number(d.CantidadEntregada),
      precioUnitario: Number(d.PrecioUnitario),
      subtotal: Number(d.Subtotal),
    })),
  };
}

export type PedidoCalle = Awaited<ReturnType<typeof leerPedidoCalle>>;
