/**
 * Piezas comunes de la pantalla, el conteo y la confirmación de la recepción en la tienda
 * (SPEC-PROV-009, PD4 a PD6): armado y validación de los renglones, artículos de la tienda (R5),
 * asociaciones (D3, D4), observación de la compra (D19), bloqueo del pedido y evento propio de la
 * tienda (R4).
 *
 * Todo corre con el cliente o la transacción que le pasa quien llama. Los datos del proveedor se
 * leen solo por `lectura.ts` (`TIENDA-1`).
 */
import type { AccionPedidoB2B, Prisma } from "../../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { ACCIONES_HECHO, esVisibleParaTienda } from "@/lib/pedidos/estado";
import { redondear2 } from "../importes";
import { milesimas, redondearCantidad } from "@/lib/stock/cantidad";
import {
  cantidadDiferencia,
  costoPorUnidad,
  cubiertoPorRenglon,
  ESTADOS_RECIBIBLES,
  facturadoPorArticulo,
  repartirFacturado,
  validarRecibido,
  type FacturadoDelArticulo,
  type MotivoRecepcion,
  type ParteFacturada,
  type TipoRecibido,
} from "./calculos";
import type { FacturaLeida, LecturaFactura, RenglonPedidoLeido } from "./lectura";

type Db = Prisma.TransactionClient;

/** Largo máximo del comentario de un renglón (`DetallePedidoB2B.ComentarioRecepcion`). */
const LARGO_COMENTARIO = 300;
/** Largo máximo del detalle de un evento (`PedidoB2BEvento.Detalle`). */
const LARGO_DETALLE_EVENTO = 300;

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

/** Un renglón tal como lo manda la pantalla (ya validado con Zod por la ruta). */
export interface RenglonEntrada {
  /** Renglón del pedido (`DetallePedidoB2B.Id`). */
  detalleId: number;
  /** Artículo de la tienda. Al contar puede faltar (renglón todavía sin asociar). */
  articuloId?: number | null;
  /** Unidades de la tienda por cada unidad del proveedor (D4). */
  factor?: number | null;
  /** Lo recibido, en unidades del proveedor (R8, D22). */
  cantidadRecibida: number;
  motivo?: MotivoRecepcion | null;
  comentario?: string | null;
  /** Porcentaje de ganancia a aplicar por lista (D6). Si no viene, el que ya tiene cada lista. */
  preciosLista?: { listaPrecioId: number; porcentajeGanancia: number }[];
}

// ---------------------------------------------------------------------------
// Armado de los renglones
// ---------------------------------------------------------------------------

/** Un renglón de la factura ya validado, listo para guardar o para armar la compra. */
export interface ItemRecepcion {
  detalle: RenglonPedidoLeido;
  /** Lo facturado de este artículo según la factura del proveedor (D5). */
  facturado: FacturadoDelArticulo;
  /** La parte de `facturado` de este renglón: lo que va a la compra (un artículo puede tener dos). */
  parte: ParteFacturada;
  /** Artículo de la tienda; `null` solo al contar. */
  articuloId: number | null;
  factor: number | null;
  /** Lo recibido, redondeado a 2 decimales. */
  recibido: number;
  /** `null` si llegó todo lo que tenía que llegar (el motivo no se guarda). */
  motivo: MotivoRecepcion | null;
  comentario: string | null;
  tipo: TipoRecibido;
  /** Cantidad a informar como diferencia (D10): lo que no cubre una NC y no llegó. */
  diferencia: number;
  preciosLista: { listaPrecioId: number; porcentajeGanancia: number }[] | null;
}

/** El pedido con sus renglones validados. */
export interface PreparacionRecepcion {
  lectura: LecturaFactura;
  factura: FacturaLeida;
  items: ItemRecepcion[];
}

/** 409 si el pedido no está en un estado en el que se puede recibir (D1). */
export function exigirEstadoRecibible(lectura: LecturaFactura): void {
  if (!(ESTADOS_RECIBIBLES as readonly string[]).includes(lectura.pedido.estado)) {
    throw createError.conflict("Este pedido todavía no se puede recibir", {
      estado: lectura.pedido.estado,
    });
  }
}

/** 409 si la recepción ya se confirmó (R3). */
export function exigirSinConfirmar(lectura: LecturaFactura): void {
  if (lectura.pedido.recepcionConfirmada) throw createError.conflict("Este pedido ya se recibió");
}

/** D4: número mayor que 0, con hasta 3 decimales (SPEC-STOCK-002, D9). */
export function validarFactor(factor: unknown, descripcion: string): number {
  const n = Number(factor);
  if (!Number.isFinite(n) || n <= 0) {
    throw createError.validation(`${descripcion}: el factor tiene que ser mayor que 0`);
  }
  if (Math.abs(n * 1000 - milesimas(n)) > 1e-6) {
    throw createError.validation(`${descripcion}: el factor puede tener hasta 3 decimales`);
  }
  return redondearCantidad(n);
}

/** Artículo, factor y porcentajes de un renglón, para comparar (las listas, en cualquier orden). */
function claveAsociacion(e: RenglonEntrada): string {
  const precios = (e.preciosLista ?? [])
    .map((p) => [p.listaPrecioId, p.porcentajeGanancia])
    .sort((a, b) => a[0] - b[0]);
  return JSON.stringify([e.articuloId ?? null, e.factor ?? null, precios]);
}

/**
 * Un artículo del proveedor tiene una sola asociación por tienda: si está en dos renglones, los dos
 * traen el mismo artículo, factor y porcentajes (SPEC-PROV-013). Si no, 400.
 */
function exigirMismaAsociacion(
  renglones: readonly RenglonPedidoLeido[],
  porDetalle: ReadonlyMap<number, RenglonEntrada>,
): void {
  const vistas = new Map<number, string>();
  for (const r of renglones) {
    const entrada = porDetalle.get(r.detalleId);
    if (!entrada) continue;
    const clave = claveAsociacion(entrada);
    if ((vistas.get(r.articuloId) ?? clave) !== clave) {
      throw createError.validation(
        `"${r.descripcion}" está en dos renglones: tienen que llevar el mismo artículo tuyo, factor y porcentajes de ganancia`,
      );
    }
    vistas.set(r.articuloId, clave);
  }
}

/**
 * Valida lo que contó la tienda contra el pedido y arma un `ItemRecepcion` por cada renglón
 * facturado. Hace falta un renglón de entrada por cada uno (contar es contar todo); un renglón
 * ajeno al pedido o repetido es 400. Con `exigirAsociacion`, todos tienen artículo y factor (D3).
 */
export function prepararRenglones(
  lectura: LecturaFactura,
  factura: FacturaLeida,
  entradas: readonly RenglonEntrada[],
  opciones: { exigirAsociacion: boolean },
): ItemRecepcion[] {
  const recibibles = lectura.pedido.renglones.filter((r) => r.cantidadFacturada > 0);
  const porDetalle = new Map<number, RenglonEntrada>();
  for (const e of entradas) {
    if (porDetalle.has(e.detalleId)) {
      throw createError.validation("Hay un renglón repetido en lo que contaste");
    }
    if (!recibibles.some((r) => r.detalleId === e.detalleId)) {
      throw createError.validation("Hay un renglón que no es de este pedido");
    }
    porDetalle.set(e.detalleId, e);
  }

  exigirMismaAsociacion(recibibles, porDetalle);

  const facturado = facturadoPorArticulo(factura.renglones);
  const partes = repartirFacturado(recibibles, facturado);
  const cubierto = cubiertoPorRenglon({
    renglones: recibibles.map((r) => ({
      ...r,
      cantidadRecibida: porDetalle.get(r.detalleId)?.cantidadRecibida ?? null,
    })),
    notasCredito: lectura.notasCredito,
    porEmitir: lectura.ncPorEmitir,
  });

  return recibibles.map((detalle) => {
    const entrada = porDetalle.get(detalle.detalleId);
    if (!entrada) throw createError.validation(`Falta contar "${detalle.descripcion}"`);

    const articuloId = entrada.articuloId ?? null;
    const sinAsociar = articuloId === null || entrada.factor == null;
    if (opciones.exigirAsociacion && sinAsociar) {
      throw createError.validation(
        `Asociá "${detalle.descripcion}" a un artículo tuyo antes de confirmar`,
      );
    }
    // Si hay artículo, tiene que haber factor válido; si hay factor sin artículo, no se guarda
    const factor = articuloId !== null ? validarFactor(entrada.factor, detalle.descripcion) : null;

    const resultado = validarRecibido({
      recibido: entrada.cantidadRecibida,
      estadoPedido: lectura.pedido.estado,
      cantidadFacturada: detalle.cantidadFacturada,
      cantidadEntregada: detalle.cantidadEntregada,
      motivo: entrada.motivo,
    });
    if (!resultado.ok) {
      throw createError.validation(`${detalle.descripcion}: ${resultado.error}`, {
        codigo: resultado.codigo,
        detalleId: detalle.detalleId,
      });
    }

    const comentario = entrada.comentario?.trim() || null;
    if (comentario && comentario.length > LARGO_COMENTARIO) {
      throw createError.validation(
        `${detalle.descripcion}: el comentario puede tener hasta ${LARGO_COMENTARIO} caracteres`,
      );
    }

    const recibido = redondearCantidad(Number(entrada.cantidadRecibida));
    const entregadoOFacturado = facturado.get(detalle.articuloId);
    const enFactura: FacturadoDelArticulo = entregadoOFacturado ?? {
      cantidad: detalle.cantidadFacturada,
      subtotal: redondear2(detalle.precioUnitario * detalle.cantidadFacturada),
      subtotalConDescuento: redondear2(detalle.precioUnitario * detalle.cantidadFacturada),
      precioUnitario: detalle.precioUnitario,
    };

    return {
      detalle,
      facturado: enFactura,
      parte: partes.get(detalle.detalleId) ?? enFactura,
      articuloId,
      factor,
      recibido,
      motivo: resultado.tipo === "COMPLETO" ? null : (entrada.motivo as MotivoRecepcion),
      comentario,
      tipo: resultado.tipo,
      diferencia: cantidadDiferencia({
        estadoPedido: lectura.pedido.estado,
        cantidadFacturada: detalle.cantidadFacturada,
        cubiertoPorNc: cubierto.get(detalle.detalleId) ?? 0,
        cantidadRecibida: recibido,
      }),
      preciosLista: entrada.preciosLista ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Artículos de la tienda (R5) y asociaciones (D3, D4)
// ---------------------------------------------------------------------------

/** Lo que se necesita del artículo de la tienda para asociarlo y para armar la compra. */
export interface ArticuloTiendaValidado {
  id: number;
  codigo: number;
  descripcion: string;
  /** Porcentaje de ganancia que tiene hoy en cada lista de precios. */
  precios: { listaPrecioId: number; porcentajeGanancia: number }[];
}

/**
 * R5: el artículo es de la tienda, está activo y no es un combo. Un id ajeno a la tienda,
 * inactivo o combo es 400. Devuelve los artículos por id.
 */
export async function validarArticulosTienda(
  db: Pick<Db, "articulo">,
  tiendaTenantId: bigint | number,
  articuloIds: readonly number[],
): Promise<Map<number, ArticuloTiendaValidado>> {
  const unicos = [...new Set(articuloIds)];
  const resultado = new Map<number, ArticuloTiendaValidado>();
  if (unicos.length === 0) return resultado;

  const articulos = await db.articulo.findMany({
    where: { Id: { in: unicos.map((id) => BigInt(id)) }, TenantId: BigInt(tiendaTenantId) },
    select: {
      Id: true,
      Codigo: true,
      Descripcion: true,
      EsCombo: true,
      EstaEliminado: true,
      Precios: { select: { ListaPrecioId: true, PorcentajeGanancia: true } },
    },
  });
  for (const id of unicos) {
    const a = articulos.find((x) => Number(x.Id) === id);
    if (!a) throw createError.validation("El artículo elegido no existe en tu comercio");
    if (a.EstaEliminado) {
      throw createError.validation(`"${a.Descripcion}" está dado de baja: elegí otro artículo`);
    }
    if (a.EsCombo) {
      throw createError.validation(`"${a.Descripcion}" es un combo: elegí un artículo simple`);
    }
    resultado.set(id, {
      id,
      codigo: a.Codigo,
      descripcion: a.Descripcion,
      precios: a.Precios.map((p) => ({
        listaPrecioId: Number(p.ListaPrecioId),
        porcentajeGanancia: Number(p.PorcentajeGanancia),
      })),
    });
  }
  return resultado;
}

/** Guarda las asociaciones nuevas o corregidas de la tienda (D3, D4): una por artículo del proveedor. */
export async function guardarAsociaciones(
  db: Pick<Db, "asociacionArticuloProveedor">,
  params: { tiendaTenantId: bigint | number; proveedorTenantId: bigint | number; items: readonly ItemRecepcion[] },
): Promise<number> {
  let guardadas = 0;
  for (const item of params.items) {
    if (item.articuloId === null || item.factor === null) continue;
    await db.asociacionArticuloProveedor.upsert({
      where: {
        TenantId_ProveedorTenantId_ArticuloProveedorId: {
          TenantId: BigInt(params.tiendaTenantId),
          ProveedorTenantId: BigInt(params.proveedorTenantId),
          ArticuloProveedorId: BigInt(item.detalle.articuloId),
        },
      },
      create: {
        TenantId: BigInt(params.tiendaTenantId),
        ProveedorTenantId: BigInt(params.proveedorTenantId),
        ArticuloProveedorId: BigInt(item.detalle.articuloId),
        ArticuloId: BigInt(item.articuloId),
        Factor: item.factor,
      },
      update: { ArticuloId: BigInt(item.articuloId), Factor: item.factor },
    });
    guardadas++;
  }
  return guardadas;
}

/** Guarda lo contado en cada renglón del pedido (`DetallePedidoB2B`): cantidad, motivo y comentario. */
export async function guardarRenglonesContados(
  db: Pick<Db, "detallePedidoB2B">,
  pedidoId: bigint | number,
  items: readonly ItemRecepcion[],
): Promise<void> {
  for (const item of items) {
    await db.detallePedidoB2B.updateMany({
      where: { Id: BigInt(item.detalle.detalleId), PedidoId: BigInt(pedidoId) },
      data: {
        CantidadRecibida: item.recibido,
        MotivoDiferenciaRecepcion: item.motivo,
        ComentarioRecepcion: item.comentario,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Costos y compra
// ---------------------------------------------------------------------------

/** Costo por unidad de la tienda de un renglón (D5), con el descuento prorrateado y sin percepciones. */
export function costoDelItem(item: Pick<ItemRecepcion, "facturado" | "factor">): number {
  return costoPorUnidad({
    subtotalFacturado: item.facturado.subtotalConDescuento,
    cantidadFacturada: item.facturado.cantidad,
    factor: item.factor ?? 0,
  });
}

/** Precio final de una lista con un costo y un porcentaje de ganancia (igual que `crearCompra`). */
export function precioDeLista(costo: number, porcentajeGanancia: number): number {
  return Math.round(costo * (1 + porcentajeGanancia / 100) * 100) / 100;
}

export interface PrecioNuevoDeLista {
  listaPrecioId: number;
  porcentajeGanancia: number;
  precioFinal: number;
}

/**
 * D6: el precio nuevo de cada lista del artículo con el costo nuevo. Usa el porcentaje que eligió
 * la tienda para esa lista (si lo mandó) y, si no, el que la lista ya tiene (igual que `crearCompra`).
 * Una lista que no es del artículo o un porcentaje negativo es 400.
 */
export function preciosNuevosDeLista(params: {
  costo: number;
  precios: readonly { listaPrecioId: number; porcentajeGanancia: number }[];
  elegidos?: readonly { listaPrecioId: number; porcentajeGanancia: number }[] | null;
}): PrecioNuevoDeLista[] {
  for (const e of params.elegidos ?? []) {
    if (!params.precios.some((p) => p.listaPrecioId === e.listaPrecioId)) {
      throw createError.validation("Elegiste una lista de precios que el artículo no tiene");
    }
    if (!Number.isFinite(e.porcentajeGanancia) || e.porcentajeGanancia < 0) {
      throw createError.validation("El porcentaje de ganancia no puede ser negativo");
    }
  }
  return params.precios.map((p) => {
    const elegido = params.elegidos?.find((e) => e.listaPrecioId === p.listaPrecioId);
    const porcentajeGanancia = elegido ? elegido.porcentajeGanancia : p.porcentajeGanancia;
    return {
      listaPrecioId: p.listaPrecioId,
      porcentajeGanancia,
      precioFinal: precioDeLista(params.costo, porcentajeGanancia),
    };
  });
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

/**
 * D19, `TIENDA-7`: lo que dice la compra de dónde sale. "Factura A 0003-00004567 de Distribuidora
 * Norte" con factura fiscal; "Presupuesto N.º 120 de …" o "Remito N.º 120 de …" sin ella.
 */
export function observacionDeLaCompra(factura: FacturaLeida, proveedor: string): string {
  const quien = proveedor.trim().slice(0, 150);
  if (factura.esFiscal) return `${factura.tipoTexto} ${factura.numeroTexto} de ${quien}`;
  return `${factura.tipoTexto} N.º ${Number(factura.numero)} de ${quien}`;
}

/** "05/12" (día y mes, en hora de Argentina). */
export function diaYMes(fecha: Date): string {
  const [, mes, dia] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(fecha)
    .split("-");
  return `${dia}/${mes}`;
}

// ---------------------------------------------------------------------------
// El pedido: bloqueo y evento (R3, R4)
// ---------------------------------------------------------------------------

/**
 * Bloquea la fila del pedido de la tienda (`SELECT … FOR UPDATE`, filtrando `TiendaTenantId`): dos
 * confirmaciones, o un conteo y una confirmación, no se pisan (R3). 404 si no es de la tienda.
 */
export async function bloquearPedidoDeLaTienda(
  tx: Pick<Db, "$queryRaw">,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number },
): Promise<void> {
  const filas = await tx.$queryRaw<{ Id: bigint }[]>`
    SELECT "Id" FROM "PedidoB2B"
    WHERE "Id" = ${BigInt(params.pedidoId)} AND "TiendaTenantId" = ${BigInt(params.tiendaTenantId)}
    FOR UPDATE`;
  if (filas.length === 0) throw createError.notFound("Pedido no encontrado");
}

/**
 * Registra un hecho del pedido que escribe la TIENDA (`RECEPCION_CONFIRMADA`,
 * `DIFERENCIA_INFORMADA`). Los helpers de `pedidos/estado.ts` filtran por el proveedor: este valida
 * el lado tienda (`TiendaTenantId` de la sesión) y escribe el evento con el `TenantId` del
 * proveedor, como exige `PedidoB2BEvento` (R4 del plan). No cambia el estado del pedido.
 */
export async function registrarEventoDeLaTienda(
  tx: Pick<Db, "pedidoB2B" | "pedidoB2BEvento">,
  params: {
    tiendaTenantId: bigint | number;
    pedidoId: bigint | number;
    accion: AccionPedidoB2B;
    usuarioId: bigint | number;
    detalle?: string | null;
  },
): Promise<void> {
  if (!ACCIONES_HECHO.includes(params.accion)) {
    throw createError.internal(`${params.accion} cambia el estado: no la registra la tienda`);
  }
  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: BigInt(params.pedidoId), TiendaTenantId: BigInt(params.tiendaTenantId) },
    select: { ProveedorTenantId: true },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  await tx.pedidoB2BEvento.create({
    data: {
      TenantId: pedido.ProveedorTenantId,
      PedidoId: BigInt(params.pedidoId),
      Accion: params.accion,
      EstadoAnterior: null,
      EstadoNuevo: null,
      UsuarioId: BigInt(params.usuarioId),
      ComprobanteId: null,
      RepartoId: null,
      Detalle: params.detalle ? params.detalle.slice(0, LARGO_DETALLE_EVENTO) : null,
      VisibleTienda: esVisibleParaTienda(params.accion),
    },
  });
}
