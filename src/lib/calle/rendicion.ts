/**
 * La rendición de quien cobra en la calle (SPEC-CALLE-003 D4, D9 a D11, PD3, PD6).
 *
 * Junta todo lo suyo (cambio, cobros y gastos) hasta que lo rinde. Hay una sola abierta por
 * persona: la base lo garantiza con un índice único. Lo esperado se calcula siempre acá, y se
 * guarda recién cuando la caja la recibe.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { bloquearClave, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { paradasSinMarcar } from "./cargas";
import type { ContextoCalle } from "./contexto";

type Db = Prisma.TransactionClient;

const centavos = (v: unknown) => Math.round(Number(v) * 100);
const sumar = (montos: unknown[]) => montos.reduce<number>((s, m) => s + centavos(m), 0) / 100;

/* ------------------------------ Lo esperado ------------------------------ */

export interface LineaCobro {
  /** `FormaPago.Id` */
  id: number;
  tipoPago: number;
  monto: number;
}

export interface ContenidoRendicion {
  cambio: number;
  cobros: { lineas: LineaCobro[] }[];
  gastos: { monto: number }[];
}

/**
 * Lo que la persona tiene que entregar (D11): el efectivo es cambio + cobros en efectivo − gastos;
 * los cheques van uno por uno, y las transferencias no las trae: la caja confirma si llegaron.
 */
export function loEsperado({ cambio, cobros, gastos }: ContenidoRendicion) {
  const lineas = cobros.flatMap((c) => c.lineas);
  const total = (tipoPago: number) =>
    sumar(lineas.filter((l) => l.tipoPago === tipoPago).map((l) => l.monto));
  const cobrado = {
    efectivo: total(TIPO_PAGO.EFECTIVO),
    cheque: total(TIPO_PAGO.CHEQUE),
    transferencia: total(TIPO_PAGO.TRANSFERENCIA),
  };
  const gastado = sumar(gastos.map((g) => g.monto));
  return {
    cobrado: { ...cobrado, total: sumar(Object.values(cobrado)) },
    gastado,
    efectivo: sumar([cambio, cobrado.efectivo, -gastado]),
  };
}

/* ------------------------------ Lectura ------------------------------ */

/** Lo que cobró y no se anuló, con sus medios vigentes. */
export const SELECT_CONTENIDO = {
  CambioRecibido: true,
  Cobros: {
    where: { Comprobante: { EstaEliminado: false } },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      ClienteId: true,
      FacturaImputadaId: true,
      EsperaFactura: true,
      PedidoB2BId: true,
      Persona_Cliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
      Comprobante: {
        select: {
          Numero: true,
          Total: true,
          Fecha: true,
          FormaPago: {
            where: { EstaEliminado: false },
            orderBy: { Id: "asc" },
            select: { Id: true, TipoPago: true, Monto: true },
          },
        },
      },
    },
  },
  Gastos: {
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      ConceptoId: true,
      Monto: true,
      Descripcion: true,
      FotoPath: true,
      Fecha: true,
      Concepto: { select: { Descripcion: true } },
    },
  },
} satisfies Prisma.RendicionCalleSelect;

type RendicionLeida = Prisma.RendicionCalleGetPayload<{ select: typeof SELECT_CONTENIDO }>;

export function contenidoDe(r: RendicionLeida) {
  return {
    cambio: Number(r.CambioRecibido),
    cobros: r.Cobros.map((c) => ({
      id: Number(c.Id),
      numero: c.Comprobante.Numero,
      fecha: c.Comprobante.Fecha,
      clienteId: Number(c.ClienteId),
      cliente: nombreCliente(c.Persona_Cliente.Persona),
      monto: Number(c.Comprobante.Total),
      esperaFactura: c.EsperaFactura,
      lineas: c.Comprobante.FormaPago.map((f) => ({
        id: Number(f.Id),
        tipoPago: f.TipoPago,
        monto: Number(f.Monto),
      })),
    })),
    gastos: r.Gastos.map((g) => ({
      id: Number(g.Id),
      concepto: g.Concepto.Descripcion,
      descripcion: g.Descripcion,
      monto: Number(g.Monto),
      fecha: g.Fecha,
    })),
  };
}

export async function leerContenido(db: Db, rendicionId: bigint) {
  return db.rendicionCalle.findUniqueOrThrow({ where: { Id: rendicionId }, select: SELECT_CONTENIDO });
}

/** ¿Hay alguna caja abierta en el depósito donde se rinde? */
export async function hayCajaAbierta(db: Db, tenantId: bigint, sucursalId: bigint): Promise<boolean> {
  const abiertas = await db.caja.count({
    where: {
      TenantId: tenantId,
      SucursalId: sucursalId,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    },
  });
  return abiertas > 0;
}

/** Lo suyo: la rendición abierta y las que entregó y la caja todavía no recibió. */
export async function miRendicion(ctx: ContextoCalle) {
  const [rendiciones, sinMarcar] = await Promise.all([
    prisma.rendicionCalle.findMany({
      where: { TenantId: ctx.tenantId, UsuarioId: ctx.usuarioId, Estado: { not: "RECIBIDA" } },
      orderBy: { Id: "desc" },
      select: {
        Id: true,
        Numero: true,
        Estado: true,
        FechaApertura: true,
        FechaEntrega: true,
        EfectivoDeclarado: true,
        SucursalId: true,
        Sucursal: { select: { Nombre: true } },
        ...SELECT_CONTENIDO,
      },
    }),
    paradasSinMarcar(prisma, ctx),
  ]);
  const abierta = rendiciones.find((r) => r.Estado === "ABIERTA");
  const deposito = abierta
    ? { id: abierta.SucursalId, nombre: abierta.Sucursal.Nombre }
    : ctx.deposito;
  const contenido = abierta && contenidoDe(abierta);
  return {
    deposito: deposito.nombre,
    hayCajaAbierta: await hayCajaAbierta(prisma, ctx.tenantId, deposito.id),
    paradasSinMarcar: sinMarcar,
    abierta:
      abierta && contenido
        ? {
            numero: abierta.Numero,
            desde: abierta.FechaApertura,
            ...contenido,
            esperado: loEsperado(contenido),
          }
        : null,
    entregadas: rendiciones
      .filter((r) => r.Estado === "ENTREGADA")
      .map((r) => ({
        numero: r.Numero,
        fecha: r.FechaEntrega,
        efectivoDeclarado: Number(r.EfectivoDeclarado),
      })),
  };
}

export type MiRendicion = Awaited<ReturnType<typeof miRendicion>>;

/* ------------------------------ Escritura ------------------------------ */

export interface RendicionAbierta {
  id: bigint;
  numero: number;
  sucursalId: bigint;
}

/**
 * La rendición abierta de la persona, bloqueada hasta el final de la transacción. Con `abrir`, la
 * crea si no tiene (D4). Si otro la rinde o la recibe mientras tanto, la espera y ve que ya no está
 * abierta.
 */
export async function bloquearRendicionAbierta(
  tx: Db,
  p: { tenantId: bigint; usuarioId: bigint; abrir?: { sucursalId: bigint } },
): Promise<RendicionAbierta | null> {
  await bloquearClave(tx, `rendicion:${p.tenantId}:${p.usuarioId}`);
  const [abierta] = await tx.$queryRaw<{ Id: bigint; Numero: number; SucursalId: bigint }[]>`
    SELECT "Id", "Numero", "SucursalId" FROM "RendicionCalle"
    WHERE "TenantId" = ${p.tenantId} AND "UsuarioId" = ${p.usuarioId} AND "Estado" = 'ABIERTA'
    FOR UPDATE`;
  if (abierta) return { id: abierta.Id, numero: abierta.Numero, sucursalId: abierta.SucursalId };
  if (!p.abrir) return null;

  const { UltimoNumeroRendicion: Numero } = await tx.perfilProveedor.update({
    where: { TenantId: p.tenantId },
    data: { UltimoNumeroRendicion: { increment: 1 } },
    select: { UltimoNumeroRendicion: true },
  });
  const nueva = await tx.rendicionCalle.create({
    data: {
      TenantId: p.tenantId,
      UsuarioId: p.usuarioId,
      SucursalId: p.abrir.sucursalId,
      Numero,
    },
    select: { Id: true },
  });
  return { id: nueva.Id, numero: Numero, sucursalId: p.abrir.sucursalId };
}

/** "Rendir" (D11): declara lo contado y la deja lista para que la caja la reciba. */
export async function rendir(ctx: ContextoCalle, efectivoContado: number) {
  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const abierta = await bloquearRendicionAbierta(tx, ctx);
    if (!abierta) throw createError.conflict("No tenés nada para rendir");
    if (!(await hayCajaAbierta(tx, ctx.tenantId, abierta.sucursalId))) {
      const sucursal = await tx.sucursal.findUnique({
        where: { Id: abierta.sucursalId },
        select: { Nombre: true },
      });
      throw createError.conflict(
        `No hay caja abierta en ${sucursal?.Nombre ?? ctx.deposito.nombre}: rendí cuando la abran`,
        { motivo: "SIN_CAJA" },
      );
    }
    const contenido = contenidoDe(await leerContenido(tx, abierta.id));
    const { count } = await tx.rendicionCalle.updateMany({
      where: { Id: abierta.id, TenantId: ctx.tenantId, Estado: "ABIERTA" },
      data: { Estado: "ENTREGADA", EfectivoDeclarado: efectivoContado, FechaEntrega: new Date() },
    });
    if (count === 0) throw createError.conflict("La rendición ya se entregó");
    return {
      numero: abierta.numero,
      efectivoDeclarado: efectivoContado,
      esperado: loEsperado(contenido).efectivo,
    };
  });
}
