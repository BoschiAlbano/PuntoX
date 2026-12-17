/**
 * Contexto de la fecha de entrega (SPEC-PROV-007, PD3 y PD4): lee de la base lo que
 * `calcularFechaEntrega()` necesita (localidad de entrega, zonas, perfil y fechas sin
 * reparto del proveedor) y guarda/corre la fecha de un pedido.
 *
 * R1: la fecha solo sale de `calcularFechaEntrega()`. R3: nunca del body: todo se lee acá.
 * R5: al corrimiento automático (aceptar, facturar) solo se avanza, nunca se adelanta.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { registrarEventoPedido, type DbPedidos } from "@/lib/pedidos/estado";
import { fechaArgentina, fechaDbAString, fechaStringADb } from "@/lib/utils/rangoFechas";
import {
  calcularFechaEntrega,
  esPosterior,
  textoCambioFecha,
  textoDia,
  type FormaEntrega,
  type PerfilEntrada,
  type ResultadoFechaEntrega,
  type ZonaEntrada,
} from "./fechaEntrega";

/** Id que acepta Prisma para un `BigInt`. */
type IdBigInt = bigint | number;

/** Lo que lee el contexto: sucursal, persona, zonas, perfil y fechas sin reparto. */
export type DbReparto = Pick<
  Prisma.TransactionClient,
  "sucursal" | "persona" | "zonaReparto" | "perfilProveedor" | "fechaSinReparto"
>;

/** Lo que usa el corrimiento: todo lo anterior más el pedido y su historial. */
export type DbCorrimiento = DbReparto & DbPedidos;

/** Perfil por defecto cuando el proveedor todavía no lo configuró (D5, D6). */
const PERFIL_POR_DEFECTO: PerfilEntrada = {
  horarioCorte: null,
  diasPreparacion: 1,
  diasEntregaFueraZona: null,
};

// ─── Fechas @db.Date ─────────────────────────────────────────────────────────

/** Una columna `@db.Date` como "AAAA-MM-DD" (Prisma la da a medianoche UTC: getUTC*). */
export function fechaDeDb(d: Date | null | undefined): string | null {
  return d ? fechaDbAString(d) : null;
}

/** Un "AAAA-MM-DD" como valor para guardar en una columna `@db.Date`. */
export function fechaADb(s: string): Date;
export function fechaADb(s: string | null | undefined): Date | null;
export function fechaADb(s: string | null | undefined): Date | null {
  return s ? fechaStringADb(s) : null;
}

// ─── Lecturas ────────────────────────────────────────────────────────────────

/**
 * Localidad donde se entrega (D3): la de la sucursal de entrega si existe y la tiene
 * cargada; si no, la del cliente (`Persona_Cliente.Id` = `Persona.Id`).
 * La sucursal es de la tienda (otro comercio): se lee solo por el id que ya trae el vínculo
 * o el pedido (PD3).
 */
export async function localidadDeEntrega(
  db: Pick<Prisma.TransactionClient, "sucursal" | "persona">,
  args: { sucursalEntregaId: IdBigInt | null | undefined; personaClienteId: IdBigInt }
): Promise<number | null> {
  if (args.sucursalEntregaId !== null && args.sucursalEntregaId !== undefined) {
    const sucursal = await db.sucursal.findFirst({
      where: { Id: args.sucursalEntregaId },
      select: { LocalidadId: true },
    });
    if (sucursal?.LocalidadId !== null && sucursal?.LocalidadId !== undefined) {
      return Number(sucursal.LocalidadId);
    }
  }
  const persona = await db.persona.findFirst({
    where: { Id: args.personaClienteId },
    select: { LocalidadId: true },
  });
  return persona?.LocalidadId !== null && persona?.LocalidadId !== undefined
    ? Number(persona.LocalidadId)
    : null;
}

/**
 * Lo que necesita `calcularFechaEntrega()` del proveedor: zonas activas con sus localidades,
 * perfil (sin perfil: sin corte, 1 día de preparación, fuera de zona sin fecha) y las fechas
 * sin reparto desde hoy (hora Argentina) en adelante.
 */
export async function datosDeReparto(
  db: Pick<Prisma.TransactionClient, "zonaReparto" | "perfilProveedor" | "fechaSinReparto">,
  proveedorTenantId: IdBigInt,
  ahora: Date = new Date()
): Promise<{ zonas: ZonaEntrada[]; perfil: PerfilEntrada; fechasSinReparto: string[] }> {
  const [zonas, perfil, fechas] = await Promise.all([
    db.zonaReparto.findMany({
      where: { TenantId: proveedorTenantId, EstaEliminado: false },
      select: {
        Id: true,
        Nombre: true,
        DiasReparto: true,
        Localidades: { select: { LocalidadId: true } },
      },
    }),
    db.perfilProveedor.findUnique({
      where: { TenantId: proveedorTenantId },
      select: { HorarioCorte: true, DiasPreparacion: true, DiasEntregaFueraZona: true },
    }),
    db.fechaSinReparto.findMany({
      where: { TenantId: proveedorTenantId, Fecha: { gte: fechaStringADb(fechaArgentina(ahora)) } },
      select: { Fecha: true },
    }),
  ]);

  return {
    zonas: zonas.map((z) => ({
      id: Number(z.Id),
      nombre: z.Nombre,
      diasReparto: z.DiasReparto,
      localidadIds: z.Localidades.map((l) => Number(l.LocalidadId)),
    })),
    perfil: perfil
      ? {
          horarioCorte: perfil.HorarioCorte ?? null,
          diasPreparacion: perfil.DiasPreparacion,
          diasEntregaFueraZona: perfil.DiasEntregaFueraZona ?? null,
        }
      : PERFIL_POR_DEFECTO,
    fechasSinReparto: fechas.map((f) => fechaDbAString(f.Fecha)),
  };
}

// ─── Fecha de un pedido ──────────────────────────────────────────────────────

export interface ArgsFechaParaPedido {
  proveedorTenantId: IdBigInt;
  sucursalEntregaId: IdBigInt | null | undefined;
  personaClienteId: IdBigInt;
  formaEntrega?: FormaEntrega;
  ahora?: Date;
}

/** El resultado del cálculo más lo que se guarda en las columnas del pedido. */
export interface FechaParaPedido extends ResultadoFechaEntrega {
  /** Para `PedidoB2B.FechaEntregaEstimada` (`@db.Date`). */
  fechaDb: Date | null;
  /** Para `PedidoB2B.ZonaRepartoId`. */
  zonaIdDb: bigint | null;
}

/** Calcula la fecha de entrega de un pedido con los datos reales del proveedor (R1, R3). */
export async function fechaParaPedido(
  db: DbReparto,
  args: ArgsFechaParaPedido
): Promise<FechaParaPedido> {
  const ahora = args.ahora ?? new Date();
  const [localidadId, datos] = await Promise.all([
    localidadDeEntrega(db, {
      sucursalEntregaId: args.sucursalEntregaId,
      personaClienteId: args.personaClienteId,
    }),
    datosDeReparto(db, args.proveedorTenantId, ahora),
  ]);

  const resultado = calcularFechaEntrega({
    ahora,
    localidadId,
    formaEntrega: args.formaEntrega,
    ...datos,
  });

  return {
    ...resultado,
    fechaDb: fechaADb(resultado.fecha),
    zonaIdDb: resultado.zonaId === null ? null : BigInt(resultado.zonaId),
  };
}

// ─── Corrimiento ─────────────────────────────────────────────────────────────

export interface ArgsCorrerFecha {
  pedidoId: IdBigInt;
  proveedorTenantId: IdBigInt;
  ahora?: Date;
  usuarioId?: IdBigInt | null;
  /**
   * `true` (por defecto, R5): solo actualiza si la fecha nueva es posterior (aceptar, facturar).
   * `false`: actualiza si es distinta, incluso a vacía (cambio de forma de entrega, D11).
   */
  soloAdelante?: boolean;
}

export interface ResultadoCorrimiento {
  /** `true` si la fecha del pedido se cambió (y quedó el hecho en el historial). */
  cambio: boolean;
  /** La fecha que tenía el pedido. */
  anterior: string | null;
  /** La fecha con la que queda el pedido (la calculada si cambió, la guardada si no). */
  nueva: string | null;
}

/** "Del viernes 11/12 al martes 15/12"; si falta alguna: "Sin fecha → martes 15/12". */
function detalleDelCambio(anterior: string | null, nueva: string | null): string {
  if (anterior && nueva) return textoCambioFecha(anterior, nueva);
  return `${anterior ? textoDia(anterior) : "Sin fecha"} → ${nueva ? textoDia(nueva) : "Sin fecha"}`;
}

/**
 * Recalcula la fecha de entrega de un pedido y, si hace falta, la corre y deja el hecho
 * `FECHA_ENTREGA` en el historial (D19). Va dentro de la transacción del llamador.
 * R6: sin zonas y con reparto la fecha nueva es vacía: si no había nada, no cambia nada.
 */
export async function correrFechaSiHaceFalta(
  tx: DbCorrimiento,
  args: ArgsCorrerFecha
): Promise<ResultadoCorrimiento> {
  const { pedidoId, proveedorTenantId, soloAdelante = true } = args;

  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: pedidoId, ProveedorTenantId: proveedorTenantId },
    select: {
      FormaEntrega: true,
      SucursalEntregaId: true,
      PersonaClienteId: true,
      FechaEntregaEstimada: true,
      ZonaRepartoId: true,
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  const anterior = fechaDeDb(pedido.FechaEntregaEstimada);
  const calculada = await fechaParaPedido(tx, {
    proveedorTenantId,
    sucursalEntregaId: pedido.SucursalEntregaId,
    personaClienteId: pedido.PersonaClienteId,
    formaEntrega: pedido.FormaEntrega,
    ahora: args.ahora,
  });
  const nueva = calculada.fecha;

  const cambia = soloAdelante ? esPosterior(nueva, anterior) : nueva !== anterior;
  if (!cambia) {
    // D11: al cambiar la forma de entrega la zona puede variar aunque el día sea el mismo
    const zonaDistinta = (pedido.ZonaRepartoId ?? null) !== calculada.zonaIdDb;
    if (!soloAdelante && zonaDistinta) {
      await tx.pedidoB2B.updateMany({
        where: { Id: pedidoId, ProveedorTenantId: proveedorTenantId },
        data: { ZonaRepartoId: calculada.zonaIdDb },
      });
    }
    return { cambio: false, anterior, nueva: anterior };
  }

  await tx.pedidoB2B.updateMany({
    where: { Id: pedidoId, ProveedorTenantId: proveedorTenantId },
    data: { FechaEntregaEstimada: calculada.fechaDb, ZonaRepartoId: calculada.zonaIdDb },
  });
  await registrarEventoPedido(tx, {
    pedidoId,
    tenantId: proveedorTenantId,
    accion: "FECHA_ENTREGA",
    usuarioId: args.usuarioId ?? null,
    detalle: detalleDelCambio(anterior, nueva),
  });

  return { cambio: true, anterior, nueva };
}
