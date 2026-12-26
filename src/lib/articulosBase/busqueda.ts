/**
 * Búsqueda en la base común de artículos para copiar uno (SPEC-ART-001 §5.2, R1 y R2; plan PD11 y
 * PD14).
 *
 * `COLUMNAS` y `ResultadoArticuloBase` son la lista cerrada de lo que ve un comercio: nunca quién
 * cargó la entrada ni nada comercial. Las ocultas y las de código inválido no se ofrecen.
 */
import prisma from "@/DB/prisma";
import { Prisma, type TiposVenta } from "../../../prisma/generated/prisma";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";
import { codigoCompartible, variantesCodigo } from "./codigo";

export const MIN_LETRAS = 3;
export const MAX_RESULTADOS = 20;
/** Se leen algunas de más, porque las de código inválido se descartan después. */
const MAX_LEIDOS = 60;

export interface ArticuloPropio {
  Id: number;
  Descripcion: string;
  /** Un combo se abre en otra pantalla. */
  EsCombo: boolean;
}

export interface ResultadoArticuloBase {
  /** En su forma única: identifica al resultado. */
  CodigoBarra: string;
  Descripcion: string | null;
  Marca: string | null;
  Contenido: string | null;
  Categoria: { Id: number; Nombre: string } | null;
  IvaPorcentaje: number | null;
  TipoVenta: TiposVenta | null;
  UnidadMedida: string | null;
  ImageUrl: string | null;
  Revisado: boolean;
  /** El artículo activo que este comercio ya tiene con ese código. */
  ArticuloPropio: ArticuloPropio | null;
}

const COLUMNAS = {
  Id: true,
  CodigoBarra: true,
  Descripcion: true,
  Marca: true,
  Contenido: true,
  IvaPorcentaje: true,
  TipoVenta: true,
  UnidadMedida: true,
  ImageUrl: true,
  Estado: true,
  Categoria: { select: { Id: true, Nombre: true, EstaEliminado: true } },
} as const satisfies Prisma.ArticuloBaseSelect;

type Fila = Prisma.ArticuloBaseGetPayload<{ select: typeof COLUMNAS }>;

/** Los artículos activos del comercio con esos códigos, por la forma única del código. */
async function articulosPropios(
  tenantId: number | bigint,
  codigos: string[],
): Promise<Map<string, ArticuloPropio>> {
  const unicoDe = new Map(codigos.flatMap((c) => variantesCodigo(c).map((forma) => [forma, c])));
  if (unicoDe.size === 0) return new Map();
  const filas = await prisma.articulo.findMany({
    where: {
      TenantId: BigInt(tenantId),
      EstaEliminado: false,
      CodigoBarra: { in: [...unicoDe.keys()] },
    },
    select: { Id: true, CodigoBarra: true, Descripcion: true, EsCombo: true },
  });
  return new Map(
    filas.map((f) => [
      unicoDe.get(f.CodigoBarra)!,
      { Id: Number(f.Id), Descripcion: f.Descripcion, EsCombo: f.EsCombo },
    ]),
  );
}

function armarResultado(
  codigo: string,
  fila: Fila,
  propio: ArticuloPropio | undefined,
): ResultadoArticuloBase {
  const categoria = fila.Categoria && !fila.Categoria.EstaEliminado ? fila.Categoria : null;
  return {
    CodigoBarra: codigo,
    Descripcion: fila.Descripcion,
    Marca: fila.Marca,
    Contenido: fila.Contenido,
    Categoria: categoria && { Id: Number(categoria.Id), Nombre: categoria.Nombre },
    IvaPorcentaje: fila.IvaPorcentaje === null ? null : Number(fila.IvaPorcentaje),
    TipoVenta: fila.TipoVenta,
    UnidadMedida: fila.UnidadMedida,
    ImageUrl: fila.ImageUrl,
    Revisado: fila.Estado === "REVISADO",
    ArticuloPropio: propio ?? null,
  };
}

/**
 * Busca un código exacto, en cualquiera de sus formas. `articuloPropio` se informa aunque la base
 * no tenga ese código.
 */
export async function buscarPorCodigo(
  tenantId: number | bigint,
  codigoBarra: string,
): Promise<{ data: ResultadoArticuloBase[]; articuloPropio: ArticuloPropio | null }> {
  const [unico, ...otras] = variantesCodigo(codigoBarra);
  if (!unico) return { data: [], articuloPropio: null };

  const [filas, propios] = await Promise.all([
    codigoCompartible(codigoBarra)
      ? prisma.articuloBase.findMany({
          where: { CodigoBarra: { in: [unico, ...otras] } },
          select: COLUMNAS,
        })
      : [],
    articulosPropios(tenantId, [unico]),
  ]);
  const propio = propios.get(unico);
  // Una entrada vieja puede estar con otra forma: si el superadmin ocultó cualquiera, no se ofrece
  const fila = filas.some((f) => f.Estado === "OCULTO")
    ? undefined
    : (filas.find((f) => f.CodigoBarra === unico) ?? filas[0]);
  return {
    data: fila ? [armarResultado(unico, fila, propio)] : [],
    articuloPropio: propio ?? null,
  };
}

const CON_ACENTO = "áàâäãéèêëíìîïóòôöõúùûüñç";
const SIN_ACENTO = "aaaaaeeeeiiiiooooouuuunc";

/**
 * Todas las palabras tienen que estar en la descripción o la marca, en cualquier orden y sin
 * distinguir acentos ni mayúsculas. `strpos` busca texto literal: `%` y `_` no son comodines.
 */
export function condicionTexto(palabras: string[]): Prisma.Sql {
  const texto = Prisma.sql`translate(lower(concat_ws(' ', "Descripcion", "Marca")), ${CON_ACENTO}, ${SIN_ACENTO})`;
  return Prisma.join(
    palabras.map((p) => Prisma.sql`strpos(${texto}, ${p}) > 0`),
    " AND ",
  );
}

/** Hasta 20 resultados, primero los revisados. */
export async function buscarPorTexto(
  tenantId: number | bigint,
  q: string,
): Promise<ResultadoArticuloBase[]> {
  const palabras = [...new Set(normalizarTexto(q).split(" ").filter(Boolean))];
  if (palabras.length === 0) return [];

  // Toda la consulta en un solo `Prisma.sql`: si el servidor recargó el módulo, el cliente no
  // reconoce un fragmento suelto y lo manda como si fuera un dato
  const ids = await prisma.$queryRaw<{ Id: bigint }[]>(
    Prisma.sql`SELECT "Id" FROM "ImagenProductoCache"
      WHERE "Estado" <> 'OCULTO' AND ${condicionTexto(palabras)}
      ORDER BY ("Estado" = 'REVISADO') DESC, "Descripcion", "Id"
      LIMIT ${MAX_LEIDOS}`,
  );
  if (ids.length === 0) return [];

  const filas = await prisma.articuloBase.findMany({
    where: { Id: { in: ids.map((f) => f.Id) }, Estado: { not: "OCULTO" } },
    select: COLUMNAS,
  });
  const porId = new Map(filas.map((f) => [f.Id, f]));
  // Por código único: si hay dos formas del mismo, queda la primera
  const elegidas = new Map<string, Fila>();
  for (const { Id } of ids) {
    const fila = porId.get(Id);
    const codigo = fila && codigoCompartible(fila.CodigoBarra);
    if (!fila || !codigo || elegidas.has(codigo)) continue;
    elegidas.set(codigo, fila);
    if (elegidas.size === MAX_RESULTADOS) break;
  }
  const propios = await articulosPropios(tenantId, [...elegidas.keys()]);
  return [...elegidas].map(([codigo, fila]) => armarResultado(codigo, fila, propios.get(codigo)));
}
