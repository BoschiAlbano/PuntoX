/**
 * Comunicados del proveedor antes de salir: borrador, programación y lectura
 * (SPEC-PROV-012: D5, D6, D8, PD11, PD12). El envío y el retiro están en `envio.ts`.
 *
 * Todo filtra por `TenantId`: un comunicado ajeno es un 404 y un id ajeno en el contenido, un 400.
 */
import prisma from "@/DB/prisma";
import type {
  AudienciaComunicado,
  EstadoComunicado,
  Prisma,
} from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  fechaArgentina,
  fechaDbAString,
  fechaStringADb,
  rangoDiaArgentina,
  sumarDias,
} from "@/lib/utils/rangoFechas";
import type { BorradorComunicadoInput } from "@/lib/validations/comunicados.schema";
import { bloquearComunicados } from "./envio";
import { borrarImagenComunicado, esImagenDelProveedor, urlImagenComunicado } from "./imagen";
import { cupoDelDia, mensajeSinCupo } from "./limite";
import { metricasDeComunicados } from "./metricas";

/** Hasta cuántos días para adelante se puede programar (D6). */
export const DIAS_MAX_PROGRAMAR = 90;

type Tx = Prisma.TransactionClient;
type Ids = { proveedorTenantId: bigint; comunicadoId: bigint };

/* ------------------------------ Validaciones ------------------------------ */

/** Zonas y listas del proveedor, o localidades que existan. 400 si falta alguna. */
export async function validarRefsAudiencia(
  db: Pick<Tx, "localidad" | "zonaReparto" | "listaPrecio">,
  p: { proveedorTenantId: bigint; audiencia: AudienciaComunicado; refIds: bigint[] }
): Promise<void> {
  const { proveedorTenantId: TenantId, audiencia, refIds } = p;
  const activas = { Id: { in: refIds }, EstaEliminado: false };
  let encontradas = 0;
  let mensaje = "";
  if (audiencia === "LOCALIDADES") {
    encontradas = await db.localidad.count({ where: activas });
    mensaje = "Alguna de las localidades elegidas no existe";
  } else if (audiencia === "ZONAS") {
    encontradas = await db.zonaReparto.count({ where: { ...activas, TenantId } });
    mensaje = "Alguna de las zonas elegidas no existe";
  } else if (audiencia === "LISTA_PRECIO") {
    encontradas = await db.listaPrecio.count({ where: { ...activas, TenantId } });
    mensaje = "Alguna de las listas de precios elegidas no existe";
  } else {
    return;
  }
  if (encontradas !== refIds.length) throw createError.validation(mensaje);
}

/** Controla las referencias del contenido y lo pasa a columnas. */
async function datosDelBorrador(
  db: Tx,
  proveedorTenantId: bigint,
  d: BorradorComunicadoInput
) {
  if (d.imagenPath !== null && !esImagenDelProveedor(d.imagenPath, proveedorTenantId)) {
    throw createError.validation("La imagen no es válida. Volvé a subirla");
  }
  const ArticuloIds = d.articuloIds.map(BigInt);
  if (ArticuloIds.length > 0) {
    const publicados = await db.publicacionArticulo.count({
      where: {
        TenantId: proveedorTenantId,
        ArticuloId: { in: ArticuloIds },
        EstaEliminado: false,
        Visibilidad: { not: "PAUSADA" },
        Articulo: { EstaEliminado: false },
      },
    });
    if (publicados !== ArticuloIds.length) {
      throw createError.validation("Alguno de los artículos elegidos no está publicado");
    }
  }
  const AudienciaRefIds = d.audienciaRefIds.map(BigInt);
  await validarRefsAudiencia(db, {
    proveedorTenantId,
    audiencia: d.audiencia,
    refIds: AudienciaRefIds,
  });
  return {
    Tipo: d.tipo,
    Titulo: d.titulo,
    Mensaje: d.mensaje,
    ImagenPath: d.imagenPath,
    ArticuloIds,
    Audiencia: d.audiencia,
    AudienciaRefIds,
  };
}

/* ------------------------------- Escritura ------------------------------- */

/** Los automáticos solo se pueden retirar. 404 si no es del proveedor. */
export async function exigirManual({ proveedorTenantId, comunicadoId }: Ids): Promise<void> {
  const c = await prisma.comunicadoProveedor.findFirst({
    where: { Id: comunicadoId, TenantId: proveedorTenantId },
    select: { Automatico: true },
  });
  if (!c) throw createError.notFound("Comunicado no encontrado");
  if (c.Automatico) throw createError.conflict("Un comunicado automático solo se puede retirar");
}

/**
 * Corre `fn` con el lock del proveedor sobre un comunicado manual que esté en uno de los
 * estados indicados. `fn` tiene que escribir con el `where` que recibe y devolver cuántos cambió.
 */
async function cambiar(
  { proveedorTenantId, comunicadoId }: Ids,
  permitidos: EstadoComunicado[],
  mensajeEstado: string,
  fn: (
    tx: Tx,
    where: { Id: bigint; TenantId: bigint; Estado: EstadoComunicado; Automatico: false }
  ) => Promise<{ count: number }>
): Promise<{ estado: EstadoComunicado; imagenPath: string | null }> {
  return prisma.$transaction(
    async (tx) => {
      await bloquearComunicados(tx, proveedorTenantId);
      const c = await tx.comunicadoProveedor.findFirst({
        where: { Id: comunicadoId, TenantId: proveedorTenantId },
        select: { Estado: true, Automatico: true, ImagenPath: true },
      });
      if (!c) throw createError.notFound("Comunicado no encontrado");
      if (c.Automatico) throw createError.conflict("Un comunicado automático solo se puede retirar");
      if (!permitidos.includes(c.Estado)) throw createError.conflict(mensajeEstado);
      const { count } = await fn(tx, {
        Id: comunicadoId,
        TenantId: proveedorTenantId,
        Estado: c.Estado,
        Automatico: false,
      });
      if (count === 0) {
        throw createError.conflict("El comunicado cambió de estado. Actualizá la pantalla");
      }
      return { estado: c.Estado, imagenPath: c.ImagenPath };
    },
    { timeout: 30_000, maxWait: 10_000 }
  );
}

/** Borra una imagen que ya no se usa. Va después de confirmar en la base y nunca lanza. */
async function limpiarImagen(proveedorTenantId: bigint, path: string | null): Promise<void> {
  if (!path) return;
  try {
    const enUso = await prisma.comunicadoProveedor.count({
      where: { TenantId: proveedorTenantId, ImagenPath: path },
    });
    if (enUso === 0) await borrarImagenComunicado(path);
  } catch (error) {
    console.error("[comunicados] No se pudo revisar una imagen sin uso", error);
  }
}

export async function crearBorrador(p: {
  proveedorTenantId: bigint;
  usuarioId: bigint;
  datos: BorradorComunicadoInput;
}): Promise<{ id: number; estado: EstadoComunicado }> {
  const data = await datosDelBorrador(prisma, p.proveedorTenantId, p.datos);
  const creado = await prisma.comunicadoProveedor.create({
    data: { ...data, TenantId: p.proveedorTenantId, UsuarioCreadorId: p.usuarioId },
    select: { Id: true, Estado: true },
  });
  return { id: Number(creado.Id), estado: creado.Estado };
}

/** Reemplaza el contenido de un borrador o de un programado, que sigue programado. */
export async function editarComunicado(
  ids: Ids,
  datos: BorradorComunicadoInput
): Promise<EstadoComunicado> {
  const antes = await cambiar(
    ids,
    ["BORRADOR", "PROGRAMADO"],
    "Un comunicado enviado no se puede editar",
    async (tx, where) =>
      tx.comunicadoProveedor.updateMany({
        where,
        data: await datosDelBorrador(tx, ids.proveedorTenantId, datos),
      })
  );
  if (antes.imagenPath !== datos.imagenPath) {
    await limpiarImagen(ids.proveedorTenantId, antes.imagenPath);
  }
  return antes.estado;
}

type WhereManual = {
  Id: bigint;
  TenantId: bigint;
  Estado?: EstadoComunicado;
  Automatico?: false;
};

/**
 * Programa para `fecha` si ese día tiene cupo (429 si no), con el lock del proveedor ya tomado.
 * El día lo controla quien llama.
 */
export async function programarEnTx(
  tx: Tx,
  where: WhereManual,
  fecha: string,
  ahora: Date
): Promise<{ count: number }> {
  const cupo = await cupoDelDia(tx, {
    proveedorTenantId: where.TenantId,
    dia: fecha,
    excluirId: where.Id,
  });
  // Sin Retry-After: esperar no libera el cupo de otro día
  if (cupo.quedan <= 0) {
    const dia = fecha === fechaArgentina(ahora) ? "HOY" : "OTRO";
    throw createError.tooManyRequests(mensajeSinCupo(cupo.limite, dia), 0);
  }
  return tx.comunicadoProveedor.updateMany({
    where,
    data: { Estado: "PROGRAMADO", FechaProgramada: fechaStringADb(fecha) },
  });
}

/** Un programado vuelve a borrador; en otro estado no cambia nada. Con el lock ya tomado. */
export function devolverABorradorEnTx(tx: Tx, where: WhereManual): Promise<{ count: number }> {
  return tx.comunicadoProveedor.updateMany({
    where: { ...where, Estado: "PROGRAMADO" },
    data: { Estado: "BORRADOR", FechaProgramada: null },
  });
}

/** Programa o cambia de día (D6): desde mañana y hasta 90 días, con el cupo de ese día (R4). */
export async function programarComunicado(
  ids: Ids,
  fecha: string,
  ahora: Date = new Date()
): Promise<void> {
  const hoy = fechaArgentina(ahora);
  // "AAAA-MM-DD" se compara bien como texto
  if (fecha <= hoy || fecha > sumarDias(hoy, DIAS_MAX_PROGRAMAR)) {
    throw createError.validation(
      `Elegí un día desde mañana y hasta ${DIAS_MAX_PROGRAMAR} días para adelante`
    );
  }
  await cambiar(
    ids,
    ["BORRADOR", "PROGRAMADO"],
    "Un comunicado enviado no se puede programar",
    (tx, where) => programarEnTx(tx, where, fecha, ahora)
  );
}

export async function cancelarProgramado(ids: Ids): Promise<void> {
  await cambiar(
    ids,
    ["PROGRAMADO"],
    "Solo se puede cancelar un comunicado programado",
    devolverABorradorEnTx
  );
}

/** Borrado real, solo de un borrador, con su imagen. */
export async function borrarBorrador(ids: Ids): Promise<void> {
  const { imagenPath } = await cambiar(
    ids,
    ["BORRADOR"],
    "Solo se puede borrar un borrador",
    (tx, where) => tx.comunicadoProveedor.deleteMany({ where })
  );
  await limpiarImagen(ids.proveedorTenantId, imagenPath);
}

/* -------------------------------- Lectura -------------------------------- */

const SELECT_COMUNICADO = {
  Id: true,
  Tipo: true,
  Titulo: true,
  Mensaje: true,
  ImagenPath: true,
  ArticuloIds: true,
  Audiencia: true,
  AudienciaRefIds: true,
  Estado: true,
  FechaProgramada: true,
  FechaEnvio: true,
  Automatico: true,
  Promocion: { select: { Id: true } },
} as const satisfies Prisma.ComunicadoProveedorSelect;

type Fila = Prisma.ComunicadoProveedorGetPayload<{ select: typeof SELECT_COMUNICADO }>;

/** Completa la página entera con pocas consultas: artículos, nombres de la audiencia y métricas. */
async function armarFilas(TenantId: bigint, filas: Fila[]) {
  const unicos = (ids: bigint[]) => [...new Set(ids)];
  const refsDe = (a: AudienciaComunicado) =>
    unicos(filas.filter((f) => f.Audiencia === a).flatMap((f) => f.AudienciaRefIds));
  const articuloIds = unicos(filas.flatMap((f) => f.ArticuloIds));
  const localidadIds = refsDe("LOCALIDADES");
  const zonaIds = refsDe("ZONAS");
  const listaIds = refsDe("LISTA_PRECIO");

  const [articulos, localidades, zonas, listas, metricas] = await Promise.all([
    articuloIds.length
      ? prisma.articulo.findMany({
          where: { Id: { in: articuloIds }, TenantId },
          select: { Id: true, Descripcion: true, Foto: true },
        })
      : [],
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
    metricasDeComunicados(prisma, {
      proveedorTenantId: TenantId,
      ids: filas.filter((f) => f.FechaEnvio !== null).map((f) => f.Id),
    }),
  ]);

  const porArticulo = new Map(articulos.map((a) => [a.Id, a]));
  const nombres: Partial<Record<AudienciaComunicado, Map<bigint, string>>> = {
    LOCALIDADES: new Map(localidades.map((l) => [l.Id, l.Descripcion])),
    ZONAS: new Map(zonas.map((z) => [z.Id, z.Nombre])),
    LISTA_PRECIO: new Map(listas.map((l) => [l.Id, l.Nombre])),
  };

  return filas.map((f) => ({
    id: Number(f.Id),
    tipo: f.Tipo,
    titulo: f.Titulo,
    mensaje: f.Mensaje,
    imagenUrl: f.ImagenPath ? urlImagenComunicado(f.ImagenPath) : null,
    imagenPath: f.ImagenPath,
    articulos: f.ArticuloIds.flatMap((id) => {
      const a = porArticulo.get(id);
      return a ? [{ id: Number(id), descripcion: a.Descripcion, foto: a.Foto }] : [];
    }),
    audiencia: f.Audiencia,
    audienciaRefs: f.AudienciaRefIds.flatMap((id) => {
      const nombre = nombres[f.Audiencia]?.get(id);
      return nombre === undefined ? [] : [{ id: Number(id), nombre }];
    }),
    estado: f.Estado,
    fechaProgramada: f.FechaProgramada ? fechaDbAString(f.FechaProgramada) : null,
    fechaEnvio: f.FechaEnvio,
    automatico: f.Automatico,
    /** Es el aviso de una promoción: les llega solo a clientes (SPEC-PROV-013 D11). */
    dePromocion: !!f.Promocion,
    metricas: metricas.get(String(f.Id)) ?? null,
  }));
}

export type ComunicadoDelProveedor = Awaited<ReturnType<typeof armarFilas>>[number];

/** Cupo de hoy, para "Te quedan 2 hoy". */
export function cupoDeHoy(proveedorTenantId: bigint, ahora: Date = new Date()) {
  return cupoDelDia(prisma, { proveedorTenantId, dia: rangoDiaArgentina(ahora).fecha });
}

export async function listarComunicados(p: {
  proveedorTenantId: bigint;
  q?: string;
  estado?: EstadoComunicado;
  tipo?: Fila["Tipo"];
  skip?: number;
  limit?: number;
}): Promise<{ data: ComunicadoDelProveedor[]; total: number }> {
  const where: Prisma.ComunicadoProveedorWhereInput = {
    TenantId: p.proveedorTenantId,
    ...(p.estado && { Estado: p.estado }),
    ...(p.tipo && { Tipo: p.tipo }),
    ...(p.q && { Titulo: { contains: p.q, mode: "insensitive" } }),
  };
  const [total, filas] = await Promise.all([
    prisma.comunicadoProveedor.count({ where }),
    prisma.comunicadoProveedor.findMany({
      where,
      orderBy: { Id: "desc" },
      skip: p.skip,
      take: p.limit,
      select: SELECT_COMUNICADO,
    }),
  ]);
  return { data: await armarFilas(p.proveedorTenantId, filas), total };
}

export async function leerComunicado({
  proveedorTenantId,
  comunicadoId,
}: Ids): Promise<ComunicadoDelProveedor> {
  const fila = await prisma.comunicadoProveedor.findFirst({
    where: { Id: comunicadoId, TenantId: proveedorTenantId },
    select: SELECT_COMUNICADO,
  });
  if (!fila) throw createError.notFound("Comunicado no encontrado");
  return (await armarFilas(proveedorTenantId, [fila]))[0];
}
