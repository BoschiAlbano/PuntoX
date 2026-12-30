/**
 * Venta del pedido B2B (SPEC-PROV-006, D1 a D10, D16, D17, D19, R1 a R4, R9, PD4).
 *
 * `crearVenta()` no sabe que viene de un pedido (R7 de la spec 1): todo lo propio del pedido
 * entra por las `opciones` y el `alConfirmar` que arma `prepararVentaPedido()`.
 *
 * - `prepararVentaPedido()`: controla el pedido, la sucursal, el cliente y los precios, y
 *   devuelve las opciones y el `alConfirmar` para `crearVenta()`.
 * - `alConfirmar`: dentro de la transacción de la venta, pasa el pedido a `FACTURADO` (T8) y
 *   guarda la factura y lo facturado por renglón. Si algo falla, no queda nada (R1).
 * - `avisarFactura()`: DESPUÉS del commit (y de ARCA): link de la factura y aviso a la tienda.
 *   Nunca lanza: una venta hecha no se deshace por un aviso.
 * - `datosParaVenta()`: lo que el POS precarga en modo pedido.
 * - `textoAvisoFactura()` y `textoCambiosFactura()`: los textos del aviso (también los usan
 *   "Compartir aviso" y la tarea diaria).
 *
 * Lo ya entregado en el momento (SPEC-CALLE-002 D9, T9, PQ3) se factura tal cual: mismas cantidades y
 * precios, en cuenta corriente, y pasa directo a `ENTREGADO`.
 *
 * Fecha de entrega (SPEC-PROV-007, D8, R5): `alConfirmar` recalcula la fecha del pedido con la
 * hora de la factura, solo para adelante, y el aviso de facturado dice el día de entrega.
 *
 * No se re-exporta desde `index.ts`: depende de la base, del link público y de las
 * notificaciones; lo importan directo las rutas y la tarea diaria.
 */
import type {
  CondicionPagoPedido,
  EstadoPedidoB2B,
  FormaEntregaPedido,
  OrigenPedidoB2B,
  Prisma,
} from "../../../prisma/generated/prisma";
import { crearOReutilizarEnlace } from "@/lib/comprobantes/enlaces";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { resolverCobrosDelPedido } from "@/lib/cuentaCorriente";
import { cobradoDelPedido } from "@/lib/cuentaCorriente/cobrosEnEspera";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { createError } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { notificarAdministradores, notificarUsuarios } from "@/lib/notificaciones/notificar";
import type { CreateComprobanteData } from "@/lib/services/comprobantes";
import { correrFechaSiHaceFalta, fechaDeDb } from "@/lib/reparto/contexto";
import { textoDia } from "@/lib/reparto/fechaEntrega";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import type { OpcionesCrearVenta, TransaccionVenta } from "@/lib/ventas/crearVenta";
import {
  buscarTransicion,
  registrarEventoPedido,
  textoEstado,
  transicionarPedido,
} from "./estado";
import { formatearNumeroPedido } from "./numero";
import { liberarReservas } from "./vencimiento";

type IdEntrada = number | bigint;

/** Cliente de Prisma (o transacción) con lo que lee `prepararVentaPedido()`. */
export type DbPrepararVenta = Pick<Prisma.TransactionClient, "pedidoB2B">;

/** Cliente de Prisma (o transacción) con lo que usan `avisarFactura()` y `datosParaVenta()`. */
export type DbAvisoFactura = Pick<Prisma.TransactionClient, "pedidoB2B" | "pedidoB2BEvento">;

/** Tolerancia al comparar importes (centavos). */

/** Largo máximo del mensaje de una notificación (`VarChar(500)` en `Notificacion`). */
const LARGO_MENSAJE = 500;

/** Comprobantes con los que se factura un pedido (D2): factura A, B o C, presupuesto o remito. */
const TIPOS_DE_PEDIDO: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
];

// ---------------------------------------------------------------------------
// Textos (puros)
// ---------------------------------------------------------------------------

/**
 * Texto del aviso de factura (D10, D17; SPEC-PROV-007 D8, corrección 2). Con la fecha de entrega:
 * - reparto: "Tu pedido PED-000123 fue facturado. Llega el martes 15/12";
 * - reparto y la fecha se corrió al facturar: "… Cambió la fecha de entrega: ahora llega el jueves 17/12";
 * - retiro: "… Listo para retirar en Casa Central desde el martes 15/12".
 * Sin fecha (proveedor sin zonas, o fuera de zona sin días estimados), como antes:
 * - reparto: "… Te avisamos el día de entrega";
 * - retiro: "… Listo para retirar en Casa Central".
 *
 * Con `proveedorNombre` arranca con el comercio ("Distribuidora Norte: tu pedido…"), para
 * "Compartir aviso" por WhatsApp a un cliente que no usa PuntoX.
 */
export function textoAvisoFactura(params: {
  numeroTexto: string;
  formaEntrega: FormaEntregaPedido;
  /** Sucursal donde se retira (el depósito del pedido). */
  sucursalNombre?: string | null;
  proveedorNombre?: string | null;
  /** Día de entrega o de retiro "AAAA-MM-DD"; `null` o ausente si el pedido no tiene fecha. */
  fechaEntrega?: string | null;
  /** `true` si la fecha se corrió al facturar (D8). */
  fechaCambio?: boolean;
  /** `true` si el preventista ya lo entregó en el momento (SPEC-CALLE-002 D9). */
  yaEntregado?: boolean;
}): string {
  const proveedor = params.proveedorNombre?.trim();
  const inicio = proveedor
    ? `${proveedor}: tu pedido ${params.numeroTexto} fue facturado`
    : `Tu pedido ${params.numeroTexto} fue facturado`;
  if (params.yaEntregado) return `${inicio}. Ya lo recibiste`;
  const dia = params.fechaEntrega ? textoDia(params.fechaEntrega) : null;
  if (params.formaEntrega === "RETIRO") {
    const lugar = params.sucursalNombre?.trim() || "el local";
    if (!dia) return `${inicio}. Listo para retirar en ${lugar}`;
    return params.fechaCambio
      ? `${inicio}. Cambió la fecha: listo para retirar en ${lugar} desde el ${dia}`
      : `${inicio}. Listo para retirar en ${lugar} desde el ${dia}`;
  }
  if (!dia) return `${inicio}. Te avisamos el día de entrega`;
  return params.fechaCambio
    ? `${inicio}. Cambió la fecha de entrega: ahora llega el ${dia}`
    : `${inicio}. Llega el ${dia}`;
}

/**
 * ¿La fecha de entrega se corrió al facturar? (D8). `alConfirmar` deja el hecho `FACTURAR` y,
 * si corrió la fecha, un `FECHA_ENTREGA` después: se mira en el historial si hay uno posterior
 * al último `FACTURAR` (por orden de Id, que no depende de relojes).
 */
export function huboCorrimientoAlFacturar(
  eventos: ReadonlyArray<{ Id: bigint | number; Accion: string }>,
): boolean {
  const ordenados = [...eventos].sort((a, b) => (BigInt(a.Id) < BigInt(b.Id) ? -1 : 1));
  const ultimaFactura = ordenados.map((e) => e.Accion).lastIndexOf("FACTURAR");
  if (ultimaFactura === -1) return false;
  return ordenados.slice(ultimaFactura + 1).some((e) => e.Accion === "FECHA_ENTREGA");
}

/** Un renglón del pedido frente a lo que se facturó. */
export interface RenglonFacturado {
  descripcion: string;
  pedida: number;
  facturada: number;
  agregado: boolean;
}

/**
 * Lo facturado frente a lo pedido, solo lo que cambió (D10): "Sprite: 1 de 2, Fanta: se
 * agregó 2". Vacío si se facturó todo igual que el pedido.
 */
export function textoCambiosFactura(renglones: readonly RenglonFacturado[]): string {
  const cambios: string[] = [];
  for (const r of renglones) {
    if (r.agregado) {
      if (r.facturada > 0) cambios.push(`${r.descripcion}: se agregó ${r.facturada}`);
    } else if (r.facturada <= 0) {
      cambios.push(`${r.descripcion}: sin facturar`);
    } else if (r.facturada < r.pedida) {
      cambios.push(`${r.descripcion}: ${r.facturada} de ${r.pedida}`);
    } else if (r.facturada > r.pedida) {
      cambios.push(`${r.descripcion}: ${r.facturada} (pediste ${r.pedida})`);
    }
  }
  return cambios.join(", ");
}

/** Link público de la factura: `{origen}/c/{token}`. Sin origen, el sitio de PuntoX. */
export function urlFactura(token: string, origen?: string): string {
  const base = (origen || process.env.NEXT_PUBLIC_SITE_URL || "https://www.puntox.com.ar")
    .trim()
    .replace(/\/+$/, "");
  return `${base}/c/${token}`;
}

/**
 * ¿La factura está lista para avisar? (D10, `COMP-3`): ARCA la autorizó (`Sí`) o no corresponde
 * ARCA (`No aplica`: presupuesto, remito o comercio sin ARCA). Es lo que se pasa como
 * `autorizado` a `avisarFactura()`.
 */
export function facturaLista(estadoVisible: string | null | undefined): boolean {
  return estadoVisible === "Sí" || estadoVisible === "No aplica";
}

// ---------------------------------------------------------------------------
// Controles de estado
// ---------------------------------------------------------------------------

/** El estado como se lee en una frase ("cancelado"). */
function estadoEnFrase(estado: EstadoPedidoB2B): string {
  const texto = textoEstado(estado);
  return texto.charAt(0).toLowerCase() + texto.slice(1);
}

/**
 * 409 si el pedido no se puede facturar (T8: solo `PENDIENTE` o `EN_REVISION`).
 * Facturado: "Este pedido ya fue facturado"; cancelado o rechazado: el texto de pantalla.
 */
function controlarFacturable(estado: EstadoPedidoB2B): void {
  if (buscarTransicion(estado, "FACTURAR")) return;
  if (estado === "FACTURADO") {
    throw createError.conflict("Este pedido ya fue facturado", { estado, accion: "FACTURAR" });
  }
  throw createError.conflict(`El pedido está ${estadoEnFrase(estado)}: no se puede facturar`, {
    estado,
    accion: "FACTURAR",
  });
}

// ---------------------------------------------------------------------------
// Preparar la venta del pedido
// ---------------------------------------------------------------------------

export interface PrepararVentaPedidoParams {
  /** Comercio de la sesión (el proveedor). */
  tenantId: IdEntrada;
  /** Usuario que factura (queda en el pedido y en el historial). */
  usuarioId: IdEntrada;
  /** Sucursal activa de la sesión. */
  sucursalId: IdEntrada;
  pedidoId: IdEntrada;
  /** Body ya validado con `createComprobanteBaseSchema`: se controla contra el pedido. */
  datosVenta: CreateComprobanteData;
}

export interface VentaPedidoPreparada {
  /** Para `crearVenta({ opciones })`. */
  opciones: OpcionesCrearVenta;
  /** Para `crearVenta({ alConfirmar })`: corre dentro de la transacción de la venta. */
  alConfirmar: (
    tx: TransaccionVenta,
    comprobante: { Id: bigint; Numero: number; TipoComprobante: number },
  ) => Promise<void>;
  pedido: {
    id: number;
    numeroTexto: string;
    estado: EstadoPedidoB2B;
    condicionPago: CondicionPagoPedido;
    formaEntrega: FormaEntregaPedido;
    tiendaTenantId: number | null;
  };
}

/** Los renglones de la venta, juntados por artículo (el mismo artículo puede venir dos veces). */
function consolidarVenta(detalles: CreateComprobanteData["detalles"]) {
  const porArticulo = new Map<number, { cantidad: number; subtotal: number; precio: number }>();
  for (const d of detalles) {
    const actual = porArticulo.get(d.articuloId);
    if (actual) {
      actual.cantidad = redondearCantidad(actual.cantidad + d.cantidad);
      actual.subtotal = redondear2(actual.subtotal + d.subtotal);
    } else {
      porArticulo.set(d.articuloId, {
        cantidad: redondearCantidad(d.cantidad),
        subtotal: redondear2(d.subtotal),
        precio: d.precio,
      });
    }
  }
  return porArticulo;
}

/**
 * 400 si la venta de un pedido ya entregado no es exactamente lo que se entregó (SPEC-CALLE-002 PQ3,
 * PD7): el cliente ya tiene el remito, y quizás un recibo, con esas cantidades y precios.
 */
function controlarLoEntregado(
  detalles: ReadonlyArray<{ ArticuloId: bigint; CantidadEntregada: unknown; PrecioUnitario: unknown }>,
  datos: CreateComprobanteData,
): void {
  const juntar = (lineas: { articuloId: number; precio: number; cantidad: number }[]) => {
    const porPrecio = new Map<string, number>();
    for (const l of lineas) {
      if (l.cantidad <= 0) continue;
      const clave = `${l.articuloId}:${redondear2(l.precio)}`;
      porPrecio.set(clave, redondearCantidad((porPrecio.get(clave) ?? 0) + l.cantidad));
    }
    return porPrecio;
  };
  const entregado = juntar(
    detalles.map((d) => ({
      articuloId: Number(d.ArticuloId),
      precio: Number(d.PrecioUnitario),
      cantidad: Number(d.CantidadEntregada ?? 0),
    })),
  );
  const vendido = juntar(datos.detalles);
  const igual =
    !datos.descuento &&
    vendido.size === entregado.size &&
    [...entregado].every(([clave, cantidad]) => vendido.get(clave) === cantidad) &&
    datos.detalles.every((d) => redondear2(d.subtotal) === redondear2(d.cantidad * d.precio));
  if (!igual) {
    throw createError.validation(
      "Este pedido ya se entregó: se factura con lo entregado y a los precios del pedido",
      { codigo: "YA_ENTREGADO" },
    );
  }
  if (datos.formasPago.some((f) => f.tipoPago !== TIPO_PAGO.CUENTA_CORRIENTE)) {
    throw createError.validation(
      "Este pedido ya se entregó: se factura en cuenta corriente y lo que cobró el preventista se descuenta solo",
      { codigo: "YA_ENTREGADO" },
    );
  }
}

/** Renglón del pedido, leído bajo el lock. */
interface RenglonBloqueado {
  Id: bigint;
  ArticuloId: bigint;
  pedida: number;
  precio: number;
}

/**
 * Reparte lo vendido de un artículo entre sus renglones del pedido (SPEC-PROV-013 PD8): lo
 * vendido a un precio del pedido va al renglón de ese precio; el resto completa lo pedido en
 * cada renglón, y el sobrante va al último. La suma es siempre lo vendido.
 */
function repartirVendido(
  renglones: RenglonBloqueado[],
  vendidos: ReadonlyArray<{ cantidad: number; precio: number }>,
): Array<{ Id: bigint; facturada: number }> {
  const filas = renglones.map((r) => ({ ...r, facturada: 0 }));
  const llenar = (destino: typeof filas, cantidad: number) => {
    let resto = cantidad;
    destino.forEach((fila, i) => {
      const falta = Math.max(redondearCantidad(fila.pedida - fila.facturada), 0);
      const toma = i === destino.length - 1 ? resto : Math.min(resto, falta);
      fila.facturada = redondearCantidad(fila.facturada + toma);
      resto = redondearCantidad(resto - toma);
    });
  };

  let sinPrecio = 0;
  for (const v of vendidos) {
    const delPrecio = filas.filter((f) => f.precio === redondear2(v.precio));
    if (delPrecio.length > 0) llenar(delPrecio, v.cantidad);
    else sinPrecio = redondearCantidad(sinPrecio + v.cantidad);
  }
  llenar(filas, sinPrecio);
  return filas;
}

/** Junta los renglones del mismo artículo, para que el aviso diga "Coca-Cola: 11 de 12" una vez. */
function juntarPorArticulo(
  detalles: ReadonlyArray<RenglonFacturado & { articuloId: bigint }>,
): RenglonFacturado[] {
  const porArticulo = new Map<bigint, RenglonFacturado>();
  for (const { articuloId, ...d } of detalles) {
    const actual = porArticulo.get(articuloId);
    if (actual) {
      actual.pedida = redondearCantidad(actual.pedida + d.pedida);
      actual.facturada = redondearCantidad(actual.facturada + d.facturada);
    } else {
      porArticulo.set(articuloId, d);
    }
  }
  return [...porArticulo.values()];
}

/**
 * Controla que la venta sea la del pedido y arma lo que se le pasa a `crearVenta()` (PD4).
 *
 * Controles, en este orden:
 * 1. el pedido es del comercio (404);
 * 2. está `PENDIENTE` o `EN_REVISION` (409: "Este pedido ya fue facturado", o el texto de
 *    pantalla si está cancelado o rechazado);
 * 3. el comprobante es factura, presupuesto o remito (400);
 * 4. la sucursal activa es el depósito (400, D1);
 * 5. el cliente de la venta es el del pedido (400, R3);
 * 6. si ya se entregó en el momento, la venta es lo entregado (400, SPEC-CALLE-002 PQ3).
 *
 * Precios y descuentos (D2): el POS precarga el precio del pedido y se pueden cambiar con los
 * permisos de siempre del POS, como en cualquier venta; el artículo agregado toma la lista del
 * cliente. El servidor no los compara con el pedido.
 *
 * Con la opción `antesDeComprobante`, la fila del pedido se bloquea (`FOR UPDATE`), se vuelve a
 * mirar el estado (409 si otro lo facturó antes) y se libera su reserva, así el descuento de
 * stock de la venta la ve libre (R4). El stock baja una sola vez, acá (R9).
 */
export async function prepararVentaPedido(
  db: DbPrepararVenta,
  params: PrepararVentaPedidoParams,
): Promise<VentaPedidoPreparada> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const sucursalId = BigInt(params.sucursalId);
  const pedidoId = BigInt(params.pedidoId);
  const datos = params.datosVenta;

  const pedido = await db.pedidoB2B.findFirst({
    where: { Id: pedidoId, ProveedorTenantId: tenantId },
    select: {
      Id: true,
      Estado: true,
      NumeroPedido: true,
      PersonaClienteId: true,
      TiendaTenantId: true,
      DepositoId: true,
      CondicionPago: true,
      FormaEntrega: true,
      EntregadoEnCalle: true,
      FechaEntregaCalle: true,
      EntregadoPorUsuarioId: true,
      Deposito: { select: { Nombre: true } },
      Detalles: {
        orderBy: { ArticuloId: "asc" },
        select: {
          ArticuloId: true,
          DescripcionSnapshot: true,
          CantidadReservada: true,
          CantidadEntregada: true,
          PrecioUnitario: true,
          Articulo: {
            select: {
              EsCombo: true,
              ArticulosCombo: { select: { ComponenteId: true, CantidadRequerida: true } },
            },
          },
        },
      },
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  controlarFacturable(pedido.Estado);

  if (!TIPOS_DE_PEDIDO.includes(datos.tipoComprobante)) {
    throw createError.validation("Un pedido se factura con factura, presupuesto o remito");
  }

  if (pedido.DepositoId !== sucursalId) {
    throw createError.validation(
      `Este pedido se factura desde ${pedido.Deposito.Nombre}. Cambiá de sucursal`,
    );
  }

  if (BigInt(datos.clienteId ?? 0) !== pedido.PersonaClienteId) {
    throw createError.validation("El cliente de la venta tiene que ser el del pedido");
  }

  const entregado = pedido.EntregadoEnCalle === true;
  if (entregado) controlarLoEntregado(pedido.Detalles, datos);

  // D6: lo reservado por el propio pedido, por artículo; con combos, a sus componentes
  const reservaPropia = new Map<number, number>();
  const sumarReserva = (articuloId: number, cantidad: number) =>
    reservaPropia.set(articuloId, redondearCantidad((reservaPropia.get(articuloId) ?? 0) + cantidad));
  for (const d of pedido.Detalles) {
    const reservada = Number(d.CantidadReservada);
    if (reservada <= 0) continue;
    if (d.Articulo.EsCombo && d.Articulo.ArticulosCombo.length > 0) {
      for (const item of d.Articulo.ArticulosCombo) {
        sumarReserva(Number(item.ComponenteId), reservada * Number(item.CantidadRequerida));
      }
    } else {
      sumarReserva(Number(d.ArticuloId), reservada);
    }
  }

  // D3: el vencimiento y la cuenta corriente sin activar salen de la condición del pedido
  const opcionesPorCondicion: Pick<OpcionesCrearVenta, "vencimientoPago" | "permitirCtaCteSinActivar"> =
    pedido.CondicionPago === "CTA_CTE"
      ? {
          vencimientoPago: { tipo: "PLAZO_CLIENTE" },
          ...(entregado && { permitirCtaCteSinActivar: true }),
        }
      : entregado
        ? // SPEC-CALLE-002 D18: lo que no se cobró al entregar vence ese día, también en un anticipado
          {
            vencimientoPago: {
              tipo: "FECHA",
              fecha: fechaArgentina(pedido.FechaEntregaCalle ?? new Date()),
            },
            permitirCtaCteSinActivar: true,
          }
      : pedido.CondicionPago === "CONTRA_ENTREGA"
        ? { vencimientoPago: { tipo: "SIN_VENCIMIENTO" }, permitirCtaCteSinActivar: true }
        : {};

  // Lo que lee `antesDeComprobante` (bajo el lock del pedido) y usa `alConfirmar`
  let bloqueado: {
    estado: EstadoPedidoB2B;
    detalles: RenglonBloqueado[];
  } | null = null;

  const antesDeComprobante = async (tx: TransaccionVenta): Promise<void> => {
    // Dos facturaciones a la vez: la segunda espera acá y ve el pedido ya facturado
    const filas = await tx.$queryRaw<Array<{ Estado: EstadoPedidoB2B; EntregadoEnCalle?: boolean }>>`
      SELECT "Estado"::text AS "Estado", "EntregadoEnCalle" FROM "PedidoB2B"
      WHERE "Id" = ${pedidoId} AND "ProveedorTenantId" = ${tenantId} FOR UPDATE`;
    if (filas.length === 0) throw createError.notFound("Pedido no encontrado");
    controlarFacturable(filas[0].Estado);
    if ((filas[0].EntregadoEnCalle === true) !== entregado) {
      throw createError.conflict("El pedido cambió: volvé a abrirlo para facturarlo");
    }

    const detalles = await tx.detallePedidoB2B.findMany({
      where: { PedidoId: pedidoId },
      // Por Id dentro del artículo: el renglón de la promoción va primero
      orderBy: [{ ArticuloId: "asc" }, { Id: "asc" }],
      select: {
        Id: true,
        ArticuloId: true,
        CantidadPedida: true,
        CantidadReservada: true,
        CantidadEntregada: true,
        PrecioUnitario: true,
      },
    });
    // Si en el medio se deshizo y se entregó otra cosa, tampoco pasa
    if (entregado) controlarLoEntregado(detalles, datos);
    // R4: el pedido deja de tener nada reservado antes de que la venta descuente el stock
    await liberarReservas(tx, {
      Id: pedidoId,
      ProveedorTenantId: tenantId,
      DepositoId: pedido.DepositoId,
      Detalles: detalles,
    });
    bloqueado = {
      estado: filas[0].Estado,
      detalles: detalles.map((d) => ({
        Id: d.Id,
        ArticuloId: d.ArticuloId,
        pedida: Number(entregado ? d.CantidadEntregada : d.CantidadPedida),
        precio: Number(d.PrecioUnitario),
      })),
    };
  };

  const alConfirmar: VentaPedidoPreparada["alConfirmar"] = async (tx, comprobante) => {
    if (!bloqueado) {
      throw createError.internal("La venta del pedido se confirmó sin haber bloqueado el pedido");
    }
    const ahora = new Date();
    const vendido = consolidarVenta(datos.detalles);

    // R3: cada renglón del pedido queda con lo que se facturó (0 si se quitó)
    const renglonesPorArticulo = new Map<number, RenglonBloqueado[]>();
    for (const d of bloqueado.detalles) {
      const articuloId = Number(d.ArticuloId);
      renglonesPorArticulo.set(articuloId, [...(renglonesPorArticulo.get(articuloId) ?? []), d]);
    }
    for (const [articuloId, renglones] of renglonesPorArticulo) {
      const ventas = datos.detalles.filter((d) => d.articuloId === articuloId);
      for (const { Id, facturada } of repartirVendido(renglones, ventas)) {
        if (facturada > 0) {
          await tx.detallePedidoB2B.update({ where: { Id }, data: { CantidadFacturada: facturada } });
        }
      }
    }

    // D2, D5: lo agregado al facturar se suma al pedido como renglón marcado (pedido 0)
    const agregados = [...vendido.entries()].filter(([articuloId]) => !renglonesPorArticulo.has(articuloId));
    if (agregados.length > 0) {
      const articulos = await tx.articulo.findMany({
        where: { Id: { in: agregados.map(([id]) => BigInt(id)) }, TenantId: tenantId },
        select: {
          Id: true,
          Codigo: true,
          CodigoBarra: true,
          CodigoBarraGenerado: true,
          Descripcion: true,
          Publicacion: { select: { EstaEliminado: true, NombreUnidadVenta: true, UnidadesPorBulto: true } },
        },
      });
      const porId = new Map(articulos.map((a) => [Number(a.Id), a]));
      const filas: Prisma.DetallePedidoB2BCreateManyInput[] = agregados.map(([articuloId, v]) => {
        const articulo = porId.get(articuloId);
        if (!articulo) throw createError.notFound("Uno o más productos no fueron encontrados");
        const publicacion = articulo.Publicacion && !articulo.Publicacion.EstaEliminado ? articulo.Publicacion : null;
        return {
          PedidoId: pedidoId,
          ArticuloId: BigInt(articuloId),
          CodigoSnapshot: articulo.Codigo ?? 0,
          DescripcionSnapshot: articulo.Descripcion.slice(0, 250),
          CodigoBarraSnapshot: (articulo.CodigoBarra ?? "").slice(0, 100),
          CodigoBarraGeneradoSnapshot: articulo.CodigoBarraGenerado ?? false,
          NombreUnidadVentaSnapshot: (publicacion?.NombreUnidadVenta ?? "Unidad").slice(0, 30),
          UnidadesPorBultoSnapshot: publicacion?.UnidadesPorBulto ?? 1,
          CantidadPedida: 0,
          CantidadReservada: 0,
          PrecioUnitario: v.precio,
          Subtotal: v.subtotal,
          CantidadFacturada: v.cantidad,
          AgregadoAlFacturar: true,
        };
      });
      await tx.detallePedidoB2B.createMany({ data: filas });
    }

    // T8, o T9 si ya se entregó (D5, D16): estado, factura y quién facturó; en revisión, cuenta como aceptado
    await transicionarPedido(tx, {
      pedidoId,
      tenantId,
      tenantLado: "PROVEEDOR",
      accion: "FACTURAR",
      usuarioId,
      comprobanteId: comprobante.Id,
      detalle: `Pedido facturado (comprobante ${comprobante.Numero})`,
      datos: {
        ComprobanteVentaId: comprobante.Id,
        FechaFacturacion: ahora,
        UsuarioFacturacionId: usuarioId,
        // D10, COMP-3: una factura de ARCA avisa cuando tiene CAE; `avisarFactura()` lo apaga
        AvisoFacturaPendiente: requiereAutorizacionAfip(comprobante.TipoComprobante),
        ...(bloqueado.estado === "EN_REVISION"
          ? { FechaAceptacion: ahora, UsuarioAceptacionId: usuarioId }
          : {}),
        ...(entregado && {
          FechaEntrega: pedido.FechaEntregaCalle,
          UsuarioEntregaId: pedido.EntregadoPorUsuarioId,
        }),
      },
    });

    // SPEC-CALLE-003 D14: lo cobrado al entregar en el momento va a esta factura. Un anticipado no
    // deja deuda en ella, salvo que ya se haya entregado: esa factura va siempre a cuenta corriente
    await resolverCobrosDelPedido(tx, {
      tenantId,
      pedidoId,
      facturaId: pedido.CondicionPago === "ANTICIPADO" && !entregado ? null : comprobante.Id,
    });

    // SPEC-PROV-007 D8, R5: con la hora de la factura la fecha de entrega puede correrse, pero
    // solo para adelante. Queda el hecho FECHA_ENTREGA (después de FACTURAR) y el aviso lo lee.
    // Lo ya entregado no tiene fecha que correr.
    if (entregado) return;
    await correrFechaSiHaceFalta(tx, {
      pedidoId,
      proveedorTenantId: tenantId,
      usuarioId,
      soloAdelante: true,
      ahora,
    });
  };

  return {
    opciones: {
      descuentaStock: true,
      permitirDiferido: false,
      ...opcionesPorCondicion,
      reservaPropia,
      antesDeComprobante,
    },
    alConfirmar,
    pedido: {
      id: Number(pedido.Id),
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      estado: pedido.Estado,
      condicionPago: pedido.CondicionPago,
      formaEntrega: pedido.FormaEntrega,
      tiendaTenantId: pedido.TiendaTenantId === null ? null : Number(pedido.TiendaTenantId),
    },
  };
}

// ---------------------------------------------------------------------------
// Aviso de factura (después del commit)
// ---------------------------------------------------------------------------

export interface AvisarFacturaParams {
  pedidoId: IdEntrada;
  /** Comercio del proveedor. */
  tenantId: IdEntrada;
  /**
   * Quien facturó. Sin él (la tarea diaria), se usa el que facturó el pedido.
   */
  usuarioId?: IdEntrada | null;
  /** La factura está lista para avisar: ver `facturaLista()`. Con `false` no hace nada. */
  autorizado: boolean;
  /** Origen del sitio para armar el link (`req.nextUrl.origin`). */
  origen?: string;
}

export type ResultadoAvisoFactura =
  | { avisado: false; motivo: "NO_AUTORIZADA" | "YA_AVISADO" | "SIN_FACTURA" | "ERROR" }
  | { avisado: true; token: string; tiendaNotificada: boolean };

/**
 * Link de la factura y aviso a la tienda, DESPUÉS del commit de la venta (D10, `COMP-3`).
 *
 * - Si la factura todavía no está lista (`autorizado: false`), no hace nada: el pedido
 *   conserva `AvisoFacturaPendiente` y la tarea diaria lo reintenta cuando tenga CAE.
 * - Crea (o reutiliza) el link, apaga `AvisoFacturaPendiente` con una actualización
 *   condicional (si otra corrida ya avisó, no repite), avisa a la tienda si el pedido tiene
 *   `TiendaTenantId` y registra `AVISO_FACTURA`.
 *
 * Nunca lanza: los errores van al log. Una venta hecha no se deshace por un aviso.
 */
export async function avisarFactura(
  db: DbAvisoFactura,
  params: AvisarFacturaParams,
): Promise<ResultadoAvisoFactura> {
  if (!params.autorizado) return { avisado: false, motivo: "NO_AUTORIZADA" };
  try {
    const tenantId = BigInt(params.tenantId);
    const pedidoId = BigInt(params.pedidoId);

    const pedido = await db.pedidoB2B.findFirst({
      where: { Id: pedidoId, ProveedorTenantId: tenantId },
      select: {
        Id: true,
        NumeroPedido: true,
        TiendaTenantId: true,
        FormaEntrega: true,
        FechaEntregaEstimada: true,
        ComprobanteVentaId: true,
        AvisoFacturaPendiente: true,
        UsuarioFacturacionId: true,
        EntregadoEnCalle: true,
        EntregadoPorUsuarioId: true,
        Deposito: { select: { Nombre: true } },
        Detalles: {
          orderBy: { Id: "asc" },
          select: {
            ArticuloId: true,
            DescripcionSnapshot: true,
            CantidadPedida: true,
            CantidadFacturada: true,
            AgregadoAlFacturar: true,
          },
        },
      },
    });
    if (!pedido?.ComprobanteVentaId) return { avisado: false, motivo: "SIN_FACTURA" };

    const usuarioId = params.usuarioId ?? pedido.UsuarioFacturacionId;
    if (usuarioId === null || usuarioId === undefined) {
      console.error("[avisarFactura] El pedido no tiene quién facturó:", String(pedidoId));
      return { avisado: false, motivo: "ERROR" };
    }

    // Si la factura no se puede compartir (sin CAE), lanza: queda pendiente para la tarea diaria
    const { token } = await crearOReutilizarEnlace(pedido.ComprobanteVentaId, tenantId, BigInt(usuarioId));

    // Una sola corrida avisa: la ruta y la tarea diaria no se pisan
    if (pedido.AvisoFacturaPendiente) {
      const { count } = await db.pedidoB2B.updateMany({
        where: { Id: pedidoId, ProveedorTenantId: tenantId, AvisoFacturaPendiente: true },
        data: { AvisoFacturaPendiente: false },
      });
      if (count === 0) return { avisado: false, motivo: "YA_AVISADO" };
    }

    const numeroTexto = formatearNumeroPedido(pedido.NumeroPedido);

    // SPEC-PROV-007 D8: el aviso dice el día de entrega; si se corrió al facturar, lo cuenta.
    // Sin fecha (R6) no hace falta mirar el historial.
    const yaEntregado = pedido.EntregadoEnCalle === true;
    const fechaEntrega = yaEntregado ? null : fechaDeDb(pedido.FechaEntregaEstimada);
    const fechaCambio = fechaEntrega
      ? huboCorrimientoAlFacturar(
          await db.pedidoB2BEvento.findMany({
            where: { TenantId: tenantId, PedidoId: pedidoId, Accion: { in: ["FACTURAR", "FECHA_ENTREGA"] } },
            select: { Id: true, Accion: true },
          }),
        )
      : false;

    let tiendaNotificada = false;
    if (pedido.TiendaTenantId !== null) {
      const cambios = textoCambiosFactura(
        juntarPorArticulo(
          pedido.Detalles.map((d) => ({
            articuloId: d.ArticuloId,
            descripcion: d.DescripcionSnapshot,
            pedida: Number(d.CantidadPedida),
            facturada: Number(d.CantidadFacturada),
            agregado: d.AgregadoAlFacturar,
          })),
        ),
      );
      await notificarAdministradores(pedido.TiendaTenantId, {
        tipo: "SUCCESS",
        titulo: `Pedido ${numeroTexto} facturado`,
        mensaje: armarMensaje({
          aviso: textoAvisoFactura({
            numeroTexto,
            formaEntrega: pedido.FormaEntrega,
            sucursalNombre: pedido.Deposito.Nombre,
            fechaEntrega,
            fechaCambio,
            yaEntregado,
          }),
          cambios,
          url: urlFactura(token, params.origen),
        }),
        accionUrl: `/compras/marketplace/pedidos/${pedido.Id}`,
        entidadTipo: "PEDIDO_B2B",
        entidadId: String(pedido.Id),
      });
      tiendaNotificada = true;
    }

    // SPEC-CALLE-002 D14: quien lo entregó le comparte la factura al cliente
    if (yaEntregado && pedido.EntregadoPorUsuarioId) {
      await notificarUsuarios(tenantId, [pedido.EntregadoPorUsuarioId], {
        tipo: "SUCCESS",
        titulo: `La factura del pedido ${numeroTexto} está lista`,
        mensaje: "Compartila con el cliente desde el pedido",
        accionUrl: `/calle/pedidos/${pedido.Id}`,
        entidadTipo: "PEDIDO_B2B",
        entidadId: String(pedido.Id),
      });
    }

    await registrarEventoPedido(db, {
      pedidoId,
      tenantId,
      accion: "AVISO_FACTURA",
      usuarioId: params.usuarioId ?? null,
      comprobanteId: pedido.ComprobanteVentaId,
      detalle: tiendaNotificada ? "Se avisó a la tienda que el pedido se facturó" : "Se creó el link de la factura",
    });
    return { avisado: true, token, tiendaNotificada };
  } catch (error) {
    console.error("[avisarFactura] No se pudo avisar la factura del pedido:", String(params.pedidoId), error);
    return { avisado: false, motivo: "ERROR" };
  }
}

/** "Aviso. Cambios: …. Factura: link", recortando los cambios para que el link entre siempre. */
function armarMensaje(partes: { aviso: string; cambios: string; url: string }): string {
  const fin = ` Factura: ${partes.url}`;
  const inicio = `${partes.aviso}.`;
  if (!partes.cambios) return `${inicio}${fin}`.slice(0, LARGO_MENSAJE);
  const prefijo = " Cambios: ";
  const lugar = LARGO_MENSAJE - inicio.length - fin.length - prefijo.length - 1;
  if (lugar < 10) return `${inicio}${fin}`.slice(0, LARGO_MENSAJE);
  const cambios = partes.cambios.length > lugar ? `${partes.cambios.slice(0, lugar - 1)}…` : partes.cambios;
  return `${inicio}${prefijo}${cambios}.${fin}`;
}

// ---------------------------------------------------------------------------
// Datos para el POS en modo pedido
// ---------------------------------------------------------------------------

export interface DatosParaVenta {
  pedido: {
    id: number;
    numero: number;
    /** `PED-000123`. */
    numeroTexto: string;
    estado: EstadoPedidoB2B;
    /** `true` si "Generar venta" corresponde (`PENDIENTE` o `EN_REVISION`). */
    facturable: boolean;
    condicionPago: CondicionPagoPedido;
    formaEntrega: FormaEntregaPedido;
    origen: OrigenPedidoB2B;
    total: number;
    /**
     * Ya entregado en el momento (SPEC-CALLE-002 D9): se factura lo entregado, sin cambiar nada.
     * Ausente si no.
     */
    entregado?: { fecha: Date | null; cobrado: number };
  };
  cliente: {
    id: number;
    nombre: string;
    /** Lista de precios del cliente, para los artículos que se agreguen. */
    listaPrecio: { id: number; nombre: string } | null;
    activarCtaCte: boolean;
    diasPlazoPago: number | null;
  };
  /** Sucursal desde la que se factura (D1). */
  deposito: { id: number; nombre: string };
  /** La tienda que hizo el pedido; `null` si el cliente no usa PuntoX. */
  tienda: { tenantId: number; nombre: string } | null;
  renglones: Array<{
    articuloId: number;
    codigo: number;
    descripcion: string;
    unidad: string;
    cantidadPedida: number;
    /** Solo en un pedido ya entregado: lo que se factura. */
    cantidadEntregada?: number;
    cantidadReservada: number;
    precioUnitario: number;
    subtotal: number;
    /** `false`: el artículo no baja stock (`STOCK-11`). */
    descuentaStock: boolean;
    /** SPEC-PROV-013: promoción que fijó el precio; ausente si no tuvo. */
    promocion?: { nombre: string };
    /** Su precio ya tiene el descuento por cantidad; ausente si no. */
    conDescuentoPorCantidad?: true;
  }>;
}

/**
 * Lo que el POS precarga en modo pedido (D1, PD4): pedido, cliente, depósito, tienda y
 * renglones con su precio. No lanza por el estado: devuelve `facturable` y deja que la
 * pantalla lo explique; la venta lo vuelve a controlar. 404 si el pedido no es del comercio.
 */
export async function datosParaVenta(
  db: Pick<Prisma.TransactionClient, "pedidoB2B" | "comprobante">,
  params: { tenantId: IdEntrada; pedidoId: IdEntrada },
): Promise<DatosParaVenta> {
  const pedido = await db.pedidoB2B.findFirst({
    where: { Id: BigInt(params.pedidoId), ProveedorTenantId: BigInt(params.tenantId) },
    select: {
      Id: true,
      NumeroPedido: true,
      Estado: true,
      CondicionPago: true,
      FormaEntrega: true,
      Origen: true,
      Total: true,
      EntregadoEnCalle: true,
      FechaEntregaCalle: true,
      PersonaClienteId: true,
      DepositoId: true,
      Deposito: { select: { Nombre: true } },
      Tienda: { select: { Id: true, Nombre: true } },
      PersonaCliente: {
        select: {
          ActivarCtaCte: true,
          DiasPlazoPago: true,
          ListaPrecio: { select: { Id: true, Nombre: true } },
          Persona: { select: { Nombre: true, Apellido: true } },
        },
      },
      Detalles: {
        orderBy: { Id: "asc" },
        select: {
          ArticuloId: true,
          CodigoSnapshot: true,
          DescripcionSnapshot: true,
          NombreUnidadVentaSnapshot: true,
          CantidadPedida: true,
          CantidadEntregada: true,
          CantidadReservada: true,
          PrecioUnitario: true,
          Subtotal: true,
          Promocion: { select: { Nombre: true } },
          PromocionCantidadId: true,
          Articulo: { select: { DescuentaStock: true } },
        },
      },
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  const entregado = pedido.EntregadoEnCalle === true;
  const loEntregado = (d: (typeof pedido.Detalles)[number]) => Number(d.CantidadEntregada ?? 0);
  const renglones = entregado ? pedido.Detalles.filter((d) => loEntregado(d) > 0) : pedido.Detalles;

  return {
    pedido: {
      id: Number(pedido.Id),
      numero: pedido.NumeroPedido,
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      estado: pedido.Estado,
      facturable: buscarTransicion(pedido.Estado, "FACTURAR") !== undefined,
      condicionPago: pedido.CondicionPago,
      formaEntrega: pedido.FormaEntrega,
      origen: pedido.Origen,
      total: Number(pedido.Total),
      ...(entregado && {
        entregado: {
          fecha: pedido.FechaEntregaCalle,
          cobrado: await cobradoDelPedido(db, {
            tenantId: BigInt(params.tenantId),
            pedidoId: pedido.Id,
          }),
        },
      }),
    },
    cliente: {
      id: Number(pedido.PersonaClienteId),
      nombre: nombreCliente(pedido.PersonaCliente.Persona),
      listaPrecio: pedido.PersonaCliente.ListaPrecio
        ? { id: Number(pedido.PersonaCliente.ListaPrecio.Id), nombre: pedido.PersonaCliente.ListaPrecio.Nombre }
        : null,
      activarCtaCte: pedido.PersonaCliente.ActivarCtaCte,
      diasPlazoPago: pedido.PersonaCliente.DiasPlazoPago,
    },
    deposito: { id: Number(pedido.DepositoId), nombre: pedido.Deposito.Nombre },
    tienda: pedido.Tienda ? { tenantId: Number(pedido.Tienda.Id), nombre: pedido.Tienda.Nombre } : null,
    renglones: renglones.map((d) => ({
      articuloId: Number(d.ArticuloId),
      codigo: d.CodigoSnapshot,
      descripcion: d.DescripcionSnapshot,
      unidad: d.NombreUnidadVentaSnapshot,
      cantidadPedida: Number(d.CantidadPedida),
      ...(entregado && { cantidadEntregada: loEntregado(d) }),
      cantidadReservada: Number(d.CantidadReservada),
      precioUnitario: Number(d.PrecioUnitario),
      subtotal: entregado
        ? redondear2(loEntregado(d) * Number(d.PrecioUnitario))
        : Number(d.Subtotal),
      descuentaStock: d.Articulo.DescuentaStock,
      ...(d.Promocion && { promocion: { nombre: d.Promocion.Nombre } }),
      ...(d.PromocionCantidadId && { conDescuentoPorCantidad: true as const }),
    })),
  };
}
