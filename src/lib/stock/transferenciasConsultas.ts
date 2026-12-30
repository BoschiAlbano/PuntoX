/**
 * Consultas de las transferencias de stock (SPEC-STOCK-001, D9, §5.2, PD9 y PD10):
 * listado, detalle, destinos, buscador de artículos y "Completar con lo que le falta al
 * destino". Solo lectura. El disponible sale siempre de `disponible.ts`.
 */
import type { EstadoTransferencia, Prisma, TiposVenta } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import { milesimas, redondearCantidad } from "@/lib/stock/cantidad";
import { disponible } from "@/lib/stock/disponible";
import { isLowStock } from "@/lib/stock/lowStock";
import { MENSAJE_NO_ENCONTRADA } from "@/lib/stock/transferencias";
import { fechaArgentina } from "@/lib/utils/rangoFechas";

type Id = number | bigint;
type Db = Pick<
  Prisma.TransactionClient,
  "transferenciaStock" | "detalleTransferenciaStock" | "articulo" | "articuloStock" | "sucursal" | "$queryRaw"
>;

/** Cuántos artículos devuelve el buscador del armado. */
const LIMITE_BUSCADOR = 20;
/** Una enviada se marca como pendiente después de estos días (D10). */
const DIAS_PARA_AVISAR = 2;

/** Artículos que se pueden transferir (D4). */
const TRANSFERIBLE = { EstaEliminado: false, DescuentaStock: true, EsCombo: false } as const;

/** Lo que ve una sucursal: lo que sale de ella y lo que ya le enviaron (no los borradores ajenos). */
function visiblesPara(sucursalId: bigint): Prisma.TransferenciaStockWhereInput {
  return {
    OR: [{ SucursalOrigenId: sucursalId }, { SucursalDestinoId: sucursalId, FechaEnvio: { not: null } }],
  };
}

/** Días en camino, si pasó el plazo de aviso; si no, `null`. Días de calendario en Argentina. */
export function diasPendiente(
  estado: EstadoTransferencia,
  fechaEnvio: Date | null,
  ahora: Date = new Date(),
): number | null {
  if (estado !== "ENVIADA" || !fechaEnvio) return null;
  const dia = (f: Date) => Date.parse(`${fechaArgentina(f)}T00:00:00Z`);
  const dias = Math.round((dia(ahora) - dia(fechaEnvio)) / 86_400_000);
  return dias > DIAS_PARA_AVISAR ? dias : null;
}

export type FiltrosTransferencias = {
  tenantId: Id;
  sucursalId: Id;
  /** Todas las del comercio (solo el administrador; lo controla la ruta). */
  todas?: boolean;
  q?: string;
  estados?: EstadoTransferencia[];
  direccion?: "ENVIADAS" | "RECIBIDAS";
  conDiferencias?: boolean;
  page: number;
  limit: number;
};

export async function listarTransferencias(db: Db, f: FiltrosTransferencias) {
  const sucursalId = BigInt(f.sucursalId);
  const q = f.q?.trim();
  const y: Prisma.TransferenciaStockWhereInput[] = [];
  if (!f.todas) y.push(visiblesPara(sucursalId));
  if (f.direccion === "ENVIADAS") y.push({ SucursalOrigenId: sucursalId });
  if (f.direccion === "RECIBIDAS") y.push({ SucursalDestinoId: sucursalId, FechaEnvio: { not: null } });
  if (f.estados?.length) y.push({ Estado: { in: f.estados } });
  if (f.conDiferencias) y.push({ ConDiferencias: true });
  if (q) {
    const contiene = { Nombre: { contains: q, mode: "insensitive" as const } };
    y.push({
      OR: [
        ...(/^\d{1,9}$/.test(q) ? [{ Numero: Number(q) }] : []),
        { SucursalOrigen: contiene },
        { SucursalDestino: contiene },
      ],
    });
  }
  const where: Prisma.TransferenciaStockWhereInput = { TenantId: BigInt(f.tenantId), AND: y };
  const [total, filas] = await Promise.all([
    db.transferenciaStock.count({ where }),
    db.transferenciaStock.findMany({
      where,
      select: {
        Id: true,
        Numero: true,
        Estado: true,
        ConDiferencias: true,
        FechaCreacion: true,
        FechaEnvio: true,
        FechaRecepcion: true,
        SucursalOrigen: { select: { Id: true, Nombre: true } },
        SucursalDestino: { select: { Id: true, Nombre: true } },
        _count: { select: { Detalles: true } },
      },
      orderBy: { Numero: "desc" },
      skip: (f.page - 1) * f.limit,
      take: f.limit,
    }),
  ]);
  const data = filas.map((t) => ({
    id: Number(t.Id),
    numero: t.Numero,
    estado: t.Estado,
    conDiferencias: t.ConDiferencias,
    diasPendiente: diasPendiente(t.Estado, t.FechaEnvio),
    fechaCreacion: t.FechaCreacion,
    fechaEnvio: t.FechaEnvio,
    fechaRecepcion: t.FechaRecepcion,
    origen: { id: Number(t.SucursalOrigen.Id), nombre: t.SucursalOrigen.Nombre },
    destino: { id: Number(t.SucursalDestino.Id), nombre: t.SucursalDestino.Nombre },
    articulos: t._count.Detalles,
  }));
  return createPaginationResponse(data, total, { page: f.page, limit: f.limit });
}

const SELECT_USUARIO = {
  select: {
    Nombre: true,
    Persona_Empleado: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  },
} as const;

type UsuarioLeido = {
  Nombre: string;
  Persona_Empleado: { Persona: { Nombre: string; Apellido: string | null } | null } | null;
} | null;

function nombreUsuario(u: UsuarioLeido): string | null {
  if (!u) return null;
  const p = u.Persona_Empleado?.Persona;
  return [p?.Nombre, p?.Apellido].filter(Boolean).join(" ").trim() || u.Nombre;
}

/** Qué transferencias puede leer quien pregunta. */
export type AlcanceTransferencia =
  | { todas: true }
  /** Las sucursales desde las que mira (la activa, o las asignadas al imprimir). */
  | { todas?: false; sucursalIds: Id[] };

/** Una transferencia con sus renglones y el stock de cada artículo en las dos sucursales. */
export async function detalleTransferencia(
  db: Db,
  params: { tenantId: Id; id: Id; alcance: AlcanceTransferencia },
) {
  const tenantId = BigInt(params.tenantId);
  const t = await db.transferenciaStock.findFirst({
    where: {
      Id: BigInt(params.id),
      TenantId: tenantId,
      ...(params.alcance.todas
        ? {}
        : { OR: params.alcance.sucursalIds.map((s) => visiblesPara(BigInt(s))) }),
    },
    include: {
      SucursalOrigen: { select: { Id: true, Nombre: true, Direccion: true } },
      SucursalDestino: { select: { Id: true, Nombre: true, Direccion: true } },
      UsuarioCreacion: SELECT_USUARIO,
      UsuarioEnvio: SELECT_USUARIO,
      UsuarioRecepcion: SELECT_USUARIO,
      UsuarioAnulacion: SELECT_USUARIO,
      Detalles: {
        select: {
          ArticuloId: true,
          CantidadEnviada: true,
          CantidadRecibida: true,
          Articulo: { select: { Codigo: true, CodigoBarra: true, Descripcion: true, TipoVenta: true } },
        },
        orderBy: { Articulo: { Descripcion: "asc" } },
      },
    },
  });
  if (!t) throw createError.notFound(MENSAJE_NO_ENCONTRADA);

  const stock = await stockEnSucursales(
    db,
    tenantId,
    t.Detalles.map((d) => d.ArticuloId),
    t.SucursalOrigenId,
    t.SucursalDestinoId,
  );
  return {
    id: Number(t.Id),
    numero: t.Numero,
    estado: t.Estado,
    conDiferencias: t.ConDiferencias,
    diasPendiente: diasPendiente(t.Estado, t.FechaEnvio),
    observacion: t.Observacion,
    observacionRecepcion: t.ObservacionRecepcion,
    origen: { id: Number(t.SucursalOrigen.Id), nombre: t.SucursalOrigen.Nombre, direccion: t.SucursalOrigen.Direccion },
    destino: {
      id: Number(t.SucursalDestino.Id),
      nombre: t.SucursalDestino.Nombre,
      direccion: t.SucursalDestino.Direccion,
    },
    creacion: { usuario: nombreUsuario(t.UsuarioCreacion), fecha: t.FechaCreacion },
    envio: t.FechaEnvio ? { usuario: nombreUsuario(t.UsuarioEnvio), fecha: t.FechaEnvio } : null,
    recepcion: t.FechaRecepcion ? { usuario: nombreUsuario(t.UsuarioRecepcion), fecha: t.FechaRecepcion } : null,
    anulacion: t.FechaAnulacion ? { usuario: nombreUsuario(t.UsuarioAnulacion), fecha: t.FechaAnulacion } : null,
    renglones: t.Detalles.map((d) => {
      const enviada = Number(d.CantidadEnviada);
      const recibida = d.CantidadRecibida === null ? null : Number(d.CantidadRecibida);
      return {
        articuloId: Number(d.ArticuloId),
        codigo: d.Articulo.Codigo,
        codigoBarra: d.Articulo.CodigoBarra,
        descripcion: d.Articulo.Descripcion,
        tipoVenta: d.Articulo.TipoVenta,
        enviada,
        recibida,
        diferencia: recibida === null ? null : redondearCantidad(enviada - recibida),
        ...stock(d.ArticuloId),
      };
    }),
  };
}

export type DetalleTransferencia = Awaited<ReturnType<typeof detalleTransferencia>>;

/** Disponible en el origen y stock en el destino de cada artículo. */
async function stockEnSucursales(db: Db, tenantId: bigint, articuloIds: bigint[], origenId: bigint, destinoId: bigint) {
  const filas = await db.articuloStock.findMany({
    where: { TenantId: tenantId, ArticuloId: { in: articuloIds }, SucursalId: { in: [origenId, destinoId] } },
    select: { ArticuloId: true, SucursalId: true, Stock: true, CantidadReservada: true, CantidadEnCalle: true },
  });
  const porClave = new Map(filas.map((f) => [`${f.ArticuloId}-${f.SucursalId}`, f]));
  return (articuloId: bigint) => ({
    disponibleOrigen: disponible(porClave.get(`${articuloId}-${origenId}`)),
    stockDestino: redondearCantidad(Number(porClave.get(`${articuloId}-${destinoId}`)?.Stock ?? 0)),
  });
}

/** Sucursales a las que se puede enviar: las activas del comercio, menos la actual (D3). */
export async function destinosPosibles(db: Db, params: { tenantId: Id; sucursalId: Id }) {
  const filas = await db.sucursal.findMany({
    where: {
      TenantId: BigInt(params.tenantId),
      EstaEliminado: false,
      EstaActiva: true,
      Id: { not: BigInt(params.sucursalId) },
    },
    select: { Id: true, Nombre: true },
    orderBy: { Nombre: "asc" },
  });
  return filas.map((s) => ({ id: Number(s.Id), nombre: s.Nombre }));
}

/** El destino tiene que ser otra sucursal activa del comercio. */
async function exigirDestino(db: Db, tenantId: bigint, origenId: bigint, destinoId: bigint): Promise<void> {
  const cantidad =
    origenId === destinoId
      ? 0
      : await db.sucursal.count({
          where: { Id: destinoId, TenantId: tenantId, EstaEliminado: false, EstaActiva: true },
        });
  if (cantidad !== 1) throw createError.notFound("Sucursal no encontrada");
}

type ParamsArmado = { tenantId: Id; sucursalId: Id; sucursalDestinoId: Id };

/** Buscador del armado: artículos transferibles, primero el código exacto. */
export async function buscarArticulos(db: Db, params: ParamsArmado & { q: string }) {
  const q = params.q.trim();
  if (!q) return [];
  const tenantId = BigInt(params.tenantId);
  const origenId = BigInt(params.sucursalId);
  const destinoId = BigInt(params.sucursalDestinoId);
  await exigirDestino(db, tenantId, origenId, destinoId);

  const codigo = /^\d{1,9}$/.test(q) ? Number(q) : null;
  const exacto: Prisma.ArticuloWhereInput = {
    OR: [{ CodigoBarra: q }, ...(codigo !== null ? [{ Codigo: codigo }] : [])],
  };
  const select = { Id: true, Codigo: true, CodigoBarra: true, Descripcion: true, TipoVenta: true } as const;
  const base = { TenantId: tenantId, ...TRANSFERIBLE };
  const [exactos, parecidos] = await Promise.all([
    db.articulo.findMany({ where: { ...base, ...exacto }, select, take: LIMITE_BUSCADOR }),
    db.articulo.findMany({
      where: {
        ...base,
        OR: [
          { Descripcion: { contains: q, mode: "insensitive" } },
          { CodigoBarra: { contains: q, mode: "insensitive" } },
        ],
      },
      select,
      orderBy: { Descripcion: "asc" },
      take: LIMITE_BUSCADOR,
    }),
  ]);
  const vistos = new Set(exactos.map((a) => a.Id));
  const articulos = [...exactos, ...parecidos.filter((a) => !vistos.has(a.Id))].slice(0, LIMITE_BUSCADOR);
  const stock = await stockEnSucursales(db, tenantId, articulos.map((a) => a.Id), origenId, destinoId);
  return articulos.map((a) => ({
    articuloId: Number(a.Id),
    codigo: a.Codigo,
    codigoBarra: a.CodigoBarra,
    descripcion: a.Descripcion,
    tipoVenta: a.TipoVenta,
    ...stock(a.Id),
  }));
}

/**
 * Cuánto mandar para llegar al mínimo (D9, PD10, Q8). `null` si lo que ya está en camino
 * alcanza; `0` si hace falta pero el origen no tiene. Los artículos por unidad van enteros.
 */
export function cantidadSugerida(p: {
  minimo: number;
  stockDestino: number;
  enCamino: number;
  disponibleOrigen: number;
  tipoVenta: TiposVenta;
}): number | null {
  const falta = redondearCantidad(p.minimo - p.stockDestino - p.enCamino);
  if (falta <= 0 && p.enCamino > 0) return null;
  const pedir = Math.max(falta, 1);
  const hay = Math.max(p.disponibleOrigen, 0);
  if (p.tipoVenta === "PESO") return redondearCantidad(Math.min(pedir, hay));
  return Math.min(Math.ceil(pedir), Math.floor(hay));
}

type FilaBajoMinimo = {
  Id: bigint;
  Codigo: number;
  CodigoBarra: string;
  Descripcion: string;
  TipoVenta: TiposVenta;
  Stock: Prisma.Decimal | null;
  Minimo: Prisma.Decimal;
};

/** "Completar con lo que le falta al destino" (D9). */
export async function sugerirTransferencia(db: Db, params: ParamsArmado) {
  const tenantId = BigInt(params.tenantId);
  const origenId = BigInt(params.sucursalId);
  const destinoId = BigInt(params.sucursalDestinoId);
  await exigirDestino(db, tenantId, origenId, destinoId);

  const filas = await db.$queryRaw<FilaBajoMinimo[]>`
    SELECT a."Id", a."Codigo", a."CodigoBarra", a."Descripcion", a."TipoVenta"::text AS "TipoVenta",
           d."Stock", COALESCE(d."StockMinimo", a."StockMinimo") AS "Minimo"
    FROM "Articulo" a
    LEFT JOIN "ArticuloStock" d
      ON d."ArticuloId" = a."Id" AND d."SucursalId" = ${destinoId} AND d."TenantId" = ${tenantId}
    WHERE a."TenantId" = ${tenantId}
      AND a."EstaEliminado" = false
      AND a."DescuentaStock" = true
      AND a."EsCombo" = false
      AND COALESCE(d."StockMinimo", a."StockMinimo") > 0
      AND COALESCE(d."Stock", 0) <= COALESCE(d."StockMinimo", a."StockMinimo")
    ORDER BY a."Descripcion"`;
  const bajos = filas.filter((f) => isLowStock(Number(f.Stock ?? 0), Number(f.Minimo)));
  if (bajos.length === 0) return { articulos: [], sinStock: [] };

  const ids = bajos.map((f) => f.Id);
  const [stock, enCamino] = await Promise.all([
    stockEnSucursales(db, tenantId, ids, origenId, destinoId),
    db.detalleTransferenciaStock.groupBy({
      by: ["ArticuloId"],
      where: {
        TenantId: tenantId,
        ArticuloId: { in: ids },
        Transferencia: { SucursalDestinoId: destinoId, Estado: "ENVIADA" },
      },
      _sum: { CantidadEnviada: true },
    }),
  ]);
  const camino = new Map(enCamino.map((e) => [e.ArticuloId, Number(e._sum.CantidadEnviada ?? 0)]));

  const articulos = [];
  const sinStock: { articuloId: number; descripcion: string }[] = [];
  for (const f of bajos) {
    const { disponibleOrigen, stockDestino } = stock(f.Id);
    const cantidad = cantidadSugerida({
      minimo: Number(f.Minimo),
      stockDestino,
      enCamino: camino.get(f.Id) ?? 0,
      disponibleOrigen,
      tipoVenta: f.TipoVenta,
    });
    if (cantidad === null) continue;
    if (milesimas(cantidad) <= 0) {
      sinStock.push({ articuloId: Number(f.Id), descripcion: f.Descripcion });
      continue;
    }
    articulos.push({
      articuloId: Number(f.Id),
      codigo: f.Codigo,
      codigoBarra: f.CodigoBarra,
      descripcion: f.Descripcion,
      tipoVenta: f.TipoVenta,
      disponibleOrigen,
      stockDestino,
      cantidad,
    });
  }
  return { articulos, sinStock };
}
