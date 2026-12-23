/**
 * Avisos de la recepción en la tienda (SPEC-PROV-009, D12, D14, D16, D23, PD12, PQ6, R9, R11).
 *
 * Cada aviso es una notificación en la campanita (`Notificacion`) y sale UNA sola vez: se identifica
 * con `EntidadTipo` / `EntidadId` y, antes de crear uno, se busca si ya existe. Los avisos se mandan
 * DESPUÉS de la transacción que los origina y ninguna función de este archivo lanza: un aviso que
 * falla se loguea y la operación (confirmar, aceptar, marcar la parada) sigue siendo un éxito.
 *
 * - Al proveedor: la tienda informó una diferencia (`avisarRecepcionConfirmada`,
 *   `avisarDiferenciaInformadaEnParada`).
 * - A la tienda: el proveedor aceptó o rechazó la diferencia (`avisarDiferenciaResuelta`), el
 *   recordatorio de las 48 h (`recordarRecepcionesSinConfirmar`) y los pagos y NC por registrar
 *   (`avisarPendientesDeRegistro`). Las dos últimas las corre la tarea diaria.
 *
 * Solo lee `PedidoB2B` y `Notificacion`: los pagos y NC del proveedor se calculan por `pendientes.ts`.
 */
import prisma from "@/DB/prisma";
import { notificarAdministradores, type DatosNotificacion } from "@/lib/notificaciones/notificar";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import type { ResultadoConfirmacion } from "./confirmar";
import { calcularPendientes } from "./pendientes";
import { ESTADOS_ENTREGADOS } from "./sinConfirmar";

/** Tipos de la notificación (con el `EntidadId` se evita repetir cada aviso). */
export const ENTIDAD_AVISO = {
  DIFERENCIA_INFORMADA: "RECEPCION_DIFERENCIA_INFORMADA",
  DIFERENCIA_ACEPTADA: "RECEPCION_DIFERENCIA_ACEPTADA",
  DIFERENCIA_RECHAZADA: "RECEPCION_DIFERENCIA_RECHAZADA",
  RECORDATORIO: "RECEPCION_SIN_CONFIRMAR",
  PAGO_POR_REGISTRAR: "RECEPCION_PAGO_POR_REGISTRAR",
  NC_POR_REGISTRAR: "RECEPCION_NC_POR_REGISTRAR",
} as const;

/** Horas desde la entrega para recordar la recepción (D12). */
export const HORAS_RECORDATORIO = 48;
/** Hasta cuándo, desde que se confirmó la recepción, se avisan los pagos y NC por registrar. */
export const DIAS_PENDIENTES = 90;
/** Pedidos por corrida del recordatorio (el resto sigue al día siguiente). */
const MAX_PEDIDOS_RECORDATORIO = 2000;
/** Pedidos por lote al revisar los pagos y NC por registrar. */
const LOTE_PENDIENTES = 100;
/** Máximo de lotes por corrida de pagos y NC por registrar. */
const MAX_LOTES_PENDIENTES = 50;

/** Lo que usa el aviso de la confirmación: es un recorte de `ResultadoConfirmacion`. */
export type ResultadoConfirmar = Pick<
  ResultadoConfirmacion,
  "pedidoId" | "proveedorTenantId" | "diferenciaInformada"
>;

type IdNumerico = number | bigint;

/** `true` si ese tenant ya tiene un aviso con esa marca (para no repetirlo). */
async function yaAvisado(tenantId: bigint, entidadTipo: string, entidadId: string): Promise<boolean> {
  const existente = await prisma.notificacion.findFirst({
    where: { TenantId: tenantId, EntidadTipo: entidadTipo, EntidadId: entidadId },
    select: { Id: true },
  });
  return existente !== null;
}

/**
 * Avisa a los administradores del comercio, una sola vez por `entidadTipo` + `entidadId`.
 * Devuelve `true` si lo mandó y `false` si ya estaba avisado.
 */
async function avisarUnaVez(
  tenantId: bigint,
  datos: DatosNotificacion & { entidadTipo: string; entidadId: string },
): Promise<boolean> {
  if (await yaAvisado(tenantId, datos.entidadTipo, datos.entidadId)) return false;
  await notificarAdministradores(tenantId, datos);
  return true;
}

/** Nombre con el que el proveedor conoce a la tienda (el cliente del pedido). */
function nombreTienda(persona: { Nombre: string; Apellido: string } | null | undefined): string {
  return persona ? nombreCliente(persona) || "Una tienda" : "Una tienda";
}

/** Avisa al proveedor que la tienda informó una diferencia en el pedido (una vez por pedido). */
async function avisarDiferenciaAlProveedor(pedidoId: bigint, proveedorTenantId?: bigint): Promise<void> {
  const pedido = await prisma.pedidoB2B.findFirst({
    where: { Id: pedidoId, ...(proveedorTenantId !== undefined ? { ProveedorTenantId: proveedorTenantId } : {}) },
    select: {
      Id: true,
      NumeroPedido: true,
      ProveedorTenantId: true,
      PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
    },
  });
  if (!pedido) return;

  const numeroTexto = formatearNumeroPedido(pedido.NumeroPedido);
  await avisarUnaVez(pedido.ProveedorTenantId, {
    tipo: "WARNING",
    titulo: `Diferencia en el pedido ${numeroTexto}`,
    mensaje: `${nombreTienda(pedido.PersonaCliente?.Persona)} informó una diferencia en el pedido ${numeroTexto}`,
    accionUrl: `/portal-proveedor/pedidos/${pedido.Id}`,
    entidadTipo: ENTIDAD_AVISO.DIFERENCIA_INFORMADA,
    entidadId: String(pedido.Id),
  });
}

/**
 * D14, D23: la tienda confirmó la recepción. Si informó una diferencia, avisa al proveedor
 * ("Kiosco Central informó una diferencia en el pedido PED-000123"). Sin diferencia no avisa.
 * Nunca lanza.
 */
export async function avisarRecepcionConfirmada(resultado: ResultadoConfirmar): Promise<void> {
  try {
    if (!resultado.diferenciaInformada) return;
    await avisarDiferenciaAlProveedor(BigInt(resultado.pedidoId), BigInt(resultado.proveedorTenantId));
  } catch (error) {
    console.error("[avisos recepción] No se pudo avisar la diferencia informada:", error);
  }
}

/**
 * D22, D23: el proveedor marcó la entrega de un pedido que la tienda ya había confirmado y la
 * parada dejó la diferencia informada. Avisa al proveedor. Nunca lanza.
 */
export async function avisarDiferenciaInformadaEnParada(params: { pedidoId: IdNumerico }): Promise<void> {
  try {
    await avisarDiferenciaAlProveedor(BigInt(params.pedidoId));
  } catch (error) {
    console.error("[avisos recepción] No se pudo avisar la diferencia de la parada:", error);
  }
}

/**
 * D11, D23: el proveedor resolvió la diferencia. Avisa a la tienda ("Distribuidora Norte aceptó la
 * diferencia del pedido PED-000123 con una nota de crédito" o "… rechazó la diferencia …"). Un
 * pedido sin tienda en PuntoX no avisa. Nunca lanza.
 */
export async function avisarDiferenciaResuelta(params: {
  pedidoId: IdNumerico;
  aceptada: boolean;
}): Promise<void> {
  try {
    const pedido = await prisma.pedidoB2B.findFirst({
      where: { Id: BigInt(params.pedidoId) },
      select: { Id: true, NumeroPedido: true, ProveedorTenantId: true, TiendaTenantId: true },
    });
    if (!pedido || pedido.TiendaTenantId === null) return;

    const numeroTexto = formatearNumeroPedido(pedido.NumeroPedido);
    const proveedor = await nombreDelProveedor(prisma, pedido.ProveedorTenantId);
    await avisarUnaVez(pedido.TiendaTenantId, {
      tipo: params.aceptada ? "SUCCESS" : "WARNING",
      titulo: params.aceptada
        ? `Diferencia aceptada: ${numeroTexto}`
        : `Diferencia rechazada: ${numeroTexto}`,
      mensaje: params.aceptada
        ? `${proveedor} aceptó la diferencia del pedido ${numeroTexto} con una nota de crédito`
        : `${proveedor} rechazó la diferencia del pedido ${numeroTexto}`,
      accionUrl: `/compras/marketplace/pedidos/${pedido.Id}`,
      entidadTipo: params.aceptada ? ENTIDAD_AVISO.DIFERENCIA_ACEPTADA : ENTIDAD_AVISO.DIFERENCIA_RECHAZADA,
      entidadId: String(pedido.Id),
    });
  } catch (error) {
    console.error("[avisos recepción] No se pudo avisar la resolución de la diferencia:", error);
  }
}

// ---------------------------------------------------------------------------
// Tarea diaria
// ---------------------------------------------------------------------------

export interface ResultadoRecordatorios {
  /** Pedidos marcados con `RecordatorioEnviado`. */
  pedidos: number;
  /** Avisos mandados (uno por tienda y proveedor). */
  avisos: number;
  errores: number;
}

/**
 * D12, R9: a los pedidos entregados hace 48 h o más y sin confirmar, un aviso a la tienda por cada
 * proveedor ("Tenés 2 pedidos de Distribuidora Norte sin confirmar"), una sola vez por pedido.
 *
 * `RecordatorioEnviado` se marca con una actualización condicional (`RecepcionConfirmada = false` y
 * `RecordatorioEnviado = false`) ANTES de avisar: si dos corridas se pisan, solo una se queda con
 * cada pedido y no se duplica. Un grupo que falla se loguea y no corta a los demás.
 */
export async function recordarRecepcionesSinConfirmar(ahora: Date = new Date()): Promise<ResultadoRecordatorios> {
  const resultado: ResultadoRecordatorios = { pedidos: 0, avisos: 0, errores: 0 };
  const limite = new Date(ahora.getTime() - HORAS_RECORDATORIO * 60 * 60 * 1000);

  let candidatos;
  try {
    candidatos = await prisma.pedidoB2B.findMany({
      where: {
        TiendaTenantId: { not: null },
        Estado: { in: ESTADOS_ENTREGADOS },
        RecepcionConfirmada: false,
        RecordatorioEnviado: false,
        FechaEntrega: { lte: limite },
      },
      select: { Id: true, TiendaTenantId: true, ProveedorTenantId: true },
      orderBy: { Id: "asc" },
      take: MAX_PEDIDOS_RECORDATORIO,
    });
  } catch (error) {
    resultado.errores++;
    console.error("[cron recepciones-pendientes] No se pudieron buscar los pedidos sin confirmar:", error);
    return resultado;
  }

  // Un aviso por tienda y proveedor
  const grupos = new Map<string, { tiendaTenantId: bigint; proveedorTenantId: bigint; ids: bigint[] }>();
  for (const p of candidatos) {
    if (p.TiendaTenantId === null) continue;
    const clave = `${p.TiendaTenantId}:${p.ProveedorTenantId}`;
    const grupo = grupos.get(clave) ?? {
      tiendaTenantId: p.TiendaTenantId,
      proveedorTenantId: p.ProveedorTenantId,
      ids: [],
    };
    grupo.ids.push(p.Id);
    grupos.set(clave, grupo);
  }

  for (const grupo of grupos.values()) {
    try {
      // Se queda con los pedidos quien los marca primero (R9)
      const { count } = await prisma.pedidoB2B.updateMany({
        where: {
          Id: { in: grupo.ids },
          TiendaTenantId: grupo.tiendaTenantId,
          RecepcionConfirmada: false,
          RecordatorioEnviado: false,
        },
        data: { RecordatorioEnviado: true },
      });
      if (count === 0) continue;
      resultado.pedidos += count;

      const proveedor = await nombreDelProveedor(prisma, grupo.proveedorTenantId);
      await notificarAdministradores(grupo.tiendaTenantId, {
        tipo: "WARNING",
        titulo: "Pedidos sin confirmar",
        mensaje:
          count === 1
            ? `Tenés 1 pedido de ${proveedor} sin confirmar`
            : `Tenés ${count} pedidos de ${proveedor} sin confirmar`,
        accionUrl:
          grupo.ids.length === 1 && count === 1
            ? `/compras/marketplace/pedidos/${grupo.ids[0]}`
            : "/compras/marketplace/pedidos",
        entidadTipo: ENTIDAD_AVISO.RECORDATORIO,
        entidadId: `${grupo.proveedorTenantId}:${fechaDeAviso(ahora)}`,
      });
      resultado.avisos++;
    } catch (error) {
      resultado.errores++;
      console.error(
        `[cron recepciones-pendientes] No se pudo recordar a la tienda ${grupo.tiendaTenantId} (proveedor ${grupo.proveedorTenantId}):`,
        error,
      );
    }
  }
  return resultado;
}

/** `AAAA-MM-DD` (UTC) para identificar el aviso del día. */
function fechaDeAviso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export interface ResultadoPendientes {
  /** Pedidos revisados. */
  pedidos: number;
  /** Avisos de pago por registrar mandados. */
  pagos: number;
  /** Avisos de nota de crédito por registrar mandados. */
  notasCredito: number;
  errores: number;
}

/**
 * D16, D23, R11: para los pedidos con la recepción confirmada en los últimos 90 días, calcula lo que
 * el proveedor registró y la tienda todavía no (`calcularPendientes`) y avisa a la tienda un aviso
 * por movimiento: "Tenés 1 pago de Distribuidora Norte por registrar" y "Tenés 1 nota de crédito de
 * Distribuidora Norte por registrar". Una sola vez por cobro o NC (`EntidadId`).
 *
 * Se revisa por lotes (cursor por `Id`) y un pedido que falla se loguea y no corta a los demás.
 */
export async function avisarPendientesDeRegistro(ahora: Date = new Date()): Promise<ResultadoPendientes> {
  const resultado: ResultadoPendientes = { pedidos: 0, pagos: 0, notasCredito: 0, errores: 0 };
  const desde = new Date(ahora.getTime() - DIAS_PENDIENTES * 24 * 60 * 60 * 1000);

  let cursor: bigint | null = null;
  for (let lote = 0; lote < MAX_LOTES_PENDIENTES; lote++) {
    let pedidos;
    try {
      pedidos = await prisma.pedidoB2B.findMany({
        where: {
          TiendaTenantId: { not: null },
          RecepcionConfirmada: true,
          ComprobanteCompraId: { not: null },
          FechaRecepcion: { gte: desde },
          ...(cursor !== null ? { Id: { gt: cursor } } : {}),
        },
        select: { Id: true, NumeroPedido: true, TiendaTenantId: true, ProveedorTenantId: true },
        orderBy: { Id: "asc" },
        take: LOTE_PENDIENTES,
      });
    } catch (error) {
      resultado.errores++;
      console.error("[cron recepciones-pendientes] No se pudieron buscar los pedidos confirmados:", error);
      return resultado;
    }
    if (pedidos.length === 0) break;

    for (const pedido of pedidos) {
      cursor = pedido.Id;
      if (pedido.TiendaTenantId === null) continue;
      resultado.pedidos++;
      try {
        const tiendaTenantId = pedido.TiendaTenantId;
        const pendientes = await calcularPendientes(prisma, { tiendaTenantId, pedidoId: pedido.Id });
        if (!pendientes.pago && pendientes.notasCredito.length === 0) continue;

        const proveedor =
          pendientes.proveedor ?? (await nombreDelProveedor(prisma, pedido.ProveedorTenantId));
        const numeroTexto = formatearNumeroPedido(pedido.NumeroPedido);
        const accionUrl = `/compras/marketplace/pedidos/${pedido.Id}`;

        if (pendientes.pago) {
          const { pago } = pendientes;
          const avisado = await avisarUnaVez(tiendaTenantId, {
            tipo: "INFO",
            titulo: `Pago por registrar: ${numeroTexto}`,
            mensaje: `Tenés 1 pago de ${proveedor} por registrar: ${formatearPesos(pago.monto)} del pedido ${numeroTexto}`,
            accionUrl,
            entidadTipo: ENTIDAD_AVISO.PAGO_POR_REGISTRAR,
            // Un recibo puede cubrir facturas de varios pedidos: la marca lleva también el pedido
            entidadId: `${pedido.Id}:${pago.cobroProveedorId ?? "factura"}`,
          });
          if (avisado) resultado.pagos++;
        }

        for (const nc of pendientes.notasCredito) {
          const avisado = await avisarUnaVez(tiendaTenantId, {
            tipo: "INFO",
            titulo: `Nota de crédito por registrar: ${numeroTexto}`,
            mensaje: `Tenés 1 nota de crédito de ${proveedor} por registrar: ${nc.numeroTexto} por ${formatearPesos(nc.total)} del pedido ${numeroTexto}`,
            accionUrl,
            entidadTipo: ENTIDAD_AVISO.NC_POR_REGISTRAR,
            entidadId: String(nc.id),
          });
          if (avisado) resultado.notasCredito++;
        }
      } catch (error) {
        resultado.errores++;
        console.error(
          `[cron recepciones-pendientes] No se pudieron revisar los pendientes del pedido ${pedido.Id}:`,
          error,
        );
      }
    }
    if (pedidos.length < LOTE_PENDIENTES) break;
  }
  return resultado;
}
