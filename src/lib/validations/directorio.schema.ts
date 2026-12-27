/**
 * Validaciones de las consultas del directorio de proveedores del Marketplace (SPEC-PROV-011).
 */
import { z } from "zod";

/** Mínimo de caracteres de un texto de búsqueda (D9). */
export const BUSQUEDA_MIN = 2;
/** Tope de resultados por página del directorio (D9). */
export const DIRECTORIO_LIMITE_MAX = 100;
export const DIRECTORIO_LIMITE_DEFECTO = 24;

/** Vacío o ausente = no enviado. */
const vacioAUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Texto de búsqueda: sin espacios en los bordes, de 2 a 100 caracteres. */
export const busquedaDirectorioSchema = z.preprocess(
  (v) => {
    const sinVacio = vacioAUndefined(v);
    return typeof sinVacio === "string" ? sinVacio.trim() : sinVacio;
  },
  z
    .string()
    .min(BUSQUEDA_MIN, { message: `La búsqueda necesita al menos ${BUSQUEDA_MIN} caracteres` })
    .max(100, { message: "La búsqueda no puede exceder los 100 caracteres" })
    .optional(),
);

const idQuerySchema = z.coerce
  .number({ message: "Id inválido" })
  .int({ message: "Id inválido" })
  .min(1, { message: "Id inválido" })
  .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" });

/** Booleano de query: "true" o "false". */
const booleanoQuerySchema = z.preprocess(
  vacioAUndefined,
  z.enum(["true", "false"], { message: "Tiene que ser true o false" }).transform((v) => v === "true").optional(),
);

/** GET /api/marketplace/proveedores?q=&categoriaId=&soloMiZona=&page=&limit= */
export const listarProveedoresDirectorioQuerySchema = z.object({
  q: busquedaDirectorioSchema,
  categoriaId: z.preprocess(vacioAUndefined, idQuerySchema.optional()),
  soloMiZona: booleanoQuerySchema,
  page: z.preprocess(
    vacioAUndefined,
    z.coerce.number({ message: "Página inválida" }).int({ message: "Página inválida" }).min(1, { message: "Página inválida" }).default(1),
  ),
  limit: z.preprocess(
    vacioAUndefined,
    z.coerce
      .number({ message: "Límite inválido" })
      .int({ message: "Límite inválido" })
      .min(1, { message: "Límite inválido" })
      .max(DIRECTORIO_LIMITE_MAX, { message: `El límite máximo es ${DIRECTORIO_LIMITE_MAX}` })
      .default(DIRECTORIO_LIMITE_DEFECTO),
  ),
});

export type ListarProveedoresDirectorioQuery = z.infer<typeof listarProveedoresDirectorioQuerySchema>;

/** GET /api/marketplace/productos?q=&categoriaId=&proveedorId=&marca=&soloMisProveedores=&entreganEnMiZona=&enPromocion=&orden=&page=&limit= */
export const listarProductosMarketplaceQuerySchema = z.object({
  q: busquedaDirectorioSchema,
  categoriaId: z.preprocess(vacioAUndefined, idQuerySchema.optional()),
  proveedorId: z.preprocess(vacioAUndefined, idQuerySchema.optional()),
  marca: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() || undefined : v),
    z.string().max(100, { message: "La marca no puede exceder los 100 caracteres" }).optional(),
  ),
  soloMisProveedores: booleanoQuerySchema,
  entreganEnMiZona: booleanoQuerySchema,
  enPromocion: booleanoQuerySchema,
  orden: z.preprocess(vacioAUndefined, z.enum(["az", "nuevos"], { message: "Orden inválido" }).optional()),
  page: listarProveedoresDirectorioQuerySchema.shape.page,
  limit: listarProveedoresDirectorioQuerySchema.shape.limit,
});

export type ListarProductosMarketplaceQuery = z.infer<typeof listarProductosMarketplaceQuerySchema>;

/** GET /api/marketplace/promociones?page=&limit= (SPEC-PROV-013) */
export const listarPromocionesTiendaQuerySchema = listarProveedoresDirectorioQuerySchema.pick({
  page: true,
  limit: true,
});
