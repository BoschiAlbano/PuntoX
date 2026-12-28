/**
 * Alta, cambios y lectura de las promociones del proveedor (SPEC-PROV-013: D1, D5, D10, PD11).
 *
 * Las escrituras reciben la transacción (`enTransaccion`), así el aviso a los seguidores se
 * confirma junto con la promoción. Orden de locks, siempre el mismo: comunicados del proveedor, fila
 * de la promoción y fila del comunicado. Todo filtra por `TenantId`: una promoción ajena es un 404 y un
 * id ajeno en el contenido, un 400.
 */
import prisma from "@/DB/prisma";
import type { AudienciaComunicado, Prisma } from "../../../prisma/generated/prisma";
import { comoAviso, SELECT_AVISO, type AvisoGuardado } from "@/lib/comunicados/aviso";
import { devolverABorradorEnTx, validarRefsAudiencia } from "@/lib/comunicados/comunicados";
import { bloquearComunicados } from "@/lib/comunicados/envio";
import { createError } from "@/lib/errors/types";
import { listaParaCliente } from "@/lib/marketplace/publicacion";
import { estadoPromocion, type EstadoPromocion } from "@/lib/marketplace/promociones";
import { milesimas } from "@/lib/stock/cantidad";
import { fechaArgentina, fechaDbAString, fechaStringADb, sumarDias } from "@/lib/utils/rangoFechas";
import type { PromocionInput, SuperposicionesInput } from "@/lib/validations/promociones.schema";
import { sincronizarAviso, type PromocionAvisada } from "./aviso";
import { resultadosDePromociones } from "./resultados";

/** Hasta cuántos días para adelante puede empezar (D1). */
export const DIAS_MAX_INICIO = 90;

type Tx = Prisma.TransactionClient;
type Ids = { proveedorTenantId: bigint; promocionId: bigint };

/** Cómo quedó la promoción después de un cambio. */
export interface PromocionGuardada {
  id: bigint;
  estado: EstadoPromocion;
  /** Para `completarAviso()`, después de confirmar. */
  aviso: AvisoGuardado | null;
}

/** Transacción para crear o cambiar promociones. Toma primero el lock de comunicados del proveedor. */
export function enTransaccion<T>(
  proveedorTenantId: bigint,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await bloquearComunicados(tx, proveedorTenantId);
      return fn(tx);
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/* ------------------------------- Escritura ------------------------------- */

const SELECT_ESTADO = {
  Id: true,
  FechaDesde: true,
  FechaHasta: true,
  EstaActiva: true,
  TopeUnidadesTotal: true,
  UnidadesUsadas: true,
  ComunicadoId: true,
} as const satisfies Prisma.PromocionProveedorSelect;

type FilaEstado = Prisma.PromocionProveedorGetPayload<{ select: typeof SELECT_ESTADO }>;

function estadoDe(f: Omit<FilaEstado, "Id" | "ComunicadoId">, ahora: Date): EstadoPromocion {
  return estadoPromocion(
    {
      fechaDesde: f.FechaDesde,
      fechaHasta: f.FechaHasta,
      estaActiva: f.EstaActiva,
      topeUnidadesTotal: f.TopeUnidadesTotal,
      unidadesUsadas: f.UnidadesUsadas,
    },
    ahora,
  );
}

/** Pone al día el aviso de la fila recién guardada. */
async function conAviso(
  tx: Tx,
  fila: FilaEstado,
  p: {
    proveedorTenantId: bigint;
    usuarioId?: bigint;
    antes: PromocionAvisada;
    despues: PromocionAvisada;
    avisarEl?: string | null;
  },
  ahora: Date,
): Promise<PromocionGuardada> {
  const estado = estadoDe(fila, ahora);
  const aviso = await sincronizarAviso(
    tx,
    { ...p, promocionId: fila.Id, comunicadoId: fila.ComunicadoId, estado },
    ahora,
  );
  return { id: fila.Id, estado, aviso };
}

/** Controla el inicio, los artículos y la audiencia, y lo pasa a columnas. */
async function datosDePromocion(tx: Tx, TenantId: bigint, d: PromocionInput, ahora: Date) {
  const hoy = fechaArgentina(ahora);
  if (d.fechaDesde < hoy || d.fechaDesde > sumarDias(hoy, DIAS_MAX_INICIO)) {
    throw createError.validation(
      `La promoción tiene que empezar entre hoy y ${DIAS_MAX_INICIO} días para adelante`,
    );
  }
  const articulos = d.articulos.map((a) => ({
    TenantId,
    ArticuloId: BigInt(a.articuloId),
    PrecioEspecial: a.precioEspecial,
  }));
  const publicados = await tx.publicacionArticulo.count({
    where: {
      TenantId,
      ArticuloId: { in: articulos.map((a) => a.ArticuloId) },
      EstaEliminado: false,
      Visibilidad: { not: "PAUSADA" },
      Articulo: { EstaEliminado: false },
    },
  });
  if (publicados !== articulos.length) {
    throw createError.validation("Alguno de los artículos elegidos no está publicado");
  }
  const AudienciaRefIds = d.audienciaRefIds.map(BigInt);
  await validarRefsAudiencia(tx, {
    proveedorTenantId: TenantId,
    audiencia: d.audiencia,
    refIds: AudienciaRefIds,
  });
  return {
    articulos,
    columnas: {
      Nombre: d.nombre,
      Tipo: d.tipo,
      Porcentaje: d.porcentaje,
      FechaDesde: fechaStringADb(d.fechaDesde),
      FechaHasta: fechaStringADb(d.fechaHasta),
      Audiencia: d.audiencia,
      AudienciaRefIds,
      TopeUnidadesPorPedido: d.topePorPedido,
      TopeUnidadesTotal: d.topeTotal,
    },
  };
}

export async function crearPromocion(
  tx: Tx,
  p: { proveedorTenantId: bigint; usuarioId: bigint; datos: PromocionInput },
  ahora: Date = new Date(),
): Promise<PromocionGuardada> {
  const TenantId = p.proveedorTenantId;
  const { articulos, columnas } = await datosDePromocion(tx, TenantId, p.datos, ahora);
  const creada = await tx.promocionProveedor.create({
    data: { ...columnas, TenantId, UsuarioCreadorId: p.usuarioId },
    select: SELECT_ESTADO,
  });
  await tx.promocionProveedorArticulo.createMany({
    data: articulos.map((a) => ({ ...a, PromocionId: creada.Id })),
  });
  const promo = { ...columnas, articuloIds: articulos.map((a) => a.ArticuloId) };
  return conAviso(
    tx,
    creada,
    { ...p, antes: promo, despues: promo, avisarEl: p.datos.avisarEl ?? null },
    ahora,
  );
}

/** Bloquea la fila hasta el fin de la transacción: ningún pedido suma unidades mientras tanto. */
async function bloquearPromocion(tx: Tx, { proveedorTenantId, promocionId }: Ids): Promise<void> {
  const filas = await tx.$queryRaw<{ Id: bigint }[]>`
    SELECT "Id" FROM "PromocionProveedor"
    WHERE "Id" = ${promocionId} AND "TenantId" = ${proveedorTenantId} AND "EstaEliminado" = false
    FOR UPDATE`;
  if (filas.length === 0) throw createError.notFound("Promoción no encontrada");
}

/** La promoción ya bloqueada, para modificarla. 409 si terminó. */
async function leerModificable(tx: Tx, ids: Ids, ahora: Date) {
  await bloquearPromocion(tx, ids);
  const actual = await tx.promocionProveedor.findUniqueOrThrow({
    where: { Id: ids.promocionId, TenantId: ids.proveedorTenantId },
    select: {
      ...SELECT_ESTADO,
      Nombre: true,
      Tipo: true,
      Porcentaje: true,
      Audiencia: true,
      AudienciaRefIds: true,
      // En el orden en que se eligieron: el aviso enlaza los primeros
      Articulos: { select: { ArticuloId: true, PrecioEspecial: true }, orderBy: { Id: "asc" } },
    },
  });
  if (estadoDe(actual, ahora) === "TERMINADA") {
    throw createError.conflict("La promoción ya terminó y no se puede modificar");
  }
  return { actual, empezo: fechaDbAString(actual.FechaDesde) <= fechaArgentina(ahora) };
}

type Actual = Awaited<ReturnType<typeof leerModificable>>["actual"];

const avisada = (a: Actual): PromocionAvisada => ({
  ...a,
  articuloIds: a.Articulos.map((x) => x.ArticuloId),
});

/** Indica si cambia algo que solo se puede tocar antes de que empiece (D10). */
function cambiaLoFijo(actual: Actual, d: PromocionInput): boolean {
  const importe = (v: unknown) => (v === null ? null : Number(v));
  // Ni los ids ni los artículos se repiten: alcanza con el mismo largo y que estén todos
  const iguales = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  return (
    actual.Nombre !== d.nombre ||
    actual.Tipo !== d.tipo ||
    importe(actual.Porcentaje) !== d.porcentaje ||
    fechaDbAString(actual.FechaDesde) !== d.fechaDesde ||
    actual.Audiencia !== d.audiencia ||
    !iguales(actual.AudienciaRefIds.map(String), d.audienciaRefIds) ||
    !iguales(
      actual.Articulos.map((a) => `${a.ArticuloId}:${importe(a.PrecioEspecial)}`),
      d.articulos.map((a) => `${a.articuloId}:${a.precioEspecial}`),
    )
  );
}

/** Actualiza la fila bloqueada. `UnidadesUsadas` no se escribe nunca desde acá (R6). */
function guardar(
  tx: Tx,
  ids: Ids,
  data: Omit<Prisma.PromocionProveedorUncheckedUpdateInput, "UnidadesUsadas">,
): Promise<FilaEstado> {
  return tx.promocionProveedor.update({
    where: { Id: ids.promocionId, TenantId: ids.proveedorTenantId },
    data,
    select: SELECT_ESTADO,
  });
}

/** Antes de empezar cambia todo; ya empezada, solo el último día y los topes (D10). */
export async function editarPromocion(
  tx: Tx,
  ids: Ids & { usuarioId: bigint },
  datos: PromocionInput,
  ahora: Date = new Date(),
): Promise<PromocionGuardada> {
  const { actual, empezo } = await leerModificable(tx, ids, ahora);
  if (datos.topeTotal !== null && milesimas(datos.topeTotal) < milesimas(Number(actual.UnidadesUsadas))) {
    throw createError.conflict(
      `El tope total no puede ser menor que las ${Number(actual.UnidadesUsadas)} unidades ya usadas`,
    );
  }

  const { proveedorTenantId, usuarioId } = ids;
  const antes = avisada(actual);
  const aviso = { proveedorTenantId, usuarioId, antes, avisarEl: datos.avisarEl };

  if (empezo) {
    if (cambiaLoFijo(actual, datos)) {
      throw createError.conflict(
        "La promoción ya empezó: solo podés cambiar el último día y los topes, o pausarla",
      );
    }
    if (datos.fechaHasta < fechaArgentina(ahora)) {
      throw createError.validation("El último día no puede ser anterior a hoy");
    }
    const FechaHasta = fechaStringADb(datos.fechaHasta);
    const fila = await guardar(tx, ids, {
      FechaHasta,
      TopeUnidadesPorPedido: datos.topePorPedido,
      TopeUnidadesTotal: datos.topeTotal,
    });
    return conAviso(tx, fila, { ...aviso, despues: { ...antes, FechaHasta } }, ahora);
  }

  const { articulos, columnas } = await datosDePromocion(tx, ids.proveedorTenantId, datos, ahora);
  const PromocionId = ids.promocionId;
  await tx.promocionProveedorArticulo.deleteMany({
    where: { PromocionId, TenantId: ids.proveedorTenantId },
  });
  await tx.promocionProveedorArticulo.createMany({
    data: articulos.map((a) => ({ ...a, PromocionId })),
  });
  const fila = await guardar(tx, ids, columnas);
  const despues = { ...columnas, articuloIds: articulos.map((a) => a.ArticuloId) };
  return conAviso(tx, fila, { ...aviso, despues }, ahora);
}

/**
 * Pausar corta en el momento; "terminar hoy" la deja vigente hasta las 23:59 (corrección 8). Las dos
 * devuelven a borrador el aviso que no salió (corrección 7); reanudar no lo vuelve a programar.
 */
export async function cambiarPromocion(
  tx: Tx,
  ids: Ids,
  accion: "PAUSAR" | "REANUDAR" | "TERMINAR",
  ahora: Date = new Date(),
): Promise<PromocionGuardada> {
  const { actual, empezo } = await leerModificable(tx, ids, ahora);
  const antes = avisada(actual);
  const aviso = { proveedorTenantId: ids.proveedorTenantId, antes, despues: antes };
  if (accion !== "TERMINAR") {
    const reanudar = accion === "REANUDAR";
    const fila = await guardar(tx, ids, { EstaActiva: reanudar });
    return conAviso(tx, fila, { ...aviso, avisarEl: reanudar ? undefined : null }, ahora);
  }
  if (!empezo) {
    throw createError.conflict("La promoción todavía no empezó: podés pausarla o borrarla");
  }
  const FechaHasta = fechaStringADb(fechaArgentina(ahora));
  const fila = await guardar(tx, ids, { FechaHasta });
  return conAviso(tx, fila, { ...aviso, despues: { ...antes, FechaHasta }, avisarEl: null }, ahora);
}

/**
 * Baja lógica, solo sin pedidos (D10). También vale para una terminada que nadie usó. El aviso que no
 * salió vuelve a borrador.
 */
export async function borrarPromocion(tx: Tx, ids: Ids): Promise<void> {
  await bloquearPromocion(tx, ids);
  const renglones = await tx.detallePedidoB2B.count({ where: { PromocionId: ids.promocionId } });
  if (renglones > 0) {
    throw createError.conflict(
      "La promoción ya tiene pedidos y no se puede borrar. Podés pausarla o terminarla",
    );
  }
  const { ComunicadoId } = await guardar(tx, ids, { EstaEliminado: true });
  if (ComunicadoId !== null) {
    await devolverABorradorEnTx(tx, { Id: ComunicadoId, TenantId: ids.proveedorTenantId });
  }
}

/* -------------------------------- Lectura -------------------------------- */

const SELECT_PROMOCION = {
  ...SELECT_ESTADO,
  Nombre: true,
  Tipo: true,
  Porcentaje: true,
  Audiencia: true,
  AudienciaRefIds: true,
  TopeUnidadesPorPedido: true,
  FechaCreacion: true,
  Comunicado: { select: SELECT_AVISO },
  Articulos: {
    select: {
      ArticuloId: true,
      PrecioEspecial: true,
      Articulo: { select: { Descripcion: true, Foto: true } },
    },
    orderBy: { Id: "asc" },
  },
} as const satisfies Prisma.PromocionProveedorSelect;

type Fila = Prisma.PromocionProveedorGetPayload<{ select: typeof SELECT_PROMOCION }>;

/** Lo de arriba más lo que muestra el formulario de cada artículo: precio de lista y publicación. */
const selectDetalle = (TenantId: bigint) =>
  ({
    ...SELECT_PROMOCION,
    Tenant: {
      select: {
        ListasPrecios: {
          where: { EstaEliminado: false },
          select: { Id: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
        },
      },
    },
    Articulos: {
      ...SELECT_PROMOCION.Articulos,
      select: {
        ...SELECT_PROMOCION.Articulos.select,
        Articulo: {
          select: {
            Descripcion: true,
            Foto: true,
            EstaEliminado: true,
            Publicacion: {
              select: { TenantId: true, EstaEliminado: true, Visibilidad: true, NombreUnidadVenta: true },
            },
            Precios: {
              where: { TenantId, ListaPrecio: { TenantId, EstaEliminado: false } },
              select: { ListaPrecioId: true, PrecioFinal: true },
            },
          },
        },
      },
    },
  }) satisfies Prisma.PromocionProveedorSelect;

/** Nombres de las localidades, zonas y listas de toda la página, por audiencia e id. */
async function nombresDeAudiencia(TenantId: bigint, filas: Fila[]) {
  const refsDe = (a: AudienciaComunicado) => [
    ...new Set(filas.filter((f) => f.Audiencia === a).flatMap((f) => f.AudienciaRefIds)),
  ];
  const localidadIds = refsDe("LOCALIDADES");
  const zonaIds = refsDe("ZONAS");
  const listaIds = refsDe("LISTA_PRECIO");
  const [localidades, zonas, listas] = await Promise.all([
    localidadIds.length
      ? prisma.localidad.findMany({
          where: { Id: { in: localidadIds } },
          select: { Id: true, Descripcion: true },
        })
      : [],
    zonaIds.length
      ? prisma.zonaReparto.findMany({
          where: { Id: { in: zonaIds }, TenantId },
          select: { Id: true, Nombre: true },
        })
      : [],
    listaIds.length
      ? prisma.listaPrecio.findMany({
          where: { Id: { in: listaIds }, TenantId },
          select: { Id: true, Nombre: true },
        })
      : [],
  ]);
  return new Map<string, string>([
    ...localidades.map((l) => [`LOCALIDADES:${l.Id}`, l.Descripcion] as const),
    ...zonas.map((z) => [`ZONAS:${z.Id}`, z.Nombre] as const),
    ...listas.map((l) => [`LISTA_PRECIO:${l.Id}`, l.Nombre] as const),
  ]);
}

const numeroONull = (v: unknown) => (v === null ? null : Number(v));

async function armarFilas(TenantId: bigint, filas: Fila[], ahora: Date) {
  const [nombres, resultados] = await Promise.all([
    nombresDeAudiencia(TenantId, filas),
    resultadosDePromociones(prisma, { proveedorTenantId: TenantId, ids: filas.map((f) => f.Id) }),
  ]);
  return filas.map((f) => ({
    /** Con mayúscula: es la clave de fila de `GenericCrud`. */
    Id: Number(f.Id),
    nombre: f.Nombre,
    tipo: f.Tipo,
    porcentaje: numeroONull(f.Porcentaje),
    fechaDesde: fechaDbAString(f.FechaDesde),
    fechaHasta: fechaDbAString(f.FechaHasta),
    estado: estadoDe(f, ahora),
    /** Ya empezó: solo se cambian el último día y los topes. */
    empezada: fechaDbAString(f.FechaDesde) <= fechaArgentina(ahora),
    estaActiva: f.EstaActiva,
    audiencia: f.Audiencia,
    audienciaRefs: f.AudienciaRefIds.map((id) => ({
      id: Number(id),
      nombre: nombres.get(`${f.Audiencia}:${id}`) ?? null,
    })),
    articulos: f.Articulos.map((a) => ({
      id: Number(a.ArticuloId),
      descripcion: a.Articulo.Descripcion,
      foto: a.Articulo.Foto,
      precioEspecial: numeroONull(a.PrecioEspecial),
    })),
    topePorPedido: numeroONull(f.TopeUnidadesPorPedido),
    topeTotal: numeroONull(f.TopeUnidadesTotal),
    comunicadoId: numeroONull(f.ComunicadoId),
    aviso: f.Comunicado && comoAviso(f.Comunicado),
    fechaCreacion: f.FechaCreacion,
    resultados: {
      ...resultados.get(String(f.Id))!,
      unidadesUsadas: Number(f.UnidadesUsadas),
    },
  }));
}

export type PromocionDelProveedor = Awaited<ReturnType<typeof armarFilas>>[number];

/** El estado como filtro de la base, con el mismo orden de prioridad que `estadoPromocion()`. */
function whereEstado(estado: EstadoPromocion, ahora: Date): Prisma.PromocionProveedorWhereInput {
  const hoy = fechaStringADb(fechaArgentina(ahora));
  if (estado === "TERMINADA") return { FechaHasta: { lt: hoy } };
  const sinTerminar = { FechaHasta: { gte: hoy } };
  if (estado === "PAUSADA") return { ...sinTerminar, EstaActiva: false };

  const tope = prisma.promocionProveedor.fields.TopeUnidadesTotal;
  const activa = { ...sinTerminar, EstaActiva: true };
  // Sin tope la comparación da NULL y la fila no entra
  if (estado === "AGOTADA") return { ...activa, UnidadesUsadas: { gte: tope } };
  return {
    ...activa,
    FechaDesde: estado === "PROGRAMADA" ? { gt: hoy } : { lte: hoy },
    OR: [{ TopeUnidadesTotal: null }, { UnidadesUsadas: { lt: tope } }],
  };
}

const COLUMNA_ORDEN = {
  Id: "Id",
  nombre: "Nombre",
  fechaDesde: "FechaDesde",
  fechaHasta: "FechaHasta",
} as const;

export async function listarPromociones(
  p: {
    proveedorTenantId: bigint;
    q?: string;
    estado?: EstadoPromocion;
    sortBy: keyof typeof COLUMNA_ORDEN;
    sortOrder: "asc" | "desc";
    skip?: number;
    limit?: number;
  },
  ahora: Date = new Date(),
): Promise<{ data: PromocionDelProveedor[]; total: number }> {
  const where: Prisma.PromocionProveedorWhereInput = {
    TenantId: p.proveedorTenantId,
    EstaEliminado: false,
    ...(p.q && { Nombre: { contains: p.q, mode: "insensitive" } }),
    ...(p.estado && whereEstado(p.estado, ahora)),
  };
  const [total, filas] = await Promise.all([
    prisma.promocionProveedor.count({ where }),
    prisma.promocionProveedor.findMany({
      where,
      // El Id desempata, así ninguna se repite ni se pierde entre páginas
      orderBy: [{ [COLUMNA_ORDEN[p.sortBy]]: p.sortOrder }, { Id: "desc" }],
      skip: p.skip,
      take: p.limit,
      select: SELECT_PROMOCION,
    }),
  ]);
  return { data: await armarFilas(p.proveedorTenantId, filas, ahora), total };
}

/** Con lo que hace falta para editarla. */
export type PromocionEnDetalle = Omit<PromocionDelProveedor, "articulos"> & {
  /** La lista que ve una tienda sin lista propia, como en Publicaciones; `null` si no hay ninguna. */
  listaPrecio: { id: number; nombre: string } | null;
  articulos: (PromocionDelProveedor["articulos"][number] & {
    /** En `listaPrecio`, por unidad de venta. `null` si no tiene. */
    precioLista: number | null;
    nombreUnidadVenta: string | null;
    /** Con la misma condición que se exige al guardar. */
    publicado: boolean;
  })[];
};

export async function leerPromocion(
  { proveedorTenantId, promocionId }: Ids,
  ahora: Date = new Date(),
): Promise<PromocionEnDetalle> {
  const fila = await prisma.promocionProveedor.findFirst({
    where: { Id: promocionId, TenantId: proveedorTenantId, EstaEliminado: false },
    select: selectDetalle(proveedorTenantId),
  });
  if (!fila) throw createError.notFound("Promoción no encontrada");
  const [promocion] = await armarFilas(proveedorTenantId, [fila], ahora);
  const lista = listaParaCliente({ listaCliente: null, listas: fila.Tenant.ListasPrecios });
  return {
    ...promocion,
    listaPrecio: lista && { id: Number(lista.Id), nombre: lista.Nombre },
    // `armarFilas` conserva el orden de los artículos
    articulos: promocion.articulos.map((a, i) => {
      const { EstaEliminado, Precios, Publicacion } = fila.Articulos[i].Articulo;
      const publicacion = Publicacion?.TenantId === proveedorTenantId ? Publicacion : null;
      const precio = Precios.find((p) => p.ListaPrecioId === lista?.Id);
      return {
        ...a,
        precioLista: precio ? Number(precio.PrecioFinal) : null,
        nombreUnidadVenta: publicacion?.NombreUnidadVenta ?? null,
        publicado:
          !EstaEliminado &&
          publicacion !== null &&
          !publicacion.EstaEliminado &&
          publicacion.Visibilidad !== "PAUSADA",
      };
    }),
  };
}

export interface Superposicion {
  articuloId: number;
  articulo: string;
  promocionId: number;
  nombre: string;
  fechaDesde: string;
  fechaHasta: string;
}

/**
 * Promociones sin terminar que comparten artículo y días, y que le pueden tocar al mismo cliente
 * (D5). Con la misma audiencia, solo si comparten alguna zona, localidad o lista; con audiencias
 * distintas no se puede descartar, así que avisa.
 */
export async function buscarSuperposiciones(
  p: { proveedorTenantId: bigint; datos: SuperposicionesInput },
  ahora: Date = new Date(),
): Promise<Superposicion[]> {
  const { proveedorTenantId: TenantId, datos } = p;
  const articuloIds = datos.articuloIds.map(BigInt);
  const refIds = datos.audienciaRefIds.map(BigInt);
  const [propios] = await Promise.all([
    prisma.articulo.count({ where: { Id: { in: articuloIds }, TenantId } }),
    validarRefsAudiencia(prisma, {
      proveedorTenantId: TenantId,
      audiencia: datos.audiencia,
      refIds,
    }),
  ]);
  if (propios !== articuloIds.length) {
    throw createError.validation("Alguno de los artículos elegidos no existe");
  }

  const hoy = fechaArgentina(ahora);
  const desde = datos.fechaDesde > hoy ? datos.fechaDesde : hoy;
  const promociones = await prisma.promocionProveedor.findMany({
    where: {
      TenantId,
      EstaEliminado: false,
      ...(datos.excluirId && { Id: { not: BigInt(datos.excluirId) } }),
      FechaDesde: { lte: fechaStringADb(datos.fechaHasta) },
      FechaHasta: { gte: fechaStringADb(desde) },
      Articulos: { some: { ArticuloId: { in: articuloIds } } },
      ...(datos.audiencia !== "CLIENTES" && {
        OR: [{ Audiencia: { not: datos.audiencia } }, { AudienciaRefIds: { hasSome: refIds } }],
      }),
    },
    orderBy: [{ FechaDesde: "asc" }, { Id: "asc" }],
    select: {
      Id: true,
      Nombre: true,
      FechaDesde: true,
      FechaHasta: true,
      Articulos: {
        where: { ArticuloId: { in: articuloIds } },
        select: { ArticuloId: true, Articulo: { select: { Descripcion: true } } },
        orderBy: { Id: "asc" },
      },
    },
  });
  return promociones.flatMap((promo) =>
    promo.Articulos.map((a) => ({
      articuloId: Number(a.ArticuloId),
      articulo: a.Articulo.Descripcion,
      promocionId: Number(promo.Id),
      nombre: promo.Nombre,
      fechaDesde: fechaDbAString(promo.FechaDesde),
      fechaHasta: fechaDbAString(promo.FechaHasta),
    })),
  );
}
