/**
 * La carga (hoja de carga) del proveedor (SPEC-PROV-008, D1 a D4, D14, R2, R7, R8, R13, PD4 y PD5).
 *
 * - `listarParaEntregar()`: la lista de "Para entregar" y "Para retirar" (D1).
 * - `armarCarga()`, `agregarACarga()`, `quitarDeCarga()`, `ordenarParadas()` y `salioCarga()`:
 *   el ciclo de una carga `ARMADO` → `EN_CURSO` (D3).
 * - `cerrarCargaSiCorresponde()`: `EN_CURSO` → `CERRADO` cuando no queda ninguna parada pendiente.
 *   La llama `parada.ts` al marcar cada parada; acá no se marcan paradas.
 * - `montosACobrar()`: lo que hay que cobrar de cada pedido (PD5).
 *
 * Estilo: todas las operaciones reciben el `tx` (o el cliente de lectura) del llamador y NO abren
 * transacción: la ruta (T08) envuelve cada operación en una sola `prisma.$transaction`, así lo que
 * hace una operación se confirma junto o no se confirma. El estado del pedido lo cambia solo
 * `transicionarPedido()` (`SIS-5`). Todo se filtra por el comercio de la sesión (R8).
 */
import type {
  CondicionPagoPedido,
  EstadoPedidoB2B,
  FormaEntregaPedido,
  Prisma,
  Reparto,
} from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, type PaginationResult } from "@/lib/pagination";
import {
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import {
  registrarEventoPedido,
  transicionarPedido,
  type DbPedidos,
} from "@/lib/pedidos/estado";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import {
  estadoCuentaCorriente,
  type MovimientoCtaCte,
} from "@/lib/cuentaCorriente/estado";
import {
  hoyArgentina,
  leerMovimientosCtaCte,
  type DbCtaCte,
} from "@/lib/cuentaCorriente/movimientos";
import { fechaADb, fechaDeDb } from "@/lib/reparto/contexto";
import { textoDia } from "@/lib/reparto/fechaEntrega";
import { milesimas } from "@/lib/stock/cantidad";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";

/** Id que acepta Prisma para un `BigInt`. */
type IdBigInt = bigint | number;

/** Estados de una carga en los que todavía está abierta (R7). */
const CARGA_ABIERTA = ["ARMADO", "EN_CURSO"] as const;

/** Lo que usan las operaciones de escritura de la carga. */
export type DbCarga = DbPedidos &
  Pick<Prisma.TransactionClient, "reparto" | "paradaReparto" | "zonaReparto" | "persona" | "$queryRaw">;

/** Lo que usa la lista de "Para entregar". */
export type DbListaEntregas = Pick<Prisma.TransactionClient, "pedidoB2B"> & DbCtaCte;

// ─── Datos de entrega del cliente ────────────────────────────────────────────

/**
 * Lo que se lee del pedido para saber dónde se entrega: la sucursal de entrega de la tienda
 * (si la tiene) y, si no, el cliente (spec 10, D3). Sirve para ordenar las paradas y para la hoja.
 */
export const SELECT_ENTREGA_CLIENTE = {
  PersonaClienteId: true,
  SucursalEntrega: {
    select: {
      Direccion: true,
      Telefono: true,
      LocalidadId: true,
      Localidad: { select: { Descripcion: true } },
    },
  },
  PersonaCliente: {
    select: {
      Persona: {
        select: {
          Nombre: true,
          Apellido: true,
          Direccion: true,
          Telefono: true,
          LocalidadId: true,
          Localidad: { select: { Descripcion: true } },
        },
      },
    },
  },
} satisfies Prisma.PedidoB2BSelect;

type EntregaClienteDb = Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_ENTREGA_CLIENTE }>;

/** Dónde y a quién se entrega un pedido. */
export interface UbicacionEntrega {
  cliente: { id: number; nombre: string };
  direccion: string | null;
  telefono: string | null;
  localidadId: number | null;
  localidad: string | null;
}

/** Texto o `null` si está vacío. */
function textoONull(valor: string | null | undefined): string | null {
  const t = valor?.trim();
  return t ? t : null;
}

/**
 * Dónde se entrega un pedido: la dirección y el teléfono de la sucursal de entrega si los tiene
 * y, si no, los del cliente; la localidad, como en `localidadDeEntrega()` (spec 10, D3).
 */
export function ubicacionDeEntrega(p: EntregaClienteDb): UbicacionEntrega {
  const sucursal = p.SucursalEntrega;
  const persona = p.PersonaCliente.Persona;
  const localidadDeSucursal = sucursal?.LocalidadId !== null && sucursal?.LocalidadId !== undefined;
  return {
    cliente: { id: Number(p.PersonaClienteId), nombre: nombreCliente(persona) },
    direccion: textoONull(sucursal?.Direccion) ?? textoONull(persona.Direccion),
    telefono: textoONull(sucursal?.Telefono) ?? textoONull(persona.Telefono),
    localidadId: localidadDeSucursal
      ? Number(sucursal!.LocalidadId)
      : persona.LocalidadId !== null && persona.LocalidadId !== undefined
        ? Number(persona.LocalidadId)
        : null,
    localidad: localidadDeSucursal
      ? (sucursal!.Localidad?.Descripcion ?? null)
      : (persona.Localidad?.Descripcion ?? null),
  };
}

/** Compara dos textos en español; los vacíos van al final. */
function compararTexto(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b, "es", { sensitivity: "base", numeric: true });
}

// ─── Monto a cobrar (PD5) ────────────────────────────────────────────────────

/** Lo que hace falta de un pedido para saber cuánto hay que cobrar. */
export interface PedidoParaCobro {
  pedidoId: IdBigInt;
  /** `PedidoB2B.PersonaClienteId`. */
  clienteId: IdBigInt;
  /** `PedidoB2B.ComprobanteVentaId` (la factura, el presupuesto o el remito). */
  comprobanteId: IdBigInt | null;
  condicionPago: CondicionPagoPedido;
}

/**
 * Monto a cobrar de cada pedido (D1, D4, PD5): lo pendiente de su comprobante según el estado de la
 * cuenta corriente del cliente (spec 3), es decir, después de los cobros y las NC ya aplicados.
 * Con `ANTICIPADO` no se cobra (ya está cobrado) y sin comprobante o sin parte en cuenta
 * corriente, tampoco: 0. Hace UNA sola lectura de movimientos para todos los clientes.
 *
 * @returns clave `pedidoId.toString()` → monto (los pedidos sin nada que cobrar figuran con 0).
 */
export async function montosACobrar(
  db: DbCtaCte,
  tenantId: IdBigInt,
  pedidos: PedidoParaCobro[],
  hoy: string = hoyArgentina(),
): Promise<Map<string, number>> {
  const montos = new Map<string, number>();
  const aCobrar = pedidos.filter((p) => p.condicionPago !== "ANTICIPADO" && p.comprobanteId !== null);
  for (const p of pedidos) montos.set(BigInt(p.pedidoId).toString(), 0);
  if (aCobrar.length === 0) return montos;

  const movimientos = await leerMovimientosCtaCte(
    db,
    BigInt(tenantId),
    aCobrar.map((p) => BigInt(p.clienteId)),
  );
  const pendientesPorCliente = new Map<string, Map<number, number>>();
  for (const p of aCobrar) {
    const clave = BigInt(p.clienteId).toString();
    let estados = pendientesPorCliente.get(clave);
    if (!estados) {
      const lista: MovimientoCtaCte[] = movimientos.get(clave) ?? [];
      estados = new Map(
        estadoCuentaCorriente(lista, hoy).estadosPago.map((e) => [e.comprobanteId, e.pendiente]),
      );
      pendientesPorCliente.set(clave, estados);
    }
    const pendiente = estados.get(Number(p.comprobanteId)) ?? 0;
    montos.set(BigInt(p.pedidoId).toString(), Math.max(pendiente, 0));
  }
  return montos;
}

// ─── Para entregar (D1, D18) ─────────────────────────────────────────────────

export interface FiltrosParaEntregar {
  /** Fecha estimada de entrega, "AAAA-MM-DD". */
  fecha?: string;
  zonaId?: IdBigInt;
  /** Localidad donde se entrega (la de la sucursal de entrega o, si no, la del cliente). */
  localidadId?: IdBigInt;
  clienteId?: IdBigInt;
  /** `REPARTO` (por defecto) para "Para entregar"; `RETIRO` para la pestaña "Para retirar". */
  formaEntrega?: FormaEntregaPedido;
}

export interface FilaParaEntregar {
  pedidoId: number;
  /** "PED-000123". */
  numero: string;
  numeroPedido: number;
  estado: EstadoPedidoB2B;
  formaEntrega: FormaEntregaPedido;
  /** "AAAA-MM-DD" o `null`. */
  fechaEstimada: string | null;
  zona: { id: number; nombre: string } | null;
  localidad: { id: number; nombre: string } | null;
  cliente: { id: number; nombre: string };
  direccion: string | null;
  /** Suma de lo facturado de todos los renglones. */
  bultos: number;
  condicionPago: CondicionPagoPedido;
  /** Lo pendiente de su factura; 0 con `ANTICIPADO` (D1). */
  montoACobrar: number;
  comprobante: { id: number; numero: string; tipo: string } | null;
  /** Renglones facturados, para entregar en el local un parcial sin pedir el permiso de pedidos. */
  renglones: {
    detalleId: number;
    articuloId: number;
    descripcion: string;
    unidad: string;
    cantidadFacturada: number;
  }[];
}

/** Suma cantidades en milésimas para evitar errores de coma flotante. */
function sumarCantidades(valores: number[]): number {
  return valores.reduce((suma, v) => suma + milesimas(v), 0) / 1000;
}

/**
 * Pedidos `FACTURADO` y `NO_ENTREGADO` del comercio que no están en una carga abierta (D1), con
 * sus filtros y paginados. Por defecto, los de reparto; `formaEntrega: "RETIRO"` trae los de
 * "Para retirar" (D18). Ordenados por fecha estimada y número.
 */
export async function listarParaEntregar(
  db: DbListaEntregas,
  args: {
    tenantId: IdBigInt;
    filtros?: FiltrosParaEntregar;
    page?: number;
    limit?: number;
  },
): Promise<PaginationResult<FilaParaEntregar>> {
  const tenantId = BigInt(args.tenantId);
  const filtros = args.filtros ?? {};
  const page = Math.max(1, Math.trunc(args.page ?? 1));
  const limit = Math.min(Math.max(1, Math.trunc(args.limit ?? 20)), 100);

  const condiciones: Prisma.PedidoB2BWhereInput[] = [];
  if (filtros.localidadId !== undefined) {
    const localidadId = BigInt(filtros.localidadId);
    condiciones.push({
      OR: [
        { SucursalEntrega: { is: { LocalidadId: localidadId } } },
        {
          AND: [
            { OR: [{ SucursalEntregaId: null }, { SucursalEntrega: { is: { LocalidadId: null } } }] },
            { PersonaCliente: { is: { Persona: { is: { LocalidadId: localidadId } } } } },
          ],
        },
      ],
    });
  }

  const where: Prisma.PedidoB2BWhereInput = {
    ProveedorTenantId: tenantId,
    Estado: { in: ["FACTURADO", "NO_ENTREGADO"] },
    FormaEntrega: filtros.formaEntrega ?? "REPARTO",
    // No están en una carga abierta (R7): sin una parada pendiente en una carga sin cerrar
    Paradas: {
      none: { Resultado: "PENDIENTE", Reparto: { Estado: { in: [...CARGA_ABIERTA] } } },
    },
    ...(filtros.fecha ? { FechaEntregaEstimada: fechaADb(filtros.fecha) } : {}),
    ...(filtros.zonaId !== undefined ? { ZonaRepartoId: BigInt(filtros.zonaId) } : {}),
    ...(filtros.clienteId !== undefined ? { PersonaClienteId: BigInt(filtros.clienteId) } : {}),
    ...(condiciones.length ? { AND: condiciones } : {}),
  };

  const [pedidos, total] = await Promise.all([
    db.pedidoB2B.findMany({
      where,
      orderBy: [{ FechaEntregaEstimada: { sort: "asc", nulls: "last" } }, { NumeroPedido: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        NumeroPedido: true,
        Estado: true,
        FormaEntrega: true,
        CondicionPago: true,
        FechaEntregaEstimada: true,
        ZonaRepartoId: true,
        ZonaReparto: { select: { Nombre: true } },
        ComprobanteVentaId: true,
        ComprobanteVenta: { select: SELECT_COMPROBANTE_PEDIDO },
        Detalles: {
          where: { CantidadFacturada: { gt: 0 } },
          orderBy: { Id: "asc" },
          select: {
            Id: true,
            ArticuloId: true,
            DescripcionSnapshot: true,
            NombreUnidadVentaSnapshot: true,
            CantidadFacturada: true,
          },
        },
        ...SELECT_ENTREGA_CLIENTE,
      },
    }),
    db.pedidoB2B.count({ where }),
  ]);

  const montos = await montosACobrar(
    db,
    tenantId,
    pedidos.map((p) => ({
      pedidoId: p.Id,
      clienteId: p.PersonaClienteId,
      comprobanteId: p.ComprobanteVentaId,
      condicionPago: p.CondicionPago,
    })),
  );

  const data: FilaParaEntregar[] = pedidos.map((p) => {
    const ubicacion = ubicacionDeEntrega(p);
    return {
      pedidoId: Number(p.Id),
      numero: formatearNumeroPedido(p.NumeroPedido),
      numeroPedido: p.NumeroPedido,
      estado: p.Estado,
      formaEntrega: p.FormaEntrega,
      fechaEstimada: fechaDeDb(p.FechaEntregaEstimada),
      zona:
        p.ZonaRepartoId !== null && p.ZonaReparto
          ? { id: Number(p.ZonaRepartoId), nombre: p.ZonaReparto.Nombre }
          : null,
      localidad:
        ubicacion.localidadId !== null && ubicacion.localidad !== null
          ? { id: ubicacion.localidadId, nombre: ubicacion.localidad }
          : null,
      cliente: ubicacion.cliente,
      direccion: ubicacion.direccion,
      bultos: sumarCantidades(p.Detalles.map((d) => Number(d.CantidadFacturada))),
      renglones: p.Detalles.map((d) => ({
        detalleId: Number(d.Id),
        articuloId: Number(d.ArticuloId),
        descripcion: d.DescripcionSnapshot,
        unidad: d.NombreUnidadVentaSnapshot,
        cantidadFacturada: Number(d.CantidadFacturada),
      })),
      condicionPago: p.CondicionPago,
      montoACobrar: montos.get(p.Id.toString()) ?? 0,
      comprobante: p.ComprobanteVenta
        ? {
            id: Number(p.ComprobanteVenta.Id),
            numero: numeroDeLaFactura(p.ComprobanteVenta),
            tipo: tipoDeLaFactura(p.ComprobanteVenta),
          }
        : null,
    };
  });

  return createPaginationResponse(data, total, { page, limit });
}

// ─── Número de la carga ──────────────────────────────────────────────────────

/**
 * Toma el próximo número de carga del proveedor con un `UPDATE ... RETURNING` atómico, como el número
 * de pedido (`tomarNumeroPedido`): toma el lock de la fila del perfil hasta el commit, así que dos
 * cargas del mismo proveedor se numeran de a una. Si la transacción falla, el número no se consume.
 */
export async function tomarNumeroCarga(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  tenantId: IdBigInt,
): Promise<number> {
  const filas = await tx.$queryRaw<{ UltimoNumeroCarga: number }[]>`
    UPDATE "PerfilProveedor"
    SET "UltimoNumeroCarga" = "UltimoNumeroCarga" + 1
    WHERE "TenantId" = ${BigInt(tenantId)}
    RETURNING "UltimoNumeroCarga"`;
  if (filas.length === 0) {
    throw createError.conflict("Este proveedor todavía no está listo para armar cargas");
  }
  return Number(filas[0].UltimoNumeroCarga);
}

// ─── Armado ──────────────────────────────────────────────────────────────────

/** Ids sin repetir, como `bigint`. */
function sinRepetir(ids: IdBigInt[]): bigint[] {
  return [...new Set(ids.map((i) => BigInt(i).toString()))].map((s) => BigInt(s));
}

/** "AAAA-MM-DD" como valor de una columna `@db.Date`; 400 si no es una fecha válida. */
function fechaDeLaCarga(fecha: string): Date {
  try {
    return fechaADb(fecha);
  } catch {
    throw createError.validation("La fecha de la carga no es válida");
  }
}

/** Lo que se lee de cada pedido para ponerlo en una carga. */
const SELECT_PEDIDO_PARA_CARGA = {
  Id: true,
  NumeroPedido: true,
  FormaEntrega: true,
  DepositoId: true,
  FechaEntregaEstimada: true,
  ...SELECT_ENTREGA_CLIENTE,
} satisfies Prisma.PedidoB2BSelect;

type PedidoParaCarga = Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_PEDIDO_PARA_CARGA }>;

/**
 * Lee los pedidos del comercio y comprueba que se puedan poner en una carga:
 * - todos existen y son del comercio (R8), si no 404;
 * - ninguno es para retirar (R13): 409 "Este pedido es para retirar en el local";
 * - ninguno está en otra carga abierta (R7): 409 con el número de esa carga;
 * - todos son del mismo depósito (y el de la carga, si ya existe): si no, 400.
 * El estado (`FACTURADO` o `NO_ENTREGADO`) lo controla `transicionarPedido()`.
 *
 * @returns los pedidos ordenados por localidad y dirección de la entrega (D4, Q4).
 */
async function pedidosParaLaCarga(
  tx: DbCarga,
  args: { tenantId: bigint; pedidoIds: IdBigInt[]; depositoId?: bigint },
): Promise<{ pedidos: PedidoParaCarga[]; depositoId: bigint }> {
  const ids = sinRepetir(args.pedidoIds);
  if (ids.length === 0) throw createError.validation("Elegí al menos un pedido para la carga");

  const encontrados = await tx.pedidoB2B.findMany({
    where: { Id: { in: ids }, ProveedorTenantId: args.tenantId },
    select: SELECT_PEDIDO_PARA_CARGA,
  });
  if (encontrados.length !== ids.length) throw createError.notFound("Pedido no encontrado");

  // R13: lo que se retira no sale en el reparto
  const paraRetirar = encontrados.find((p) => p.FormaEntrega === "RETIRO");
  if (paraRetirar) {
    throw createError.conflict("Este pedido es para retirar en el local", {
      pedidoId: Number(paraRetirar.Id),
    });
  }

  // R7: un pedido no puede estar en dos cargas abiertas
  const enOtraCarga = await tx.paradaReparto.findMany({
    where: {
      TenantId: args.tenantId,
      PedidoId: { in: ids },
      Resultado: "PENDIENTE",
      Reparto: { Estado: { in: [...CARGA_ABIERTA] } },
    },
    select: { PedidoId: true, Reparto: { select: { Numero: true } } },
  });
  if (enOtraCarga.length > 0) {
    const parada = enOtraCarga[0];
    const pedido = encontrados.find((p) => p.Id === parada.PedidoId);
    const numero = pedido ? formatearNumeroPedido(pedido.NumeroPedido) : "El pedido";
    throw createError.conflict(`El pedido ${numero} ya está en la carga N.º ${parada.Reparto.Numero}`, {
      pedidoId: Number(parada.PedidoId),
      carga: parada.Reparto.Numero,
    });
  }

  // Un solo depósito por carga
  const depositoId = args.depositoId ?? encontrados[0].DepositoId;
  if (encontrados.some((p) => p.DepositoId !== depositoId)) {
    throw createError.validation("Los pedidos de una carga tienen que ser del mismo depósito");
  }

  const ordenados = [...encontrados].sort((a, b) => {
    const ua = ubicacionDeEntrega(a);
    const ub = ubicacionDeEntrega(b);
    return (
      compararTexto(ua.localidad, ub.localidad) ||
      compararTexto(ua.direccion, ub.direccion) ||
      a.NumeroPedido - b.NumeroPedido
    );
  });
  return { pedidos: ordenados, depositoId };
}

/**
 * Crea las paradas y pasa cada pedido a `EN_REPARTO` (T11) con su carga. Si la fecha de la carga
 * es distinta de la estimada del pedido, el pedido toma la de la carga y queda el hecho
 * `FECHA_ENTREGA` con el aviso para la tienda (D14, D22).
 */
async function ponerPedidosEnCarga(
  tx: DbCarga,
  args: {
    tenantId: bigint;
    usuarioId: IdBigInt;
    reparto: { Id: bigint };
    fecha: string;
    pedidos: PedidoParaCarga[];
    ordenInicial: number;
  },
): Promise<{ paradas: { pedidoId: bigint; orden: number }[]; pedidosConFechaNueva: bigint[] }> {
  const { tenantId, usuarioId, reparto, fecha, pedidos } = args;
  const paradas = pedidos.map((p, i) => ({ pedidoId: p.Id, orden: args.ordenInicial + i + 1 }));
  await tx.paradaReparto.createMany({
    data: paradas.map((p) => ({
      TenantId: tenantId,
      RepartoId: reparto.Id,
      PedidoId: p.pedidoId,
      Orden: p.orden,
    })),
  });

  const pedidosConFechaNueva: bigint[] = [];
  for (const pedido of pedidos) {
    const cambiaFecha = fechaDeDb(pedido.FechaEntregaEstimada) !== fecha;
    await transicionarPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      tenantLado: "PROVEEDOR",
      accion: "ARMAR_CARGA",
      usuarioId,
      repartoId: reparto.Id,
      datos: {
        RepartoId: reparto.Id,
        ...(cambiaFecha ? { FechaEntregaEstimada: fechaDeLaCarga(fecha) } : {}),
      },
    });
    if (cambiaFecha) {
      pedidosConFechaNueva.push(pedido.Id);
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "FECHA_ENTREGA",
        usuarioId,
        repartoId: reparto.Id,
        detalle: `Tu pedido ${formatearNumeroPedido(pedido.NumeroPedido)} llega el ${textoDia(fecha)}`,
      });
    }
  }
  return { paradas, pedidosConFechaNueva };
}

export interface ArmarCargaArgs {
  tenantId: IdBigInt;
  usuarioId: IdBigInt;
  pedidoIds: IdBigInt[];
  /** Fecha de la carga, "AAAA-MM-DD". */
  fecha: string;
  zonaRepartoId?: IdBigInt | null;
  vehiculo?: string | null;
  /** Un empleado del comercio… */
  choferEmpleadoId?: IdBigInt | null;
  /** …o un nombre (un chofer que no es empleado). */
  choferNombre?: string | null;
  observaciones?: string | null;
}

export interface ResultadoArmado {
  reparto: Reparto;
  /** Las paradas en su orden inicial (localidad y dirección). */
  paradas: { pedidoId: bigint; orden: number }[];
  /** Pedidos cuya fecha cambió por la de la carga (D14): su tienda recibió el aviso. */
  pedidosConFechaNueva: bigint[];
}

/** 400 si el chofer elegido no es un empleado del comercio. */
async function exigirChofer(tx: DbCarga, tenantId: bigint, empleadoId?: IdBigInt | null) {
  if (empleadoId === undefined || empleadoId === null) return;
  const empleado = await tx.persona.count({
    where: {
      Id: BigInt(empleadoId),
      TenantId: tenantId,
      EstaEliminado: false,
      Persona_Empleado: { isNot: null },
    },
  });
  if (empleado === 0) throw createError.validation("El chofer no es un empleado de este comercio");
}

/**
 * Arma una carga con los pedidos elegidos (D2, D3, D14).
 *
 * Toma el número correlativo, crea la carga `ARMADO` en el depósito de los pedidos, las paradas
 * (ordenadas por localidad y dirección de la entrega) y pasa cada pedido a `EN_REPARTO` con su
 * `RepartoId` (T11). R7 y R13 responden 409; depósitos distintos, 400.
 */
export async function armarCarga(tx: DbCarga, args: ArmarCargaArgs): Promise<ResultadoArmado> {
  const tenantId = BigInt(args.tenantId);
  const fecha = args.fecha;
  const fechaDb = fechaDeLaCarga(fecha);

  const { pedidos, depositoId } = await pedidosParaLaCarga(tx, { tenantId, pedidoIds: args.pedidoIds });

  if (args.zonaRepartoId !== undefined && args.zonaRepartoId !== null) {
    const zona = await tx.zonaReparto.count({
      where: { Id: BigInt(args.zonaRepartoId), TenantId: tenantId, EstaEliminado: false },
    });
    if (zona === 0) throw createError.validation("La zona de reparto no existe en este comercio");
  }
  await exigirChofer(tx, tenantId, args.choferEmpleadoId);

  const numero = await tomarNumeroCarga(tx, tenantId);
  const reparto = await tx.reparto.create({
    data: {
      TenantId: tenantId,
      Numero: numero,
      Fecha: fechaDb,
      DepositoId: depositoId,
      ZonaRepartoId:
        args.zonaRepartoId !== undefined && args.zonaRepartoId !== null
          ? BigInt(args.zonaRepartoId)
          : null,
      Vehiculo: textoONull(args.vehiculo),
      ChoferEmpleadoId:
        args.choferEmpleadoId !== undefined && args.choferEmpleadoId !== null
          ? BigInt(args.choferEmpleadoId)
          : null,
      ChoferNombre: textoONull(args.choferNombre),
      Observaciones: textoONull(args.observaciones),
      UsuarioCreadorId: BigInt(args.usuarioId),
    },
  });

  const { paradas, pedidosConFechaNueva } = await ponerPedidosEnCarga(tx, {
    tenantId,
    usuarioId: args.usuarioId,
    reparto,
    fecha,
    pedidos,
    ordenInicial: 0,
  });
  return { reparto, paradas, pedidosConFechaNueva };
}

// ─── Una carga existente ─────────────────────────────────────────────────────

/**
 * Bloquea la fila de la carga hasta el commit (`SELECT … FOR UPDATE`), así agregar, quitar, ordenar,
 * salir y cerrar no se pisan, y la lee. 404 si no es del comercio (R8).
 */
async function cargaBloqueada(tx: DbCarga, tenantId: bigint, repartoId: IdBigInt) {
  const filas = await tx.$queryRaw<{ Id: bigint }[]>`
    SELECT "Id" FROM "Reparto"
    WHERE "Id" = ${BigInt(repartoId)} AND "TenantId" = ${tenantId}
    FOR UPDATE`;
  const reparto =
    filas.length === 0
      ? null
      : await tx.reparto.findFirst({
          where: { Id: BigInt(repartoId), TenantId: tenantId },
          select: { Id: true, Numero: true, Fecha: true, Estado: true, DepositoId: true },
        });
  if (!reparto) throw createError.notFound("Carga no encontrada");
  return reparto;
}

/** D3: solo con la carga armada se puede cambiar; si ya salió o se cerró, 409. */
function exigirArmada(reparto: { Numero: number; Estado: string }, queHacer: string): void {
  if (reparto.Estado !== "ARMADO") {
    const estado = reparto.Estado === "EN_CURSO" ? "ya salió" : "está cerrada";
    throw createError.conflict(`La carga N.º ${reparto.Numero} ${estado}: no se puede ${queHacer}`, {
      carga: reparto.Numero,
      estado: reparto.Estado,
    });
  }
}

/**
 * Suma pedidos a una carga `ARMADO`, al final y en orden de localidad y dirección. Mismas reglas que
 * al armarla: R7, R13 y mismo depósito que la carga. La fecha de la carga manda (D14).
 */
export async function agregarACarga(
  tx: DbCarga,
  args: { tenantId: IdBigInt; usuarioId: IdBigInt; repartoId: IdBigInt; pedidoIds: IdBigInt[] },
): Promise<{ paradas: { pedidoId: bigint; orden: number }[]; pedidosConFechaNueva: bigint[] }> {
  const tenantId = BigInt(args.tenantId);
  const reparto = await cargaBloqueada(tx, tenantId, args.repartoId);
  exigirArmada(reparto, "sumar pedidos");

  const { pedidos } = await pedidosParaLaCarga(tx, {
    tenantId,
    pedidoIds: args.pedidoIds,
    depositoId: reparto.DepositoId,
  });
  const ultima = await tx.paradaReparto.findFirst({
    where: { TenantId: tenantId, RepartoId: reparto.Id },
    orderBy: { Orden: "desc" },
    select: { Orden: true },
  });
  const fecha = fechaDeDb(reparto.Fecha) as string;
  return ponerPedidosEnCarga(tx, {
    tenantId,
    usuarioId: args.usuarioId,
    reparto,
    fecha,
    pedidos,
    ordenInicial: ultima?.Orden ?? 0,
  });
}

/**
 * Quita un pedido de una carga `ARMADO` (D3): lo devuelve al estado que tenía antes de armarla
 * (`FACTURADO` o `NO_ENTREGADO`, T12), le limpia la carga, borra su parada y deja las demás con
 * el orden corrido. El estado anterior se lee del evento `ARMAR_CARGA` de esa carga.
 */
export async function quitarDeCarga(
  tx: DbCarga,
  args: { tenantId: IdBigInt; usuarioId: IdBigInt; repartoId: IdBigInt; pedidoId: IdBigInt },
): Promise<{ estadoDevuelto: EstadoPedidoB2B }> {
  const tenantId = BigInt(args.tenantId);
  const reparto = await cargaBloqueada(tx, tenantId, args.repartoId);
  exigirArmada(reparto, "quitar pedidos");

  const parada = await tx.paradaReparto.findFirst({
    where: { TenantId: tenantId, RepartoId: reparto.Id, PedidoId: BigInt(args.pedidoId) },
    select: { Id: true },
  });
  if (!parada) throw createError.notFound("El pedido no está en esta carga");

  const armado = await tx.pedidoB2BEvento.findFirst({
    where: {
      TenantId: tenantId,
      PedidoId: BigInt(args.pedidoId),
      Accion: "ARMAR_CARGA",
      RepartoId: reparto.Id,
    },
    orderBy: { Id: "desc" },
    select: { EstadoAnterior: true },
  });
  const estadoDevuelto = armado?.EstadoAnterior;
  if (estadoDevuelto !== "FACTURADO" && estadoDevuelto !== "NO_ENTREGADO") {
    throw createError.internal("No se encontró el estado que tenía el pedido antes de armar la carga");
  }

  await transicionarPedido(tx, {
    pedidoId: args.pedidoId,
    tenantId,
    tenantLado: "PROVEEDOR",
    accion: "QUITAR_DE_CARGA",
    hacia: estadoDevuelto,
    usuarioId: args.usuarioId,
    repartoId: reparto.Id,
    datos: { RepartoId: null },
  });
  await tx.paradaReparto.deleteMany({
    where: { Id: parada.Id, TenantId: tenantId, Resultado: "PENDIENTE" },
  });

  // Las que quedan siguen con orden 1, 2, 3…
  const restantes = await tx.paradaReparto.findMany({
    where: { TenantId: tenantId, RepartoId: reparto.Id },
    orderBy: { Orden: "asc" },
    select: { Id: true, Orden: true },
  });
  for (const [i, p] of restantes.entries()) {
    if (p.Orden !== i + 1) {
      await tx.paradaReparto.updateMany({
        where: { Id: p.Id, TenantId: tenantId },
        data: { Orden: i + 1 },
      });
    }
  }
  return { estadoDevuelto };
}

/**
 * Cambia el orden de las paradas de una carga `ARMADO` (D4, Q4). `ordenIds` son los ids de los
 * **pedidos** de la carga, todos y sin repetir, en el orden nuevo; si falta, sobra o se repite
 * alguno, 400.
 */
export async function ordenarParadas(
  tx: DbCarga,
  args: { tenantId: IdBigInt; repartoId: IdBigInt; ordenIds: IdBigInt[] },
): Promise<{ paradas: { pedidoId: bigint; orden: number }[] }> {
  const tenantId = BigInt(args.tenantId);
  const reparto = await cargaBloqueada(tx, tenantId, args.repartoId);
  exigirArmada(reparto, "cambiar el orden");

  const actuales = await tx.paradaReparto.findMany({
    where: { TenantId: tenantId, RepartoId: reparto.Id },
    select: { Id: true, PedidoId: true, Orden: true },
  });
  const nuevoOrden = args.ordenIds.map((i) => BigInt(i));
  const claves = new Set(nuevoOrden.map((i) => i.toString()));
  const mismasParadas =
    nuevoOrden.length === actuales.length &&
    claves.size === nuevoOrden.length &&
    actuales.every((p) => claves.has(p.PedidoId.toString()));
  if (!mismasParadas) {
    throw createError.validation("El orden tiene que incluir todos los pedidos de la carga, una sola vez");
  }

  const porPedido = new Map(actuales.map((p) => [p.PedidoId.toString(), p]));
  const paradas: { pedidoId: bigint; orden: number }[] = [];
  for (const [i, pedidoId] of nuevoOrden.entries()) {
    const parada = porPedido.get(pedidoId.toString())!;
    paradas.push({ pedidoId, orden: i + 1 });
    if (parada.Orden !== i + 1) {
      await tx.paradaReparto.updateMany({
        where: { Id: parada.Id, TenantId: tenantId },
        data: { Orden: i + 1 },
      });
    }
  }
  return { paradas };
}

/**
 * Cambia quién lleva la carga, hasta que se cierra (SPEC-CALLE-003 PQ6): un empleado, que la ve en
 * su teléfono, o un nombre de afuera. Sin ninguno de los dos, queda sin chofer.
 */
export async function cambiarChofer(
  tx: DbCarga,
  args: {
    tenantId: IdBigInt;
    repartoId: IdBigInt;
    choferEmpleadoId?: IdBigInt | null;
    choferNombre?: string | null;
  },
): Promise<void> {
  const tenantId = BigInt(args.tenantId);
  const reparto = await cargaBloqueada(tx, tenantId, args.repartoId);
  if (reparto.Estado === "CERRADO") {
    throw createError.conflict(`La carga N.º ${reparto.Numero} está cerrada: no se puede cambiar el chofer`, {
      carga: reparto.Numero,
      estado: reparto.Estado,
    });
  }
  await exigirChofer(tx, tenantId, args.choferEmpleadoId);
  const empleado = args.choferEmpleadoId ?? null;
  await tx.reparto.updateMany({
    where: { Id: reparto.Id, TenantId: tenantId },
    data: {
      ChoferEmpleadoId: empleado === null ? null : BigInt(empleado),
      ChoferNombre: empleado === null ? textoONull(args.choferNombre) : null,
    },
  });
}

/**
 * "Salió": la carga pasa de `ARMADO` a `EN_CURSO` con la fecha y hora de salida (D3). Sin paradas,
 * 400; si ya salió o se cerró, 409.
 */
export async function salioCarga(
  tx: DbCarga,
  args: { tenantId: IdBigInt; repartoId: IdBigInt },
): Promise<{ repartoId: bigint; numero: number; fechaSalida: Date }> {
  const tenantId = BigInt(args.tenantId);
  const reparto = await cargaBloqueada(tx, tenantId, args.repartoId);
  exigirArmada(reparto, "marcarla como salida");

  const paradas = await tx.paradaReparto.count({
    where: { TenantId: tenantId, RepartoId: reparto.Id },
  });
  if (paradas === 0) throw createError.validation("La carga no tiene paradas: sumá pedidos antes de que salga");

  const fechaSalida = new Date();
  const { count } = await tx.reparto.updateMany({
    where: { Id: reparto.Id, TenantId: tenantId, Estado: "ARMADO" },
    data: { Estado: "EN_CURSO", FechaSalida: fechaSalida },
  });
  if (count === 0) throw createError.conflict(`La carga N.º ${reparto.Numero} ya cambió de estado`);
  return { repartoId: reparto.Id, numero: reparto.Numero, fechaSalida };
}

/**
 * Cierra la carga cuando ya no queda ninguna parada pendiente (D3): `EN_CURSO` → `CERRADO` con
 * `FechaCierre`. La llama `parada.ts` dentro de la transacción de cada parada que marca.
 *
 * Bloquea la carga antes de contar, así dos paradas marcadas a la vez no se tapan: la segunda
 * espera, ve la primera ya confirmada y cierra. `tenantId` es opcional porque quien llama ya sacó
 * el `repartoId` de una parada del comercio; si lo pasa, se filtra también por él.
 *
 * @returns `true` si la cerró, `false` si quedan paradas pendientes o no estaba en curso.
 */
export async function cerrarCargaSiCorresponde(
  tx: Pick<DbCarga, "reparto" | "paradaReparto" | "$queryRaw">,
  repartoId: IdBigInt,
  tenantId?: IdBigInt,
): Promise<boolean> {
  const reparto = await tx.reparto.findFirst({
    where: {
      Id: BigInt(repartoId),
      ...(tenantId !== undefined ? { TenantId: BigInt(tenantId) } : {}),
    },
    select: { Id: true, TenantId: true, Estado: true },
  });
  if (!reparto || reparto.Estado !== "EN_CURSO") return false;

  await tx.$queryRaw`SELECT "Id" FROM "Reparto" WHERE "Id" = ${reparto.Id} FOR UPDATE`;
  const pendientes = await tx.paradaReparto.count({
    where: { TenantId: reparto.TenantId, RepartoId: reparto.Id, Resultado: "PENDIENTE" },
  });
  if (pendientes > 0) return false;

  const { count } = await tx.reparto.updateMany({
    where: { Id: reparto.Id, TenantId: reparto.TenantId, Estado: "EN_CURSO" },
    data: { Estado: "CERRADO", FechaCierre: new Date() },
  });
  return count > 0;
}
