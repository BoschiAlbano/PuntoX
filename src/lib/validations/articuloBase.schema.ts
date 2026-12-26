import { z } from "zod";
import { TiposVenta } from "../../../prisma/generated/prisma";

/** Panel del superadmin: base común de artículos (SPEC-ART-001 §5.2, T7). */

export const FILTROS_BASE = [
  "SIN_REVISAR",
  "REVISADO",
  "OCULTO",
  "DATOS_FALTANTES",
  "CODIGO_INVALIDO",
] as const;
export type FiltroBase = (typeof FILTROS_BASE)[number];

export const MAX_GRUPO = 100;
/** Una foto de 2 MB en base64. */
const MAX_FOTO = 3_000_000;

export const idBase = z
  .union([z.number().int().positive(), z.string().regex(/^\d{1,15}$/)], { message: "Id inválido" })
  .transform((v) => BigInt(v));

/** Texto opcional: vacío es "sin dato". */
const texto = (max: number, nombre: string) =>
  z
    .string()
    .trim()
    .max(max, `${nombre} no puede superar los ${max} caracteres`)
    .transform((v) => v || null)
    .nullable()
    .optional();

const campos = {
  Descripcion: texto(250, "La descripción"),
  Marca: texto(250, "La marca"),
  Contenido: texto(40, "El contenido"),
  UnidadMedida: texto(250, "La unidad de medida"),
  CategoriaId: idBase.nullable().optional(),
  IvaPorcentaje: z.number().min(0).max(100).nullable().optional(),
  TipoVenta: z.nativeEnum(TiposVenta).nullable().optional(),
  /** Una foto nueva en base64, o `null` para quitar la que tiene. */
  Foto: z.string().min(1).max(MAX_FOTO, "La foto no puede superar los 2 MB").nullable().optional(),
  /** Además de guardar, la aprueba. */
  Aprobar: z.boolean().optional(),
};

const codigo = z.string().trim().min(1, "El código de barras es obligatorio").max(100);

export const crearArticuloBaseSchema = z.object({ CodigoBarra: codigo, ...campos });

/** Solo se cambia lo que viene. */
export const editarArticuloBaseSchema = z.object({
  Id: idBase,
  CodigoBarra: codigo.optional(),
  ...campos,
});

export const grupoArticuloBaseSchema = z
  .object({
    Ids: z.array(idBase).min(1, "Elegí al menos una").max(MAX_GRUPO, `Hasta ${MAX_GRUPO} por vez`),
    accion: z.enum(["APROBAR", "OCULTAR", "SIN_REVISAR", "CATEGORIA"]),
    CategoriaId: idBase.optional(),
  })
  .refine((b) => b.accion !== "CATEGORIA" || b.CategoriaId !== undefined, {
    message: "Elegí una categoría",
    path: ["CategoriaId"],
  });

export type CrearArticuloBase = z.infer<typeof crearArticuloBaseSchema>;
export type EditarArticuloBase = z.infer<typeof editarArticuloBaseSchema>;
export type GrupoArticuloBase = z.infer<typeof grupoArticuloBaseSchema>;
