/**
 * Panel del superadmin sobre la base común (SPEC-ART-001 D4, D6, D7 y D8; plan PD15).
 *
 * Nada de esto toca los artículos de los comercios: cada uno tiene su copia.
 */
import prisma from "@/DB/prisma";
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";
import type {
  CrearArticuloBase,
  EditarArticuloBase,
  FiltroBase,
  GrupoArticuloBase,
} from "@/lib/validations/articuloBase.schema";
import { codigoCompartible, variantesCodigo } from "./codigo";
import { borrarFotoBase, subirFotoBase } from "./foto";

/** Sin descripción, marca, categoría, IVA o foto (plan §7). */
const INCOMPLETA = {
  OR: [
    { Descripcion: null },
    { Marca: null },
    { CategoriaId: null },
    { IvaPorcentaje: null },
    { ImageUrl: null },
  ],
} satisfies Prisma.ArticuloBaseWhereInput;

/** Las ocultas no hace falta completarlas: no se ofrecen a nadie. */
const DATOS_FALTANTES = {
  ...INCOMPLETA,
  Estado: { not: "OCULTO" },
} satisfies Prisma.ArticuloBaseWhereInput;

const COLUMNAS = {
  Id: true,
  CodigoBarra: true,
  Descripcion: true,
  Marca: true,
  Contenido: true,
  CategoriaId: true,
  IvaPorcentaje: true,
  TipoVenta: true,
  UnidadMedida: true,
  ImageUrl: true,
  Estado: true,
  Fuente: true,
  CreadoPorTenantId: true,
  CreadoPorUserId: true,
  FechaCreacion: true,
  RevisadoEn: true,
  RevisadoPorUserId: true,
  Categoria: { select: { Id: true, Nombre: true, EstaEliminado: true } },
} as const satisfies Prisma.ArticuloBaseSelect;

type Fila = Prisma.ArticuloBaseGetPayload<{ select: typeof COLUMNAS }>;

/**
 * Las entradas viejas cuyo código no cumple D7. El dígito verificador se calcula acá, así que se
 * leen todos los códigos.
 * ponytail: con cientos de miles de entradas convendría guardar el resultado en una columna.
 */
async function idsInvalidos(): Promise<bigint[]> {
  const filas = await prisma.articuloBase.findMany({ select: { Id: true, CodigoBarra: true } });
  return filas.filter((f) => !codigoCompartible(f.CodigoBarra)).map((f) => f.Id);
}

export interface ConsultaPanel {
  q: string;
  filtro?: FiltroBase;
  categoriaId?: bigint;
  skip: number;
  limit: number;
}

async function filas(filasBase: Fila[]) {
  const ids = (valores: (bigint | null)[]) => [...new Set(valores.filter((v) => v !== null))];
  const tenantIds = ids(filasBase.map((f) => f.CreadoPorTenantId));
  const usuarioIds = ids(filasBase.flatMap((f) => [f.CreadoPorUserId, f.RevisadoPorUserId]));
  const [comercios, usuarios] = await Promise.all([
    tenantIds.length
      ? prisma.tenant.findMany({ where: { Id: { in: tenantIds } }, select: { Id: true, Nombre: true } })
      : [],
    usuarioIds.length
      ? prisma.usuario.findMany({ where: { Id: { in: usuarioIds } }, select: { Id: true, Nombre: true } })
      : [],
  ]);
  const nombre = (lista: { Id: bigint; Nombre: string }[], id: bigint | null) =>
    lista.find((x) => x.Id === id)?.Nombre ?? null;

  return filasBase.map((f) => ({
    Id: Number(f.Id),
    CodigoBarra: f.CodigoBarra,
    CodigoValido: codigoCompartible(f.CodigoBarra) !== null,
    Descripcion: f.Descripcion,
    Marca: f.Marca,
    Contenido: f.Contenido,
    Categoria: f.Categoria && {
      Id: Number(f.Categoria.Id),
      Nombre: f.Categoria.Nombre,
      EstaEliminado: f.Categoria.EstaEliminado,
    },
    IvaPorcentaje: f.IvaPorcentaje === null ? null : Number(f.IvaPorcentaje),
    TipoVenta: f.TipoVenta,
    UnidadMedida: f.UnidadMedida,
    ImageUrl: f.ImageUrl,
    Estado: f.Estado,
    Origen: {
      Fuente: f.Fuente,
      Comercio: nombre(comercios, f.CreadoPorTenantId),
      Usuario: nombre(usuarios, f.CreadoPorUserId),
      Fecha: f.FechaCreacion,
    },
    RevisadoEn: f.RevisadoEn,
    RevisadoPor: nombre(usuarios, f.RevisadoPorUserId),
  }));
}

export type EntradaPanel = Awaited<ReturnType<typeof filas>>[number];

/** Lista con filtros, primero las que tienen datos faltantes, y los contadores de toda la base. */
export async function listarPanel({ q, filtro, categoriaId, skip, limit }: ConsultaPanel) {
  const invalidos = await idsInvalidos();
  const porFiltro: Record<FiltroBase, Prisma.ArticuloBaseWhereInput> = {
    SIN_REVISAR: { Estado: "SIN_REVISAR" },
    REVISADO: { Estado: "REVISADO" },
    OCULTO: { Estado: "OCULTO" },
    DATOS_FALTANTES,
    CODIGO_INVALIDO: { Id: { in: invalidos } },
  };
  const y: Prisma.ArticuloBaseWhereInput[] = [];
  if (filtro) y.push(porFiltro[filtro]);
  if (categoriaId) y.push({ CategoriaId: categoriaId });
  if (q) {
    const contiene = { contains: q, mode: "insensitive" } as const;
    y.push({ OR: [{ CodigoBarra: contiene }, { Descripcion: contiene }, { Marca: contiene }] });
  }
  const incompletas = { AND: [...y, INCOMPLETA] };
  const completas = { AND: [...y, { NOT: INCOMPLETA }] };
  const contar = (where: Prisma.ArticuloBaseWhereInput) => prisma.articuloBase.count({ where });

  const [nIncompletas, nCompletas, sinRevisar, revisados, ocultos, faltantes] = await Promise.all([
    contar(incompletas),
    contar(completas),
    contar(porFiltro.SIN_REVISAR),
    contar(porFiltro.REVISADO),
    contar(porFiltro.OCULTO),
    contar(DATOS_FALTANTES),
  ]);
  const leer = (where: Prisma.ArticuloBaseWhereInput, desde: number, cuantas: number) =>
    cuantas > 0
      ? prisma.articuloBase.findMany({
          where,
          select: COLUMNAS,
          orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
          skip: desde,
          take: cuantas,
        })
      : [];
  const deIncompletas = Math.max(0, Math.min(limit, nIncompletas - skip));
  const partes = await Promise.all([
    leer(incompletas, skip, deIncompletas),
    leer(completas, Math.max(0, skip - nIncompletas), limit - deIncompletas),
  ]);

  return {
    data: await filas(partes.flat()),
    total: nIncompletas + nCompletas,
    contadores: {
      SIN_REVISAR: sinRevisar,
      REVISADO: revisados,
      OCULTO: ocultos,
      DATOS_FALTANTES: faltantes,
      CODIGO_INVALIDO: invalidos.length,
    } satisfies Record<FiltroBase, number>,
  };
}

/** Qué le falta para poder aprobarse (PD15). */
function motivosParaNoAprobar(e: {
  CodigoBarra: string;
  Descripcion?: string | null;
  IvaPorcentaje?: unknown;
  TipoVenta?: string | null;
}): string[] {
  return [
    !codigoCompartible(e.CodigoBarra) && "el código no es válido",
    !e.Descripcion && "falta la descripción",
    (e.IvaPorcentaje === null || e.IvaPorcentaje === undefined) && "falta el IVA",
    !e.TipoVenta && "falta el tipo de venta",
  ].filter((m): m is string => !!m);
}

async function exigirCategoria(id: bigint | null | undefined) {
  if (!id) return;
  const categoria = await prisma.categoriaMarketplace.findFirst({
    where: { Id: id, EstaEliminado: false },
    select: { Id: true },
  });
  if (!categoria) throw createError.validation("Esa categoría no existe o está deshabilitada");
}

/** Un porcentaje que no existe en el sistema no se le podría proponer a nadie. */
async function exigirIva(porcentaje: number | null | undefined) {
  if (porcentaje === null || porcentaje === undefined) return;
  const iva = await prisma.iva.findFirst({
    where: { Porcentaje: porcentaje, EstaEliminado: false },
    select: { Id: true },
  });
  if (!iva) throw createError.validation(`No hay un IVA activo del ${porcentaje}%`);
}

/** El código en su forma única, si es válido y ninguna otra entrada lo tiene en ninguna forma. */
async function exigirCodigoLibre(codigo: string, propia?: bigint): Promise<string> {
  const unico = codigoCompartible(codigo);
  if (!unico) {
    throw createError.validation(
      "Ese código no sirve para la base común: tiene que ser un código de barras de fábrica, con todos sus números",
    );
  }
  const repetida = await prisma.articuloBase.findFirst({
    where: {
      CodigoBarra: { in: variantesCodigo(unico) },
      ...(propia ? { NOT: { Id: propia } } : {}),
    },
    select: { Id: true },
  });
  if (repetida) throw createError.conflict("Ese código ya está en la base común");
  return unico;
}

async function prepararFoto(codigo: string, base64: string): Promise<string> {
  const datos = base64.includes("base64,") ? base64.split("base64,")[1] : base64;
  const { buffer } = await optimizeImageToWebp(Buffer.from(datos, "base64")).catch(() => {
    throw createError.validation("La foto no es una imagen válida");
  });
  return subirFotoBase(codigo, buffer);
}

const revision = (usuarioId: number | bigint) => ({
  Estado: "REVISADO" as const,
  RevisadoEn: new Date(),
  RevisadoPorUserId: BigInt(usuarioId),
});
const SIN_REVISION = { RevisadoEn: null, RevisadoPorUserId: null };

function exigirAprobable(entrada: Parameters<typeof motivosParaNoAprobar>[0]) {
  const motivos = motivosParaNoAprobar(entrada);
  if (motivos.length) throw createError.validation(`No se puede aprobar: ${motivos.join(", ")}`);
}

export async function crearEntrada(
  { CodigoBarra, Foto, Aprobar, ...datos }: CrearArticuloBase,
  usuarioId: number | bigint,
) {
  await Promise.all([exigirCategoria(datos.CategoriaId), exigirIva(datos.IvaPorcentaje)]);
  const codigo = await exigirCodigoLibre(CodigoBarra);
  if (Aprobar) exigirAprobable({ ...datos, CodigoBarra: codigo });

  const ImageUrl = Foto ? await prepararFoto(codigo, Foto) : null;
  try {
    const creada = await prisma.articuloBase.create({
      data: {
        ...datos,
        CodigoBarra: codigo,
        ImageUrl,
        Fuente: "USUARIO",
        CreadoPorUserId: BigInt(usuarioId),
        ...(Aprobar ? revision(usuarioId) : {}),
      },
      select: COLUMNAS,
    });
    return (await filas([creada]))[0];
  } catch (error) {
    await borrarFotoBase(ImageUrl);
    throw error;
  }
}

export async function editarEntrada(
  { Id, CodigoBarra, Foto, Aprobar, ...datos }: EditarArticuloBase,
  usuarioId: number | bigint,
) {
  const actual = await prisma.articuloBase.findUnique({ where: { Id }, select: COLUMNAS });
  if (!actual) throw createError.notFound("Esa entrada ya no existe");

  await Promise.all([
    // Si no cambió, se puede guardar aunque la hayan deshabilitado después
    datos.CategoriaId === actual.CategoriaId ? undefined : exigirCategoria(datos.CategoriaId),
    exigirIva(datos.IvaPorcentaje),
  ]);
  // Una entrada vieja con código inválido se puede editar sin cambiarlo
  const codigo =
    CodigoBarra === undefined || CodigoBarra === actual.CodigoBarra
      ? actual.CodigoBarra
      : await exigirCodigoLibre(CodigoBarra, Id);
  const cambios = Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined));
  if (Aprobar || actual.Estado === "REVISADO") {
    exigirAprobable({ ...actual, ...cambios, CodigoBarra: codigo });
  }

  const nueva = Foto ? await prepararFoto(codigo, Foto) : undefined;
  let editada: Fila;
  try {
    editada = await prisma.articuloBase.update({
      where: { Id },
      data: {
        ...cambios,
        CodigoBarra: codigo,
        ...(Foto === undefined ? {} : { ImageUrl: nueva ?? null }),
        ...(Aprobar ? revision(usuarioId) : {}),
      },
      select: COLUMNAS,
    });
  } catch (error) {
    await borrarFotoBase(nueva);
    throw error;
  }
  if (Foto !== undefined) await borrarFotoBase(actual.ImageUrl);
  return (await filas([editada]))[0];
}

/** Aprueba las completas e informa el resto; las otras acciones valen para todas. */
export async function accionEnGrupo(
  { Ids, accion, CategoriaId }: GrupoArticuloBase,
  usuarioId: number | bigint,
) {
  const where = { Id: { in: Ids } };
  if (accion !== "APROBAR") {
    if (accion === "CATEGORIA") await exigirCategoria(CategoriaId);
    const { count } = await prisma.articuloBase.updateMany({
      where,
      data:
        accion === "CATEGORIA"
          ? { CategoriaId }
          : { Estado: accion === "OCULTAR" ? "OCULTO" : "SIN_REVISAR", ...SIN_REVISION },
    });
    return { actualizadas: count, pendientes: [] };
  }

  const entradas = await prisma.articuloBase.findMany({
    where,
    select: { Id: true, CodigoBarra: true, Descripcion: true, IvaPorcentaje: true, TipoVenta: true },
  });
  const revisadas = entradas.map((e) => ({ e, motivos: motivosParaNoAprobar(e) }));
  const { count } = await prisma.articuloBase.updateMany({
    where: {
      Id: { in: revisadas.filter((r) => r.motivos.length === 0).map((r) => r.e.Id) },
      // Por si alguien las vació entre la lectura y esta escritura
      Descripcion: { not: null },
      IvaPorcentaje: { not: null },
      TipoVenta: { not: null },
    },
    data: revision(usuarioId),
  });
  return {
    actualizadas: count,
    pendientes: revisadas
      .filter((r) => r.motivos.length > 0)
      .map(({ e, motivos }) => ({
        Id: Number(e.Id),
        CodigoBarra: e.CodigoBarra,
        Descripcion: e.Descripcion,
        motivos,
      })),
  };
}

export async function borrarEntrada(id: bigint): Promise<void> {
  const entrada = await prisma.articuloBase.findUnique({
    where: { Id: id },
    select: { ImageUrl: true },
  });
  if (!entrada) throw createError.notFound("Esa entrada ya no existe");
  await prisma.articuloBase.delete({ where: { Id: id } });
  await borrarFotoBase(entrada.ImageUrl);
}
