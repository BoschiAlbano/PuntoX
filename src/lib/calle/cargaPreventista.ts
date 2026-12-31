/**
 * La carga del preventista (SPEC-CALLE-002 D16, D17, R12, PD9) o del vendedor con autoventa
 * (SPEC-CALLE-004 D3): la mercadería que lleva para entregar o vender en el momento. La salida y la vuelta las registra la administración, en el depósito de
 * pedidos. Mientras está abierta, lo que no entregó resta del disponible.
 *
 * Orden de bloqueos: perfil → carga → artículos → stock. Al entregar, el pedido va antes.
 */
import type { EstadoCargaPreventista, Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { assertLlevaCarga, nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "@/lib/preventa/preventistas";
import { registrarBaja } from "@/lib/stock/bajas";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { bloquearArticulosParaReserva } from "@/lib/stock/disponible";
import { liberarDeLaCalle, sacarALaCalle } from "@/lib/stock/enCalle";
import type { SalidaCargaInput, VueltaCargaInput } from "@/lib/validations/preventa.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { quedaEnCarga } from "./loQueLleva";
import { unaSolaVez } from "./operacion";

type Tx = Prisma.TransactionClient;

export const MOTIVO_BAJA_FALTANTE_CALLE = "Faltante en calle";
export const MENSAJE_ENTREGA_APAGADA =
  "Los preventistas no entregan en el momento. El administrador lo prende en Perfil comercial";
/** Motivo del 409 cuando vuelve más de lo esperado: la pantalla pide confirmarlo. */
export const MOTIVO_VUELVE_DE_MAS = "VUELVE_DE_MAS";

const LARGO_OBSERVACION = 500;

/** Quién registra, desde la oficina. */
export interface Oficina {
  tenantId: bigint;
  usuarioId: bigint;
  /** La sucursal activa */
  sucursalId: bigint | null;
}

const enTransaccion = <T>(fn: (tx: Tx) => Promise<T>) =>
  prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      return fn(tx);
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

/* ------------------------------ Salida ------------------------------ */

/** Lo que se puede llevar: por unidad, con stock propio y sin ser un combo, como en los pedidos. */
async function controlarArticulos(tx: Tx, tenantId: bigint, ids: bigint[]) {
  await bloquearArticulosParaReserva(tx, tenantId, ids);
  const articulos = await tx.articulo.findMany({
    where: { Id: { in: ids }, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true, Descripcion: true, TipoVenta: true, DescuentaStock: true, EsCombo: true },
  });
  if (articulos.length !== ids.length) throw createError.notFound("Uno de los artículos no existe");
  for (const a of articulos) {
    if (a.EsCombo || a.TipoVenta !== "UNIDAD") {
      throw createError.validation(`${a.Descripcion} no se puede llevar en la carga: solo artículos por unidad`);
    }
    if (!a.DescuentaStock) {
      throw createError.validation(
        `${a.Descripcion} no controla stock: se entrega sin necesidad de llevarlo en la carga`,
      );
    }
  }
  return new Map(articulos.map((a) => [Number(a.Id), a.Descripcion]));
}

/**
 * Registra lo que sale o lo suma a la carga que ya tenía abierta (D16). Solo sale lo disponible: si
 * algo no alcanza, 400 y no se guarda nada. Reintentar con la misma clave no lo repite.
 */
export async function registrarSalida(o: Oficina, input: SalidaCargaInput) {
  const renglones = [...input.renglones].sort((a, b) => a.articuloId - b.articuloId);
  return enTransaccion(async (tx) => {
    const { respuesta, repetida } = await unaSolaVez(
      tx,
      o,
      {
        clave: input.clave,
        tipo: "SALIDA_CARGA",
        contenido: [input.preventistaUsuarioId, renglones.map((r) => [r.articuloId, r.cantidad])],
      },
      async () => {
        // El perfil primero: dos salidas a la vez van de a una, y no se cruza con apagar la entrega
        await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${o.tenantId} FOR NO KEY UPDATE`;
        const perfil = await tx.perfilProveedor.findUniqueOrThrow({
          where: { TenantId: o.tenantId },
          select: {
            EntregaEnCalle: true,
            Autoventa: true,
            DepositoPedidosId: true,
            DepositoPedidos: { select: { Nombre: true } },
          },
        });
        if (!perfil.EntregaEnCalle && !perfil.Autoventa) {
          throw createError.validation(MENSAJE_ENTREGA_APAGADA);
        }
        exigirDeposito(o, { id: perfil.DepositoPedidosId, nombre: perfil.DepositoPedidos.Nombre });
        await assertLlevaCarga(tx, o.tenantId, input.preventistaUsuarioId, perfil);

        const preventistaId = BigInt(input.preventistaUsuarioId);
        const abierta = await bloquearCargaAbierta(tx, o.tenantId, preventistaId);
        const nombres = await controlarArticulos(
          tx,
          o.tenantId,
          renglones.map((r) => BigInt(r.articuloId)),
        );
        const faltan = await sacarALaCalle(tx, {
          tenantId: o.tenantId,
          sucursalId: perfil.DepositoPedidosId,
          renglones,
        });
        if (faltan.length > 0) {
          throw createError.validation(
            faltan
              .map((f) => `Hay ${textoCantidad(f.disponible)} disponibles de ${nombres.get(f.articuloId)}`)
              .join(". "),
            { codigo: "SIN_STOCK", faltantes: faltan },
          );
        }

        const carga = abierta ?? (await crearCarga(tx, o, preventistaId, perfil.DepositoPedidosId));
        for (const r of renglones) {
          await tx.cargaPreventistaRenglon.upsert({
            where: { CargaId_ArticuloId: { CargaId: carga.id, ArticuloId: BigInt(r.articuloId) } },
            update: { CantidadSalida: { increment: r.cantidad } },
            create: { CargaId: carga.id, ArticuloId: BigInt(r.articuloId), CantidadSalida: r.cantidad },
          });
        }
        return { id: Number(carga.id), numero: carga.numero, sumada: abierta !== null };
      },
    );
    return { ...respuesta, repetida };
  });
}

async function crearCarga(tx: Tx, o: Oficina, preventistaId: bigint, sucursalId: bigint) {
  const { UltimoNumeroCargaPreventista: numero } = await tx.perfilProveedor.update({
    where: { TenantId: o.tenantId },
    data: { UltimoNumeroCargaPreventista: { increment: 1 } },
    select: { UltimoNumeroCargaPreventista: true },
  });
  const { Id } = await tx.cargaPreventista.create({
    data: {
      TenantId: o.tenantId,
      Numero: numero,
      PreventistaUsuarioId: preventistaId,
      SucursalId: sucursalId,
      UsuarioSalidaId: o.usuarioId,
    },
    select: { Id: true },
  });
  return { id: Id, numero, sucursalId };
}

export function exigirDeposito(o: Oficina, deposito: { id: bigint; nombre: string }) {
  if (o.sucursalId !== deposito.id) {
    throw createError.validation(`Las cargas se registran desde ${deposito.nombre}. Cambiá de sucursal`);
  }
}

/** La carga abierta de la persona, bloqueada; `null` si no tiene. */
export async function bloquearCargaAbierta(tx: Tx, tenantId: bigint, preventistaId: bigint) {
  const [fila] = await tx.$queryRaw<{ Id: bigint; Numero: number; SucursalId: bigint }[]>`
    SELECT "Id", "Numero", "SucursalId" FROM "CargaPreventista"
    WHERE "TenantId" = ${tenantId} AND "PreventistaUsuarioId" = ${preventistaId} AND "Estado" = 'ABIERTA'
    FOR UPDATE`;
  return fila ? { id: fila.Id, numero: fila.Numero, sucursalId: fila.SucursalId } : null;
}

/* ------------------------------ Vuelta ------------------------------ */

/**
 * Registra la vuelta y cierra la carga (D17): lo que volvió queda disponible y lo que falta sale por
 * una baja a nombre del preventista. Hay que contar todos los artículos con algo pendiente. Lo que
 * vuelve de más no mueve stock: hay que confirmarlo y queda en la observación.
 */
export async function registrarVuelta(o: Oficina, input: VueltaCargaInput) {
  return enTransaccion(async (tx) => {
    const id = BigInt(input.id);
    await tx.$queryRaw`SELECT "Id" FROM "CargaPreventista" WHERE "Id" = ${id} AND "TenantId" = ${o.tenantId} FOR UPDATE`;
    const carga = await tx.cargaPreventista.findFirst({
      where: { Id: id, TenantId: o.tenantId },
      select: {
        Numero: true,
        Estado: true,
        SucursalId: true,
        PreventistaUsuarioId: true,
        Sucursal: { select: { Nombre: true } },
        Renglones: {
          orderBy: { ArticuloId: "asc" },
          select: {
            Id: true,
            ArticuloId: true,
            CantidadSalida: true,
            CantidadEntregada: true,
            Articulo: { select: { Descripcion: true, PrecioCosto: true } },
          },
        },
      },
    });
    if (!carga) throw createError.notFound("Carga no encontrada");
    if (carga.Estado !== "ABIERTA") throw createError.conflict("Ya se registró la vuelta de esta carga");
    exigirDeposito(o, { id: carga.SucursalId, nombre: carga.Sucursal.Nombre });

    const contado = new Map(input.renglones.map((r) => [r.articuloId, r.cantidadVuelta]));
    const deLaCarga = new Set(carga.Renglones.map((r) => Number(r.ArticuloId)));
    if (input.renglones.some((r) => !deLaCarga.has(r.articuloId))) {
      throw createError.validation("Hay un artículo que no salió en esta carga");
    }
    const cuenta = carga.Renglones.map((r) => {
      const esperado = quedaEnCarga(r);
      const vuelve = contado.get(Number(r.ArticuloId)) ?? (esperado === 0 ? 0 : null);
      if (vuelve === null) throw createError.validation(`Falta contar ${r.Articulo.Descripcion}`);
      return { ...r, esperado, vuelve, diferencia: redondearCantidad(esperado - vuelve) };
    });

    const deMas = cuenta
      .filter((r) => milesimas(r.diferencia) < 0)
      .map((r) => `${textoCantidad(-r.diferencia)} de ${r.Articulo.Descripcion}`)
      .join(", ");
    if (deMas && !input.confirmarDeMas) {
      throw createError.conflict(`Vuelve más de lo esperado (${deMas}): revisá las entregas`, {
        motivo: MOTIVO_VUELVE_DE_MAS,
      });
    }

    await liberarDeLaCalle(tx, {
      tenantId: o.tenantId,
      sucursalId: carga.SucursalId,
      renglones: cuenta.map((r) => ({ articuloId: r.ArticuloId, cantidad: r.esperado })),
    });
    let costoFaltantes = 0;
    for (const r of cuenta) {
      const falta = Math.max(r.diferencia, 0);
      const costo = redondear2(Number(r.Articulo.PrecioCosto ?? 0));
      const baja =
        falta > 0
          ? await registrarBaja(tx, {
              tenantId: o.tenantId,
              sucursalId: carga.SucursalId,
              articuloId: r.ArticuloId,
              cantidad: falta,
              motivo: MOTIVO_BAJA_FALTANTE_CALLE,
              usuarioId: o.usuarioId,
              responsableUsuarioId: carga.PreventistaUsuarioId,
              observacion: `Carga N.º ${carga.Numero}`,
            })
          : null;
      costoFaltantes += falta * costo;
      await tx.cargaPreventistaRenglon.update({
        where: { Id: r.Id },
        data: {
          CantidadVuelta: r.vuelve,
          CantidadFaltante: falta,
          CostoUnitario: costo,
          BajaArticuloId: baja?.Id ?? null,
        },
      });
    }

    const observacion = [input.observacion, deMas && `Volvió de más: ${deMas}`].filter(Boolean).join(". ");
    await tx.cargaPreventista.update({
      where: { Id: id },
      data: {
        Estado: "CERRADA",
        UsuarioVueltaId: o.usuarioId,
        FechaVuelta: new Date(),
        Observacion: observacion.slice(0, LARGO_OBSERVACION) || null,
      },
    });
    return {
      id: input.id,
      numero: carga.Numero,
      faltantes: cuenta
        .filter((r) => r.diferencia > 0)
        .map((r) => ({ descripcion: r.Articulo.Descripcion, cantidad: r.diferencia })),
      costoFaltantes: redondear2(costoFaltantes),
    };
  });
}

/* ------------------------------ Consultas ------------------------------ */

const SELECT_RENGLONES = {
  orderBy: { Articulo: { Descripcion: "asc" } },
  select: {
    ArticuloId: true,
    CantidadSalida: true,
    CantidadEntregada: true,
    CantidadVuelta: true,
    CantidadFaltante: true,
    CostoUnitario: true,
    Articulo: { select: { Codigo: true, Descripcion: true, Foto: true } },
  },
} satisfies Prisma.CargaPreventista$RenglonesArgs;

const renglonDe = (
  r: Prisma.CargaPreventistaRenglonGetPayload<{ select: (typeof SELECT_RENGLONES)["select"] }>,
) => ({
  articuloId: Number(r.ArticuloId),
  codigo: r.Articulo.Codigo,
  descripcion: r.Articulo.Descripcion,
  foto: r.Articulo.Foto?.trim() ? r.Articulo.Foto : null,
  salio: Number(r.CantidadSalida),
  entregado: Number(r.CantidadEntregada),
  queda: quedaEnCarga(r),
});

/** "Mi carga" (D16): lo que salió, lo entregado y lo que le queda. Sin costos. */
export async function miCarga(p: { tenantId: bigint; usuarioId: bigint }) {
  const [perfil, carga] = await Promise.all([
    prisma.perfilProveedor.findUnique({
      where: { TenantId: p.tenantId },
      select: { EntregaEnCalle: true, Autoventa: true },
    }),
    prisma.cargaPreventista.findFirst({
      where: { TenantId: p.tenantId, PreventistaUsuarioId: p.usuarioId, Estado: "ABIERTA" },
      select: { Id: true, Numero: true, FechaSalida: true, Renglones: SELECT_RENGLONES },
    }),
  ]);
  return {
    /** "Los preventistas pueden entregar en el momento" */
    entregaEnCalle: perfil?.EntregaEnCalle === true,
    /** "Se puede vender desde el vehículo" */
    autoventa: perfil?.Autoventa === true,
    carga: carga && {
      id: Number(carga.Id),
      numero: carga.Numero,
      fechaSalida: carga.FechaSalida,
      renglones: carga.Renglones.map(renglonDe),
    },
  };
}

export type MiCarga = Awaited<ReturnType<typeof miCarga>>;

const SELECT_CARGA = {
  Id: true,
  Numero: true,
  Estado: true,
  FechaSalida: true,
  FechaVuelta: true,
  Observacion: true,
  Preventista: { select: SELECT_NOMBRE_USUARIO },
  Renglones: SELECT_RENGLONES,
  _count: { select: { Pedidos: true } },
} satisfies Prisma.CargaPreventistaSelect;

function cargaDe(c: Prisma.CargaPreventistaGetPayload<{ select: typeof SELECT_CARGA }>) {
  const renglones = c.Renglones.map((r) => ({
    ...renglonDe(r),
    vuelta: r.CantidadVuelta === null ? null : Number(r.CantidadVuelta),
    faltante: Number(r.CantidadFaltante ?? 0),
    costoFaltante: redondear2(Number(r.CantidadFaltante ?? 0) * Number(r.CostoUnitario ?? 0)),
  }));
  return {
    id: Number(c.Id),
    numero: c.Numero,
    estado: c.Estado,
    preventista: { id: Number(c.Preventista.Id), nombre: nombreDeUsuario(c.Preventista) },
    fechaSalida: c.FechaSalida,
    fechaVuelta: c.FechaVuelta,
    observacion: c.Observacion,
    entregas: c._count.Pedidos,
    renglones,
    costoFaltantes: redondear2(renglones.reduce((suma, r) => suma + r.costoFaltante, 0)),
  };
}

export type CargaPreventistaFila = ReturnType<typeof cargaDe>;

/** Las cargas, de la última a la primera. */
export async function listarCargas(
  tenantId: bigint,
  f: { estado?: EstadoCargaPreventista; preventistaId?: number; page: number; limit: number },
) {
  const where = {
    TenantId: tenantId,
    ...(f.estado && { Estado: f.estado }),
    ...(f.preventistaId !== undefined && { PreventistaUsuarioId: BigInt(f.preventistaId) }),
  } satisfies Prisma.CargaPreventistaWhereInput;
  const [total, cargas] = await Promise.all([
    prisma.cargaPreventista.count({ where }),
    prisma.cargaPreventista.findMany({
      where,
      orderBy: { Id: "desc" },
      skip: (f.page - 1) * f.limit,
      take: f.limit,
      select: SELECT_CARGA,
    }),
  ]);
  return { total, filas: cargas.map(cargaDe) };
}

/** Una carga con lo que se entregó de ella. */
export async function obtenerCarga(tenantId: bigint, id: number) {
  const carga = await prisma.cargaPreventista.findFirst({
    where: { Id: BigInt(id), TenantId: tenantId },
    select: {
      ...SELECT_CARGA,
      Pedidos: {
        where: { EntregadoEnCalle: true },
        orderBy: { FechaEntregaCalle: "desc" },
        select: {
          Id: true,
          NumeroPedido: true,
          Estado: true,
          Origen: true,
          FechaEntregaCalle: true,
          PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
          RemitoEntrega: { select: { Id: true, Numero: true, Total: true } },
        },
      },
    },
  });
  if (!carga) throw createError.notFound("Carga no encontrada");
  return {
    ...cargaDe(carga),
    pedidos: carga.Pedidos.map((p) => ({
      id: Number(p.Id),
      numeroTexto: formatearNumeroPedido(p.NumeroPedido),
      cliente: nombreCliente(p.PersonaCliente.Persona),
      fecha: p.FechaEntregaCalle,
      remito: p.RemitoEntrega && { id: Number(p.RemitoEntrega.Id), numero: p.RemitoEntrega.Numero },
      total: Number(p.RemitoEntrega?.Total ?? 0),
      /** Al deshacerla, el pedido se cancela (SPEC-CALLE-004 D10) */
      esAutoventa: p.Origen === "AUTOVENTA",
      /** Sin facturar y con la carga abierta (D19) */
      sePuedeDeshacer: carga.Estado === "ABIERTA" && p.Estado === "PENDIENTE",
    })),
  };
}

export type CargaPreventistaDetalle = Awaited<ReturnType<typeof obtenerCarga>>;

/**
 * 400 si hay cargas abiertas: no se apaga la entrega ni el módulo, ni se cambia el depósito, con
 * mercadería en la calle (nadie podría registrar la vuelta).
 */
export async function exigirSinCargasAbiertas(tx: Tx, tenantId: bigint): Promise<void> {
  const abiertas = await tx.cargaPreventista.findMany({
    where: { TenantId: tenantId, Estado: "ABIERTA" },
    orderBy: { Id: "asc" },
    select: { Preventista: { select: SELECT_NOMBRE_USUARIO } },
  });
  if (abiertas.length === 0) return;
  const nombres = abiertas.map((c) => nombreDeUsuario(c.Preventista)).join(", ");
  throw createError.validation(
    abiertas.length === 1
      ? `${nombres} tiene una carga abierta: registrá la vuelta`
      : `Hay cargas abiertas (${nombres}): registrá la vuelta de cada una`,
  );
}
