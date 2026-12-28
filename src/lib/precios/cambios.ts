/**
 * Aplicar ahora, programar, cancelar e historial de los cambios masivos de precio
 * (SPEC-PREC-001: PD4, PD7, PD8, D1 a D4, D8, D9).
 *
 * Todo filtra por `TenantId`: un cambio ajeno es un 404. El cálculo es el de `cambioPrecio.ts`
 * y la escritura, la de `aplicar.ts`.
 */
import prisma from "@/DB/prisma";
import type {
  EstadoCambioPrecio,
  Prisma,
  ResultadoCambioPrecio,
} from "../../../prisma/generated/prisma";
import { nombreDeUsuario } from "@/lib/caja/resumenFinanciero";
import { completarAviso, type AvisoGuardado, type ResultadoAviso } from "@/lib/comunicados/aviso";
import { devolverABorradorEnTx } from "@/lib/comunicados/comunicados";
import { bloquearComunicados } from "@/lib/comunicados/envio";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { assertReferenciasDelTenant } from "@/lib/tenant/pertenencia";
import {
  fechaArgentina,
  fechaDbAString,
  fechaStringADb,
  sumarDias,
} from "@/lib/utils/rangoFechas";
import type {
  ActualizarPreciosMasivoInput,
  FiltrosCambiosPrecio,
} from "@/lib/validations/actualizar-precios.schema";
import { aplicarCambio, bloquearArticulos, escribirRenglones } from "./aplicar";
import { crearAviso, vistaPreviaAviso, type VistaPreviaAviso } from "./aviso";
import {
  calcularCambio,
  renglonesConCambio,
  type ReglaCambioPrecio,
  type RenglonCambioPrecio,
} from "./cambioPrecio";

/** Hasta cuántos días para adelante se puede programar (Q11). */
export const DIAS_MAX_PROGRAMAR = 90;
export const MENSAJE_FECHA_PASADA = "Elegí una fecha a partir de mañana o aplicalo ahora";
const MENSAJE_NO_ENCONTRADO = "El cambio de precios no existe";

/** Alcanza para 9.999 artículos con varias listas y queda por debajo del `maxDuration` de 60 s. */
const OPCIONES_TRANSACCION = { maxWait: 5_000, timeout: 50_000 };
/** Más que las esperas de 5 s de sus locks: así vence el lock (409) y no la transacción (500). */
const OPCIONES_ESTADO = { maxWait: 5_000, timeout: 20_000 };
/** "Aplicar ahora" sobre uno programado deja de tomar lotes después de esto; lo que falte lo termina la tarea diaria. */
const PRESUPUESTO_APLICAR_MS = 45_000;

type Tx = Prisma.TransactionClient;
type Renglon = RenglonCambioPrecio<bigint>;

export interface ContextoCambio {
  tenantId: number | bigint;
  usuarioId: number | bigint;
}

/** Cambios ya programados que tocan los mismos artículos (D8, C1). */
export interface Superposiciones {
  /** Artículos distintos. */
  articulos: number;
  /** `fecha`: "AAAA-MM-DD". En el orden en que se aplican. */
  cambios: { id: number; numero: number; fecha: string; articulos: number }[];
}

/** No hay nada para guardar: la ruta decide el mensaje. */
export type SinCambio =
  | { motivo: "SIN_ARTICULOS" }
  | { motivo: "SIN_PRECIOS" | "SIN_DIFERENCIAS"; detalles: string[] };

/* -------------------------------- Cálculo -------------------------------- */

const contarArticulos = (renglones: Renglon[]) =>
  new Set(renglones.map((r) => r.articuloId)).size;

function reglaDe(input: ActualizarPreciosMasivoInput): ReglaCambioPrecio {
  return {
    objetivo: input.objetivo,
    listaPrecioId: input.objetivo === "lista_especifica" ? input.listaPrecioId : null,
    tipo: input.tipo,
    valor: input.valor,
    redondear: input.redondear,
    redondeoTipo: input.redondeoTipo,
  };
}

/** La lista elegida tiene que ser del comercio (400). */
function validarLista(tenantId: number | bigint, regla: ReglaCambioPrecio): Promise<void> {
  return assertReferenciasDelTenant(tenantId, {
    listaPrecioIds: regla.listaPrecioId == null ? [] : [regla.listaPrecioId],
  });
}

/** De mañana a 90 días, en hora Argentina (D1, Q11). */
function validarVigencia(fecha: string, ahora: Date): void {
  const hoy = fechaArgentina(ahora);
  if (fecha <= hoy) throw createError.validation(MENSAJE_FECHA_PASADA);
  if (fecha > sumarDias(hoy, DIAS_MAX_PROGRAMAR)) {
    throw createError.validation(
      `Se puede programar hasta ${DIAS_MAX_PROGRAMAR} días para adelante`,
    );
  }
}

/** Lee los costos y precios de hoy y calcula los nuevos. */
async function calcular(
  db: Pick<Tx, "articulo">,
  TenantId: bigint,
  input: ActualizarPreciosMasivoInput,
) {
  const regla = reglaDe(input);
  const articulos = await db.articulo.findMany({
    where: { Id: { in: input.articuloIds.map((id) => BigInt(id)) }, TenantId },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      PrecioCosto: true,
      EstaEliminado: true,
      Precios: {
        select: { ListaPrecioId: true, PorcentajeGanancia: true, PrecioFinal: true },
        where: {
          ListaPrecio: {
            Activa: true,
            EstaEliminado: false,
            ...(regla.listaPrecioId != null && { Id: BigInt(regla.listaPrecioId) }),
          },
        },
      },
    },
  });

  // Los dados de baja se actualizan en el momento, pero no se programan (C10)
  const noSePrograma = (a: { EstaEliminado: boolean }) => Boolean(input.vigenteDesde) && a.EstaEliminado;
  const { renglones, advertencias } = calcularCambio({
    articulos: articulos
      .filter((a) => !noSePrograma(a))
      .map((a) => ({
        id: a.Id,
        costo: Number(a.PrecioCosto),
        listas: a.Precios.map((p) => ({
          listaPrecioId: p.ListaPrecioId,
          porcentaje: Number(p.PorcentajeGanancia),
          precio: Number(p.PrecioFinal),
        })),
      })),
    regla,
  });

  return {
    regla,
    encontrados: articulos.length,
    renglones,
    conCambio: renglonesConCambio(renglones),
    /** Artículos pedidos a los que no se les pudo calcular ningún precio. */
    omitidos: new Set(input.articuloIds).size - contarArticulos(renglones),
    advertencias: [
      ...articulos
        .filter(noSePrograma)
        .map((a) => `Artículo Id=${a.Id}: está dado de baja, no se programa`),
      ...advertencias,
    ],
  };
}

async function buscarSuperposiciones(
  db: Pick<Tx, "$queryRaw">,
  tenantId: bigint,
  renglones: Renglon[],
): Promise<Superposiciones> {
  if (renglones.length === 0) return { articulos: 0, cambios: [] };
  const ids = [...new Set(renglones.map((r) => r.articuloId))];
  const filas = await db.$queryRaw<
    { Id: bigint; Numero: number; VigenteDesde: Date; ArticuloId: bigint }[]
  >`
    SELECT DISTINCT c."VigenteDesde", c."Numero", c."Id", d."ArticuloId"
    FROM "CambioPrecioDetalle" AS d
    JOIN "CambioPrecio" AS c ON c."Id" = d."CambioId"
    WHERE d."ArticuloId" = ANY(${ids}::bigint[]) AND d."AplicadoEn" IS NULL
      AND d."TenantId" = ${tenantId} AND c."TenantId" = ${tenantId}
      AND c."Estado" = 'PROGRAMADO'
    ORDER BY c."VigenteDesde", c."Numero"`;

  const cambios = new Map<number, Superposiciones["cambios"][number]>();
  for (const f of filas) {
    const id = Number(f.Id);
    const cambio = cambios.get(id);
    if (cambio) cambio.articulos++;
    else {
      cambios.set(id, {
        id,
        numero: f.Numero,
        fecha: fechaDbAString(f.VigenteDesde),
        articulos: 1,
      });
    }
  }
  return {
    articulos: new Set(filas.map((f) => f.ArticuloId)).size,
    cambios: [...cambios.values()],
  };
}

/* ---------------------------------- Alta --------------------------------- */

/** Bloquea la fila del comercio hasta el fin de la transacción: pedirlo lo más tarde posible. */
async function tomarNumero(tx: Tx, tenantId: bigint): Promise<number> {
  const filas = await tx.$queryRaw<{ UltimoNumeroCambioPrecio: number }[]>`
    UPDATE "Tenant"
    SET "UltimoNumeroCambioPrecio" = "UltimoNumeroCambioPrecio" + 1
    WHERE "Id" = ${tenantId}
    RETURNING "UltimoNumeroCambioPrecio"`;
  if (filas.length === 0) throw createError.notFound("Comercio no encontrado");
  return Number(filas[0].UltimoNumeroCambioPrecio);
}

/** Guarda el cambio con su detalle. `aplicadoEn` = ya se escribieron los precios (D3). */
async function guardarCambio(
  tx: Tx,
  datos: {
    tenantId: bigint;
    usuarioId: bigint;
    fecha: string;
    descripcion: string | null;
    regla: ReglaCambioPrecio;
    renglones: Renglon[];
    comunicadoId?: number;
    aplicadoEn?: Date;
  },
): Promise<{ id: bigint; numero: number; articulos: number }> {
  const { tenantId, aplicadoEn } = datos;
  const articulos = contarArticulos(datos.renglones);
  const numero = await tomarNumero(tx, tenantId);
  const { Id } = await tx.cambioPrecio.create({
    data: {
      TenantId: tenantId,
      Numero: numero,
      VigenteDesde: fechaStringADb(datos.fecha),
      Descripcion: datos.descripcion,
      Regla: { ...datos.regla },
      CantidadArticulos: articulos,
      UsuarioId: datos.usuarioId,
      ...(datos.comunicadoId !== undefined && { ComunicadoId: BigInt(datos.comunicadoId) }),
      ...(aplicadoEn && {
        Estado: "APLICADO" as const,
        FechaInicioAplicacion: aplicadoEn,
        FechaAplicacion: aplicadoEn,
      }),
    },
    select: { Id: true },
  });
  await tx.cambioPrecioDetalle.createMany({
    data: datos.renglones.map((r) => ({
      TenantId: tenantId,
      CambioId: Id,
      ArticuloId: r.articuloId,
      ListaPrecioId: r.listaPrecioId,
      PrecioAnterior: r.precioAnterior,
      PrecioNuevo: r.precioNuevo,
      PorcentajeNuevo: r.porcentajeNuevo,
      ...(aplicadoEn && { AplicadoEn: aplicadoEn, Resultado: "APLICADO" as const }),
    })),
  });
  return { id: Id, numero, articulos };
}

export interface CambioAplicadoAhora {
  motivo: null;
  /** Artículos encontrados, como siempre respondió la actualización masiva. */
  articulosActualizados: number;
  /** Precios de lista escritos, también los que quedaron igual. */
  preciosActualizados: number;
  /** `null` si ningún precio cambió: no queda historial. */
  cambioId: number | null;
  superposiciones: Superposiciones;
  advertencias: string[];
}

/** Escribe los precios y guarda el historial en una sola transacción, todo o nada (PD4). */
export async function aplicarAhora(
  ctx: ContextoCambio,
  input: ActualizarPreciosMasivoInput,
): Promise<CambioAplicadoAhora | SinCambio> {
  const tenantId = BigInt(ctx.tenantId);
  await validarLista(tenantId, reglaDe(input));

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    await bloquearArticulos(tx, tenantId, input.articuloIds.map((id) => BigInt(id)));
    // Los precios se leen recién con los artículos bloqueados
    const c = await calcular(tx, tenantId, input);
    if (c.encontrados === 0) return { motivo: "SIN_ARTICULOS" };
    if (c.renglones.length === 0) return { motivo: "SIN_PRECIOS", detalles: c.advertencias };

    await escribirRenglones(tx, tenantId, c.renglones);
    const superposiciones = await buscarSuperposiciones(tx, tenantId, c.conCambio);
    const ahora = new Date();
    const guardado =
      c.conCambio.length > 0
        ? await guardarCambio(tx, {
            tenantId,
            usuarioId: BigInt(ctx.usuarioId),
            fecha: fechaArgentina(ahora),
            descripcion: input.descripcion ?? null,
            regla: c.regla,
            renglones: c.conCambio,
            aplicadoEn: ahora,
          })
        : null;

    return {
      motivo: null,
      articulosActualizados: c.encontrados,
      preciosActualizados: c.renglones.filter((r) => r.listaPrecioId !== null).length,
      cambioId: guardado && Number(guardado.id),
      superposiciones,
      advertencias: c.advertencias,
    };
  }, OPCIONES_TRANSACCION);
}

export interface CambioProgramado {
  motivo: null;
  cambioId: number;
  numero: number;
  /** "AAAA-MM-DD" */
  vigenteDesde: string;
  articulos: number;
  omitidos: number;
  renglones: number;
  superposiciones: Superposiciones;
  advertencias: string[];
  /** Cómo quedó el aviso a los clientes; `null` si no se pidió. */
  aviso: ResultadoAviso | null;
}

/**
 * Guarda el cambio con los precios ya calculados; no toca ninguno de hoy (PD8, R1). Con `aviso`, el
 * comunicado se guarda en la misma transacción y sale después: si el envío falla, el cambio queda (PD9).
 */
export async function programarCambio(
  ctx: ContextoCambio,
  input: ActualizarPreciosMasivoInput & { vigenteDesde: string },
): Promise<CambioProgramado | SinCambio> {
  const tenantId = BigInt(ctx.tenantId);
  validarVigencia(input.vigenteDesde, new Date());
  await validarLista(tenantId, reglaDe(input));

  type Guardado = Omit<CambioProgramado, "aviso"> & { aviso: AvisoGuardado | null };
  const guardado = await prisma.$transaction(async (tx): Promise<Guardado | SinCambio> => {
    await configurarTimeoutLocks(tx);
    const c = await calcular(tx, tenantId, input);
    if (c.encontrados === 0) return { motivo: "SIN_ARTICULOS" };
    if (c.conCambio.length === 0) {
      return {
        motivo: c.renglones.length === 0 ? "SIN_PRECIOS" : "SIN_DIFERENCIAS",
        detalles: c.advertencias,
      };
    }

    const superposiciones = await buscarSuperposiciones(tx, tenantId, c.conCambio);
    // Orden de locks: primero comunicados y al final la fila del comercio (`tomarNumero`)
    const aviso = input.aviso
      ? await crearAviso(tx, {
          tenantId,
          usuarioId: BigInt(ctx.usuarioId),
          vigenteDesde: input.vigenteDesde,
          renglones: c.conCambio,
          audiencia: input.aviso,
        })
      : null;
    const { id, numero, articulos } = await guardarCambio(tx, {
      tenantId,
      usuarioId: BigInt(ctx.usuarioId),
      fecha: input.vigenteDesde,
      descripcion: input.descripcion ?? null,
      regla: c.regla,
      renglones: c.conCambio,
      comunicadoId: aviso?.comunicadoId,
    });

    return {
      motivo: null,
      cambioId: Number(id),
      numero,
      vigenteDesde: input.vigenteDesde,
      articulos,
      omitidos: c.omitidos,
      renglones: c.conCambio.length,
      superposiciones,
      advertencias: c.advertencias,
      aviso,
    };
  }, OPCIONES_TRANSACCION);
  if (guardado.motivo !== null) return guardado;
  return { ...guardado, aviso: await completarAviso(tenantId, guardado.aviso) };
}

export interface VistaPreviaCambio {
  /** Artículos a los que les cambia algún precio. */
  articulos: number;
  /** Artículos elegidos a los que no se les puede calcular ningún precio. */
  omitidos: number;
  /** Precios que cambian, contando el costo. */
  renglones: number;
  superposiciones: Superposiciones;
  /** `null` si quien pregunta no puede avisar. */
  aviso: VistaPreviaAviso | null;
}

/** Qué pasaría con el mismo pedido, sin guardar nada (PD7). */
export async function vistaPreviaCambio(
  tenantId: number | bigint,
  input: ActualizarPreciosMasivoInput,
  { conAviso = false }: { conAviso?: boolean } = {},
): Promise<VistaPreviaCambio> {
  const tenant = BigInt(tenantId);
  if (input.vigenteDesde) validarVigencia(input.vigenteDesde, new Date());
  await validarLista(tenant, reglaDe(input));
  const { regla, conCambio, omitidos } = await calcular(prisma, tenant, input);
  const [superposiciones, aviso] = await Promise.all([
    buscarSuperposiciones(prisma, tenant, conCambio),
    conAviso
      ? vistaPreviaAviso(prisma, {
          tenantId: tenant,
          regla,
          renglones: conCambio,
          audiencia: input.aviso,
        })
      : null,
  ]);
  return {
    articulos: contarArticulos(conCambio),
    omitidos,
    renglones: conCambio.length,
    superposiciones,
    aviso,
  };
}

/* ------------------------- Cancelar y aplicar ahora ------------------------ */

/**
 * Bloquea la fila del cambio, la misma que toma cada lote al aplicarse, y exige que siga programado.
 * Su aviso, si todavía no salió, vuelve a borrador: ya no diría la verdad. El enviado no se toca (Q9).
 */
async function bloquearProgramado(tx: Tx, tenantId: bigint, cambioId: bigint) {
  await configurarTimeoutLocks(tx);
  const previo = await tx.cambioPrecio.findFirst({
    where: { Id: cambioId, TenantId: tenantId },
    select: { ComunicadoId: true },
  });
  const comunicadoId = previo?.ComunicadoId ?? null;
  // Antes que la fila del cambio, como al programar
  if (comunicadoId !== null) await bloquearComunicados(tx, tenantId);
  const [cambio] = await tx.$queryRaw<
    { Estado: EstadoCambioPrecio; FechaInicioAplicacion: Date | null }[]
  >`
    SELECT "Estado"::text AS "Estado", "FechaInicioAplicacion" FROM "CambioPrecio"
    WHERE "Id" = ${cambioId} AND "TenantId" = ${tenantId}
    FOR UPDATE`;
  if (!cambio) throw createError.notFound(MENSAJE_NO_ENCONTRADO);
  if (cambio.Estado !== "PROGRAMADO") {
    throw createError.conflict(
      cambio.Estado === "APLICADO"
        ? "El cambio de precios ya se aplicó"
        : "El cambio de precios está cancelado",
    );
  }
  if (comunicadoId !== null) {
    await devolverABorradorEnTx(tx, { Id: comunicadoId, TenantId: tenantId });
  }
  return cambio;
}

/** Solo antes de que se aplique el primer lote (D4, C7). */
export async function cancelarCambio(
  tenantId: number | bigint,
  cambioId: number | bigint,
): Promise<{ id: number; estado: "CANCELADO" }> {
  const [tenant, id] = [BigInt(tenantId), BigInt(cambioId)];
  await prisma.$transaction(async (tx) => {
    const { FechaInicioAplicacion } = await bloquearProgramado(tx, tenant, id);
    if (FechaInicioAplicacion) {
      throw createError.conflict("El cambio de precios ya se empezó a aplicar y no se puede cancelar");
    }
    await tx.cambioPrecio.updateMany({
      where: { Id: id, TenantId: tenant },
      data: { Estado: "CANCELADO", FechaCancelacion: new Date() },
    });
  }, OPCIONES_ESTADO);
  return { id: Number(id), estado: "CANCELADO" };
}

export interface CambioAdelantado {
  id: number;
  /** INCOMPLETO: no alcanzó el tiempo; lo termina la tarea diaria. */
  estado: "APLICADO" | "INCOMPLETO";
  articulosActualizados: number;
  habiaCambiado: number;
  omitidos: number;
}

/** Aplica uno programado. Queda con fecha de hoy: si se corta, lo termina la tarea diaria (C7). */
export async function adelantarCambio(
  tenantId: number | bigint,
  cambioId: number | bigint,
): Promise<CambioAdelantado> {
  const [tenant, id] = [BigInt(tenantId), BigInt(cambioId)];
  const ahora = new Date();
  await prisma.$transaction(async (tx) => {
    await bloquearProgramado(tx, tenant, id);
    await tx.cambioPrecio.updateMany({
      where: { Id: id, TenantId: tenant },
      data: { VigenteDesde: fechaStringADb(fechaArgentina(ahora)) },
    });
  }, OPCIONES_ESTADO);
  const r = await aplicarCambio({
    tenantId: tenant,
    cambioId: id,
    hasta: new Date(ahora.getTime() + PRESUPUESTO_APLICAR_MS),
  });
  return {
    id: Number(id),
    estado: r.estado,
    articulosActualizados: r.articulosActualizados,
    habiaCambiado: r.habiaCambiado,
    omitidos: r.omitidos,
  };
}

/* -------------------------------- Historial ------------------------------- */

const SELECT_CAMBIO = {
  Id: true,
  Numero: true,
  VigenteDesde: true,
  Descripcion: true,
  Regla: true,
  Estado: true,
  CantidadArticulos: true,
  Omitidos: true,
  HabiaCambiado: true,
  FechaInicioAplicacion: true,
  FechaAplicacion: true,
  FechaCancelacion: true,
  FechaCreacion: true,
  Comunicado: { select: { Estado: true } },
  UsuarioId: true,
} as const satisfies Prisma.CambioPrecioSelect;

type FilaCambio = Prisma.CambioPrecioGetPayload<{ select: typeof SELECT_CAMBIO }>;

const COLUMNA_ORDEN = {
  Id: "Id",
  numero: "Numero",
  fecha: "VigenteDesde",
  descripcion: "Descripcion",
  articulos: "CantidadArticulos",
  estado: "Estado",
  fechaCreacion: "FechaCreacion",
} as const satisfies Record<FiltrosCambiosPrecio["sortBy"], keyof FilaCambio>;

/** Un cambio del historial. Los totales cuentan artículos. */
export interface CambioDelHistorial {
  Id: number;
  numero: number;
  /** Vigencia: "AAAA-MM-DD". */
  fecha: string;
  descripcion: string | null;
  /** `listaNombre`: solo con `lista_especifica`; `null` si la lista ya no existe. */
  regla: ReglaCambioPrecio & { listaNombre: string | null };
  estado: EstadoCambioPrecio;
  /** Programado con algún lote ya aplicado: no se puede cancelar. */
  enCurso: boolean;
  articulos: number;
  omitidos: number;
  habiaCambiado: number;
  usuario: string | null;
  /** El aviso a los clientes salió (solo proveedor). */
  avisado: boolean;
  fechaCreacion: Date;
  fechaAplicacion: Date | null;
  fechaCancelacion: Date | null;
}

async function armarCambios(TenantId: bigint, filas: FilaCambio[]): Promise<CambioDelHistorial[]> {
  const reglas = filas.map((f) => f.Regla as unknown as ReglaCambioPrecio);
  const listaIds = [
    ...new Set(reglas.flatMap((r) => (r.listaPrecioId == null ? [] : [r.listaPrecioId]))),
  ];
  const usuarioIds = [...new Set(filas.map((f) => f.UsuarioId))];
  const [listas, usuarios] = await Promise.all([
    listaIds.length === 0
      ? []
      : prisma.listaPrecio.findMany({
          where: { Id: { in: listaIds.map((id) => BigInt(id)) }, TenantId },
          select: { Id: true, Nombre: true },
        }),
    usuarioIds.length === 0
      ? []
      : prisma.usuario.findMany({
          where: { Id: { in: usuarioIds }, TenantId },
          select: {
            Id: true,
            Nombre: true,
            Persona_Empleado: {
              select: { Persona: { select: { Nombre: true, Apellido: true } } },
            },
          },
        }),
  ]);
  const nombreLista = new Map(listas.map((l) => [Number(l.Id), l.Nombre]));
  const usuarioPorId = new Map(usuarios.map((u) => [u.Id, u]));

  return filas.map((f, i) => ({
    Id: Number(f.Id),
    numero: f.Numero,
    fecha: fechaDbAString(f.VigenteDesde),
    descripcion: f.Descripcion,
    regla: {
      ...reglas[i],
      listaNombre: nombreLista.get(reglas[i].listaPrecioId ?? 0) ?? null,
    },
    estado: f.Estado,
    enCurso: f.Estado === "PROGRAMADO" && f.FechaInicioAplicacion !== null,
    articulos: f.CantidadArticulos,
    omitidos: f.Omitidos,
    habiaCambiado: f.HabiaCambiado,
    usuario: nombreDeUsuario(usuarioPorId.get(f.UsuarioId)),
    avisado: f.Comunicado?.Estado === "ENVIADO",
    fechaCreacion: f.FechaCreacion,
    fechaAplicacion: f.FechaAplicacion,
    fechaCancelacion: f.FechaCancelacion,
  }));
}

/** Listado paginado. `q` busca en la descripción o por número. */
export async function listarCambios(
  p: FiltrosCambiosPrecio & {
    tenantId: number | bigint;
    q?: string;
    skip?: number;
    limit?: number;
  },
): Promise<{ data: CambioDelHistorial[]; total: number }> {
  const TenantId = BigInt(p.tenantId);
  const where: Prisma.CambioPrecioWhereInput = {
    TenantId,
    ...(p.estado && { Estado: p.estado }),
    ...(p.q && {
      OR: [
        { Descripcion: { contains: p.q, mode: "insensitive" } },
        ...(/^\d{1,9}$/.test(p.q) ? [{ Numero: Number(p.q) }] : []),
      ],
    }),
  };
  const [total, filas] = await Promise.all([
    prisma.cambioPrecio.count({ where }),
    prisma.cambioPrecio.findMany({
      where,
      // El Id desempata, así ninguno se repite ni se pierde entre páginas
      orderBy: [{ [COLUMNA_ORDEN[p.sortBy]]: p.sortOrder }, { Id: "desc" }],
      skip: p.skip,
      take: p.limit,
      select: SELECT_CAMBIO,
    }),
  ]);
  return { data: await armarCambios(TenantId, filas), total };
}

export interface RenglonDelHistorial {
  Id: number;
  articuloId: number;
  codigo: number;
  descripcion: string;
  listaPrecioId: number | null;
  /** Nombre de la lista, o "Costo". */
  lista: string;
  precioAnterior: number;
  precioNuevo: number;
  /** % de ganancia; `null` en el costo. */
  porcentajeNuevo: number | null;
  /** `null` = todavía sin aplicar. */
  resultado: ResultadoCambioPrecio | null;
}

/** Un cambio con una página de su detalle, por descripción de artículo. */
export async function detalleCambio(p: {
  tenantId: number | bigint;
  cambioId: number | bigint;
  resultado?: ResultadoCambioPrecio;
  skip?: number;
  limit?: number;
}): Promise<{ cambio: CambioDelHistorial; data: RenglonDelHistorial[]; total: number }> {
  const TenantId = BigInt(p.tenantId);
  const CambioId = BigInt(p.cambioId);
  const fila = await prisma.cambioPrecio.findFirst({
    where: { Id: CambioId, TenantId },
    select: SELECT_CAMBIO,
  });
  if (!fila) throw createError.notFound(MENSAJE_NO_ENCONTRADO);

  const where: Prisma.CambioPrecioDetalleWhereInput = {
    CambioId,
    TenantId,
    ...(p.resultado && { Resultado: p.resultado }),
  };
  const [[cambio], total, renglones] = await Promise.all([
    armarCambios(TenantId, [fila]),
    prisma.cambioPrecioDetalle.count({ where }),
    prisma.cambioPrecioDetalle.findMany({
      where,
      orderBy: [{ Articulo: { Descripcion: "asc" } }, { ArticuloId: "asc" }, { Id: "asc" }],
      skip: p.skip,
      take: p.limit,
      select: {
        Id: true,
        ArticuloId: true,
        ListaPrecioId: true,
        PrecioAnterior: true,
        PrecioNuevo: true,
        PorcentajeNuevo: true,
        Resultado: true,
        Articulo: { select: { Codigo: true, Descripcion: true } },
        ListaPrecio: { select: { Nombre: true } },
      },
    }),
  ]);
  return {
    cambio,
    total,
    data: renglones.map((r) => ({
      Id: Number(r.Id),
      articuloId: Number(r.ArticuloId),
      codigo: r.Articulo.Codigo,
      descripcion: r.Articulo.Descripcion,
      listaPrecioId: r.ListaPrecioId === null ? null : Number(r.ListaPrecioId),
      lista: r.ListaPrecio?.Nombre ?? "Costo",
      precioAnterior: Number(r.PrecioAnterior),
      precioNuevo: Number(r.PrecioNuevo),
      porcentajeNuevo: r.PorcentajeNuevo === null ? null : Number(r.PorcentajeNuevo),
      resultado: r.Resultado,
    })),
  };
}
