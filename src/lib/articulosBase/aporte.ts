/**
 * Aporte automático de los comercios a la base común de artículos (SPEC-ART-001 D8, D11 y D13;
 * plan PD4 a PD7).
 *
 * - Corre después de responder: nunca demora ni hace fallar el guardado del artículo.
 * - El primer comercio crea la entrada. Los siguientes solo completan lo vacío, mientras siga
 *   "Sin revisar". Vale igual para el superadmin: para corregir la base usa su panel.
 * - Se comparte una lista cerrada de datos (D5): la consulta de abajo es la única puerta de
 *   salida. No sumar precio, costo, stock, proveedor, ubicación, código interno ni detalle.
 */
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import prisma from "@/DB/prisma";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";
import type { UpdateProductoInput } from "@/lib/validations/producto.schema";
import { codigoCompartible, variantesCodigo } from "./codigo";

/** Bucket público de las fotos de la base (no el de ningún comercio). */
const BUCKET = "articulos-cache";

export interface Aporte {
  tenantId: number | bigint;
  usuarioId: number | bigint;
  articuloId: number | bigint;
  /** Foto ya convertida a WebP, solo si se cargó en este guardado. */
  foto?: Buffer | null;
}

/** Datos compartidos que puede traer una edición. */
const CAMPOS_COMPARTIDOS = [
  "CodigoBarra",
  "CodigoBarraGenerado",
  "Descripcion",
  "MarcaId",
  "RubroId",
  "IvaId",
  "TipoVenta",
  "UnidadMedidaId",
] as const satisfies readonly (keyof UpdateProductoInput)[];

/**
 * ¿Esta edición aporta? Sí, si trae un dato compartido o una foto nueva. No, si desactiva o
 * reactiva el artículo, o si solo cambia precio, stock u otro dato propio del comercio.
 */
export function edicionAporta(
  cambios: Partial<UpdateProductoInput>,
  estabaEliminado: boolean,
  hayFotoNueva: boolean,
): boolean {
  const quedaEliminado = cambios.EstaEliminado ?? estabaEliminado;
  if (estabaEliminado || quedaEliminado) return false;
  return hayFotoNueva || CAMPOS_COMPARTIDOS.some((campo) => cambios[campo] !== undefined);
}

const texto = (valor: string | null | undefined) => valor?.trim() || null;

/** La categoría común del rubro: la relacionada o, si no hay, la de igual nombre. Solo habilitadas. */
async function categoriaDelRubro(
  rubro: string,
  relacionada: { Id: bigint; EstaEliminado: boolean } | undefined,
): Promise<bigint | null> {
  if (relacionada && !relacionada.EstaEliminado) return relacionada.Id;
  const categorias = await prisma.categoriaMarketplace.findMany({
    where: { EstaEliminado: false },
    select: { Id: true, Nombre: true },
  });
  const nombre = normalizarTexto(rubro);
  return categorias.find((c) => normalizarTexto(c.Nombre) === nombre)?.Id ?? null;
}

/** Lo que el artículo guardado puede compartir, o `null` si no aporta. */
async function datosDelArticulo(aporte: Aporte) {
  const tenantId = BigInt(aporte.tenantId);
  const articulo = await prisma.articulo.findFirst({
    where: { Id: BigInt(aporte.articuloId), TenantId: tenantId, EstaEliminado: false, EsCombo: false },
    select: {
      CodigoBarra: true,
      CodigoBarraGenerado: true,
      Descripcion: true,
      TipoVenta: true,
      Marca: { select: { Descripcion: true } },
      UnidadMedida: { select: { Descripcion: true } },
      Iva: { select: { Porcentaje: true } },
      Rubro: {
        select: {
          Descripcion: true,
          CategoriaMarketplace: {
            where: { TenantId: tenantId },
            select: { Categoria: { select: { Id: true, EstaEliminado: true } } },
          },
        },
      },
    },
  });
  const codigo = articulo && codigoCompartible(articulo.CodigoBarra, articulo.CodigoBarraGenerado);
  if (!articulo || !codigo) return null;

  return {
    CodigoBarra: codigo,
    Descripcion: texto(articulo.Descripcion),
    Marca: texto(articulo.Marca.Descripcion),
    CategoriaId: await categoriaDelRubro(
      articulo.Rubro.Descripcion,
      articulo.Rubro.CategoriaMarketplace[0]?.Categoria,
    ),
    IvaPorcentaje: articulo.Iva.Porcentaje,
    TipoVenta: articulo.TipoVenta,
    UnidadMedida: texto(articulo.UnidadMedida.Descripcion),
  };
}

/** Busca la entrada en todas las formas del código, con preferencia por la única. */
async function buscarEntrada(codigo: string) {
  const formas = variantesCodigo(codigo);
  const entradas = await prisma.articuloBase.findMany({
    where: { CodigoBarra: { in: formas } },
    select: { Id: true, CodigoBarra: true, Estado: true, ImageUrl: true },
  });
  return formas.flatMap((f) => entradas.filter((e) => e.CodigoBarra === f))[0] ?? null;
}

/**
 * Suma la foto si la entrada sigue sin foto y sin revisar. Si otro comercio llegó antes, borra
 * el archivo recién subido.
 */
async function sumarFoto(entradaId: bigint, codigo: string, foto: Buffer): Promise<void> {
  const bucket = getSupabaseServiceClient().storage.from(BUCKET);
  const archivo = `${codigo}-${Date.now()}-${randomUUID().slice(0, 8)}.webp`;
  const { error } = await bucket.upload(archivo, foto, { contentType: "image/webp" });
  if (error) throw error;

  let guardada = false;
  try {
    const { count } = await prisma.articuloBase.updateMany({
      where: { Id: entradaId, Estado: "SIN_REVISAR", ImageUrl: null },
      data: { ImageUrl: bucket.getPublicUrl(archivo).data.publicUrl },
    });
    guardada = count > 0;
  } finally {
    if (!guardada) await bucket.remove([archivo]);
  }
}

/** Crea la entrada del artículo o completa lo que le falta. Puede lanzar: ver `programarAporte`. */
export async function aportar(aporte: Aporte): Promise<void> {
  const datos = await datosDelArticulo(aporte);
  if (!datos) return;

  let entrada = await buscarEntrada(datos.CodigoBarra);
  if (!entrada) {
    // Si otro comercio la crea al mismo tiempo, no falla: se sigue con la suya
    const { count } = await prisma.articuloBase.createMany({
      data: [
        {
          ...datos,
          Fuente: "USUARIO",
          CreadoPorTenantId: BigInt(aporte.tenantId),
          CreadoPorUserId: BigInt(aporte.usuarioId),
        },
      ],
      skipDuplicates: true,
    });
    entrada = await buscarEntrada(datos.CodigoBarra);
    if (entrada && count === 0) await completarVacios(entrada.Id, datos);
  } else if (entrada.Estado === "SIN_REVISAR") {
    await completarVacios(entrada.Id, datos);
  }

  if (aporte.foto?.length && entrada?.Estado === "SIN_REVISAR" && !entrada.ImageUrl) {
    await sumarFoto(entrada.Id, datos.CodigoBarra, aporte.foto);
  }
}

/**
 * Una sola sentencia condicional: la base decide qué está vacío y si sigue "Sin revisar" en el
 * momento de escribir, así que no pisa a otro comercio ni al superadmin.
 */
async function completarVacios(
  id: bigint,
  d: NonNullable<Awaited<ReturnType<typeof datosDelArticulo>>>,
): Promise<void> {
  const iva = d.IvaPorcentaje.toString();
  await prisma.$executeRaw`
    UPDATE "ImagenProductoCache" SET
      "Descripcion" = COALESCE("Descripcion", ${d.Descripcion}::varchar),
      "Marca" = COALESCE("Marca", ${d.Marca}::varchar),
      "CategoriaId" = COALESCE("CategoriaId", ${d.CategoriaId}::bigint),
      "IvaPorcentaje" = COALESCE("IvaPorcentaje", ${iva}::numeric),
      "TipoVenta" = COALESCE("TipoVenta", ${d.TipoVenta}::"TiposVenta"),
      "UnidadMedida" = COALESCE("UnidadMedida", ${d.UnidadMedida}::varchar),
      "ModificadoEn" = now() AT TIME ZONE 'UTC'
    WHERE "Id" = ${id} AND "Estado" = 'SIN_REVISAR' AND (
      ("Descripcion" IS NULL AND ${d.Descripcion}::varchar IS NOT NULL)
      OR ("Marca" IS NULL AND ${d.Marca}::varchar IS NOT NULL)
      OR ("CategoriaId" IS NULL AND ${d.CategoriaId}::bigint IS NOT NULL)
      OR "IvaPorcentaje" IS NULL
      OR "TipoVenta" IS NULL
      OR ("UnidadMedida" IS NULL AND ${d.UnidadMedida}::varchar IS NOT NULL)
    )`;
}

/**
 * Agenda el aporte para después de responder. Nunca lanza: un error se registra y el artículo
 * ya quedó guardado (D13, R4).
 */
export function programarAporte(aporte: Aporte): void {
  try {
    after(async () => {
      try {
        await aportar(aporte);
      } catch (error) {
        console.error(`[articulos-base] No se pudo aportar el artículo ${aporte.articuloId}`, error);
      }
    });
  } catch (error) {
    console.error(`[articulos-base] No se pudo agendar el aporte del artículo ${aporte.articuloId}`, error);
  }
}
