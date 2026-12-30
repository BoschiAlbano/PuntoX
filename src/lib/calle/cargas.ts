/**
 * Las cargas del repartidor en el teléfono (SPEC-CALLE-003 R5, PQ6, PD10). `cargaMia()` y
 * `paradaMia()` son el único control: lo que lleva otro chofer responde 404, también para el
 * administrador, que en la calle ve solo lo suyo.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { salioCarga } from "@/lib/entregas/carga";
import { datosHojaDeCarga } from "@/lib/entregas/hoja";
import { createError } from "@/lib/errors/types";
import { linkGoogleMaps } from "@/lib/preventa/ubicacion";
import { fechaDeDb } from "@/lib/reparto/contexto";
import { rangoDiaArgentina } from "@/lib/utils/rangoFechas";
import type { ContextoCalle } from "./contexto";

type Db = Prisma.TransactionClient;
type Persona = Pick<ContextoCalle, "tenantId" | "usuarioId">;

/** El empleado del usuario: así figura como chofer y como quien emite sus recibos. */
export async function empleadoDe(db: Db, { tenantId, usuarioId }: Persona): Promise<bigint> {
  const usuario = await db.usuario.findFirst({
    where: { Id: usuarioId, TenantId: tenantId, EstaEliminado: false },
    select: { EmpleadoId: true },
  });
  if (!usuario?.EmpleadoId) throw createError.notFound("Usuario no encontrado");
  return usuario.EmpleadoId;
}

const cargasDe = async (db: Db, ctx: Persona) =>
  ({ TenantId: ctx.tenantId, ChoferEmpleadoId: await empleadoDe(db, ctx) }) satisfies Prisma.RepartoWhereInput;

/** Las que está haciendo, y las que cerró hoy: sirven para repasar el día. */
const delDia = () =>
  ({
    OR: [
      { Estado: { in: ["ARMADO", "EN_CURSO"] } },
      { Estado: "CERRADO", FechaCierre: { gte: rangoDiaArgentina().desde } },
    ],
  }) satisfies Prisma.RepartoWhereInput;

export async function cargaMia(db: Db, ctx: Persona, id: number | bigint): Promise<bigint> {
  const carga = await db.reparto.findFirst({
    where: { Id: BigInt(id), ...(await cargasDe(db, ctx)) },
    select: { Id: true },
  });
  if (!carga) throw createError.notFound("La carga no es tuya");
  return carga.Id;
}

export async function paradaMia(db: Db, ctx: Persona, id: number | bigint) {
  const parada = await db.paradaReparto.findFirst({
    where: { Id: BigInt(id), TenantId: ctx.tenantId, Reparto: await cargasDe(db, ctx) },
    select: { Id: true, RepartoId: true, PedidoId: true },
  });
  if (!parada) throw createError.notFound("La parada no es de tus cargas");
  return parada;
}

/** ¿El cliente está en alguna de sus paradas del día? Es a quien le puede cobrar (D7). */
export async function esDeMisParadas(db: Db, ctx: Persona, clienteId: bigint): Promise<boolean> {
  const cantidad = await db.paradaReparto.count({
    where: {
      TenantId: ctx.tenantId,
      Pedido: { PersonaClienteId: clienteId },
      Reparto: { ...(await cargasDe(db, ctx)), ...delDia(), Estado: { not: "ARMADO" } },
    },
  });
  return cantidad > 0;
}

/** Sus paradas sin marcar de cargas que ya salieron: al rendir se avisa (D11). */
export async function paradasSinMarcar(db: Db, ctx: Persona): Promise<number> {
  return db.paradaReparto.count({
    where: {
      TenantId: ctx.tenantId,
      Resultado: "PENDIENTE",
      Reparto: { ...(await cargasDe(db, ctx)), Estado: "EN_CURSO" },
    },
  });
}

export async function misCargas(ctx: ContextoCalle) {
  const cargas = await prisma.reparto.findMany({
    where: { ...(await cargasDe(prisma, ctx)), ...delDia() },
    orderBy: [{ Fecha: "asc" }, { Numero: "asc" }],
    select: {
      Id: true,
      Numero: true,
      Fecha: true,
      Estado: true,
      Vehiculo: true,
      ZonaReparto: { select: { Nombre: true } },
      Paradas: { select: { Resultado: true } },
    },
  });
  return cargas.map((c) => ({
    id: Number(c.Id),
    numero: c.Numero,
    fecha: fechaDeDb(c.Fecha),
    estado: c.Estado,
    vehiculo: c.Vehiculo,
    zona: c.ZonaReparto?.Nombre ?? null,
    paradas: c.Paradas.length,
    pendientes: c.Paradas.filter((p) => p.Resultado === "PENDIENTE").length,
  }));
}

/** La hoja de una carga suya, con lo que hace falta para llegar a cada cliente. */
export async function miCarga(ctx: ContextoCalle, id: number) {
  const repartoId = await cargaMia(prisma, ctx, id);
  const hoja = await datosHojaDeCarga(prisma, { tenantId: ctx.tenantId, repartoId });
  const carteras = await prisma.carteraCliente.findMany({
    where: {
      TenantId: ctx.tenantId,
      PersonaClienteId: { in: hoja.paradas.map((p) => BigInt(p.cliente.id)) },
    },
    select: { PersonaClienteId: true, Latitud: true, Longitud: true, HorarioAtencion: true },
  });
  const carteraDe = new Map(carteras.map((c) => [Number(c.PersonaClienteId), c]));
  return {
    ...hoja,
    paradas: hoja.paradas.map((p) => {
      const cartera = carteraDe.get(p.cliente.id);
      const punto =
        cartera?.Latitud != null && cartera.Longitud != null
          ? { latitud: Number(cartera.Latitud), longitud: Number(cartera.Longitud) }
          : null;
      const direccion = [p.direccion, p.localidad].filter(Boolean).join(", ");
      return {
        ...p,
        horarioAtencion: cartera?.HorarioAtencion ?? null,
        linkMaps: punto || p.direccion ? linkGoogleMaps(punto, direccion) : null,
      };
    }),
  };
}

export type MiCarga = Awaited<ReturnType<typeof miCarga>>;
export type FilaMiCarga = Awaited<ReturnType<typeof misCargas>>[number];

/** "Salí": la misma función que la oficina. */
export async function salirConMiCarga(ctx: ContextoCalle, id: number) {
  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const repartoId = await cargaMia(tx, ctx, id);
    const { fechaSalida } = await salioCarga(tx, { tenantId: ctx.tenantId, repartoId });
    return { id, estado: "EN_CURSO" as const, fechaSalida };
  });
}
