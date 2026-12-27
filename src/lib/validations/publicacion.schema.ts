/**
 * Validaciones de las publicaciones del proveedor y del catálogo de la tienda
 * (SPEC-PROV-004, PD5 a PD7, R5). Los cuerpos son `.strict()`: ningún campo de más,
 * en particular ningún tenant (R7). El comercio sale siempre de la sesión.
 *
 * Los límites de R5 viven en `@/lib/marketplace/publicacion` (una sola fuente).
 */
import { z } from "zod";
import {
  CANTIDAD_MAXIMA,
  DESCRIPCION_LARGA_MAXIMA,
  MAXIMO_POR_LOTE,
  NOMBRE_UNIDAD_MAXIMO,
  validarCantidades,
} from "@/lib/marketplace/publicacion";

export const VISIBILIDADES_PUBLICACION = ["SOLO_CLIENTES", "PUBLICA", "PAUSADA"] as const;
export const MODOS_MOSTRAR_STOCK = ["EXACTO", "RANGO"] as const;
export const ORDENES_CATALOGO = ["az", "nuevos"] as const;

/** Id numérico positivo que llega como número o como texto (body o query). */
const idSchema = z
  .union([
    z.number({ message: "Id inválido" }),
    z.string({ message: "Id inválido" }).regex(/^\d+$/, { message: "Id inválido" }),
  ])
  .transform((valor) => Number(valor))
  .pipe(
    z
      .number()
      .int({ message: "Id inválido" })
      .positive({ message: "Id inválido" })
      .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  );

/** Query param vacío ("?q=") cuenta como no enviado. */
const vacioAUndefined = (valor: unknown) => (valor === "" ? undefined : valor);

/** R5: entero de 1 a 100.000. `sujeto` es el inicio de la frase ("La cantidad mínima"). */
const enteroR5 = (sujeto: string, plural = false) => {
  const tiene = plural ? "tienen" : "tiene";
  const puede = plural ? "pueden" : "puede";
  return z
    .number({ message: `${sujeto} ${tiene} que ser un número` })
    .int({ message: `${sujeto} ${tiene} que ser un número entero` })
    .min(1, { message: `${sujeto} ${tiene} que ser al menos 1` })
    .max(CANTIDAD_MAXIMA, { message: `${sujeto} no ${puede} superar 100.000` });
};

const cantidadMinimaSchema = enteroR5("La cantidad mínima");
const multiploVentaSchema = enteroR5("El múltiplo de venta");
const unidadesPorBultoSchema = enteroR5("Las unidades por bulto", true);

const nombreUnidadVentaSchema = z
  .string({ message: "El nombre de la unidad tiene que ser un texto" })
  .trim()
  .min(1, { message: "El nombre de la unidad es obligatorio" })
  .max(NOMBRE_UNIDAD_MAXIMO, {
    message: `El nombre de la unidad no puede exceder los ${NOMBRE_UNIDAD_MAXIMO} caracteres`,
  });

const visibilidadSchema = z.enum(VISIBILIDADES_PUBLICACION, { message: "Visibilidad inválida" });
const mostrarStockSchema = z.enum(MODOS_MOSTRAR_STOCK, { message: "Forma de mostrar el stock inválida" });
const permitePedirSinStockSchema = z.boolean({
  message: "Permitir pedir sin stock tiene que ser sí o no",
});

/** Descripción larga: vacía o solo espacios se guarda como `null` (se muestra el detalle del artículo). */
const descripcionLargaSchema = z
  .string({ message: "La descripción tiene que ser un texto" })
  .trim()
  .max(DESCRIPCION_LARGA_MAXIMA, {
    message: `La descripción no puede exceder los ${DESCRIPCION_LARGA_MAXIMA} caracteres`,
  })
  .nullable()
  .transform((valor) => (valor ? valor : null));

/** Si el mínimo y el múltiplo son válidos, controla que el mínimo sea múltiplo (R5). */
function controlarMultiplo(
  valor: { cantidadMinima?: number; multiploVenta?: number },
  ctx: z.RefinementCtx,
) {
  const { cantidadMinima, multiploVenta } = valor;
  if (cantidadMinima === undefined || multiploVenta === undefined) return;
  const enRango = (n: number) => Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA;
  if (!enRango(cantidadMinima) || !enRango(multiploVenta)) return; // ya lo marcó el campo
  const error = validarCantidades({ cantidadMinima, multiploVenta });
  if (error) ctx.addIssue({ code: "custom", message: error, path: ["cantidadMinima"] });
}

/**
 * Configuración común al publicar (PD5). Todo es opcional y toma los valores por
 * defecto de la base: unidad "Unidad", 1 unidad por bulto, mínimo 1, múltiplo 1,
 * stock por rango, sin pedir sin stock y `SOLO_CLIENTES`.
 */
export const configuracionPublicacionSchema = z
  .object({
    visibilidad: visibilidadSchema.default("SOLO_CLIENTES"),
    nombreUnidadVenta: nombreUnidadVentaSchema.default("Unidad"),
    unidadesPorBulto: unidadesPorBultoSchema.default(1),
    cantidadMinima: cantidadMinimaSchema.default(1),
    multiploVenta: multiploVentaSchema.default(1),
    mostrarStock: mostrarStockSchema.default("RANGO"),
    permitePedirSinStock: permitePedirSinStockSchema.default(false),
    descripcionLarga: descripcionLargaSchema.optional(),
  })
  .strict()
  .superRefine(controlarMultiplo);

/** Lista de ids sin repetidos, de 1 a `MAXIMO_POR_LOTE`. */
const idsLoteSchema = (que: string) =>
  z
    .array(idSchema, { message: `Indicá ${que}` })
    .min(1, { message: `Elegí al menos ${que === "los artículos" ? "un artículo" : "una publicación"}` })
    .max(MAXIMO_POR_LOTE, {
      message: `Podés elegir hasta ${MAXIMO_POR_LOTE} a la vez`,
    })
    .transform((ids) => [...new Set(ids)]);

/** POST /api/portal-proveedor/publicaciones: `{ articuloIds, configuracion?, avisarSeguidores? }` (PD5). */
export const crearPublicacionesSchema = z
  .object({
    articuloIds: idsLoteSchema("los artículos"),
    configuracion: configuracionPublicacionSchema.prefault({}),
    /** Suma lo publicado al próximo comunicado de productos nuevos (SPEC-PROV-012 D9). */
    avisarSeguidores: z
      .boolean({ message: "Avisar a seguidores tiene que ser verdadero o falso" })
      .default(false),
  })
  .strict();

/**
 * PATCH `{ id, ...campos }`: edita una publicación. Los campos son opcionales, pero
 * hace falta al menos uno. El mínimo y el múltiplo se controlan juntos cuando llegan
 * los dos; si llega uno solo, la ruta lo controla contra el valor que ya tiene la
 * publicación (con `validarCantidades`).
 */
export const editarPublicacionSchema = z
  .object({
    id: idSchema,
    visibilidad: visibilidadSchema.optional(),
    nombreUnidadVenta: nombreUnidadVentaSchema.optional(),
    unidadesPorBulto: unidadesPorBultoSchema.optional(),
    cantidadMinima: cantidadMinimaSchema.optional(),
    multiploVenta: multiploVentaSchema.optional(),
    mostrarStock: mostrarStockSchema.optional(),
    permitePedirSinStock: permitePedirSinStockSchema.optional(),
    descripcionLarga: descripcionLargaSchema.optional(),
  })
  .strict()
  .superRefine((valor, ctx) => {
    const { id: _id, ...campos } = valor;
    if (Object.values(campos).every((v) => v === undefined)) {
      ctx.addIssue({ code: "custom", message: "No hay nada para cambiar" });
      return;
    }
    controlarMultiplo(valor, ctx);
  });

/** Acción masiva ya normalizada (PD6): la ruta hace un `switch` por `tipo`. */
export type CambioMasivo =
  | { tipo: "VISIBILIDAD"; visibilidad: (typeof VISIBILIDADES_PUBLICACION)[number] }
  | { tipo: "CANTIDADES"; cantidadMinima: number; multiploVenta: number }
  | { tipo: "UNIDAD"; nombreUnidadVenta: string; unidadesPorBulto: number }
  | { tipo: "QUITAR" };

/**
 * `cambios` de la acción masiva: exactamente un grupo entre
 * - `visibilidad` (pausar o reanudar),
 * - `cantidadMinima` y `multiploVenta` (juntos),
 * - `nombreUnidadVenta` y `unidadesPorBulto` (juntos),
 * - `quitar: true`.
 */
export const cambiosMasivosSchema = z
  .object({
    visibilidad: visibilidadSchema.optional(),
    cantidadMinima: cantidadMinimaSchema.optional(),
    multiploVenta: multiploVentaSchema.optional(),
    nombreUnidadVenta: nombreUnidadVentaSchema.optional(),
    unidadesPorBulto: unidadesPorBultoSchema.optional(),
    quitar: z.literal(true, { message: "Quitar tiene que ser verdadero" }).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const hayCantidades = c.cantidadMinima !== undefined || c.multiploVenta !== undefined;
    const hayUnidad = c.nombreUnidadVenta !== undefined || c.unidadesPorBulto !== undefined;
    const grupos = [c.visibilidad !== undefined, hayCantidades, hayUnidad, c.quitar === true].filter(
      Boolean,
    ).length;
    if (grupos !== 1) {
      ctx.addIssue({
        code: "custom",
        message: grupos === 0 ? "Elegí qué querés cambiar" : "Cambiá una sola cosa por vez",
      });
      return;
    }
    if (hayCantidades) {
      if (c.cantidadMinima === undefined || c.multiploVenta === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "Indicá la cantidad mínima y el múltiplo juntos",
        });
        return;
      }
      controlarMultiplo(c, ctx);
    }
    if (hayUnidad && (c.nombreUnidadVenta === undefined || c.unidadesPorBulto === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "Indicá el nombre de la unidad y las unidades por bulto juntos",
      });
    }
  })
  .transform((c): CambioMasivo => {
    if (c.visibilidad !== undefined) return { tipo: "VISIBILIDAD", visibilidad: c.visibilidad };
    if (c.quitar === true) return { tipo: "QUITAR" };
    if (c.cantidadMinima !== undefined && c.multiploVenta !== undefined) {
      return { tipo: "CANTIDADES", cantidadMinima: c.cantidadMinima, multiploVenta: c.multiploVenta };
    }
    return {
      tipo: "UNIDAD",
      nombreUnidadVenta: c.nombreUnidadVenta as string,
      unidadesPorBulto: c.unidadesPorBulto as number,
    };
  });

/** PATCH `{ ids, cambios }`: acción masiva (PD6). */
export const accionMasivaPublicacionesSchema = z
  .object({
    ids: idsLoteSchema("las publicaciones"),
    cambios: cambiosMasivosSchema,
  })
  .strict();

/** El PATCH es masivo si trae `ids`; si no, es la edición de una (`id`). */
export function esPatchMasivo(body: unknown): boolean {
  return typeof body === "object" && body !== null && "ids" in body;
}

/** Página y tamaño de página de los listados (formato estándar de la API). */
const paginaSchema = z.coerce
  .number({ message: "La página tiene que ser un número" })
  .int({ message: "La página tiene que ser un número entero" })
  .min(1, { message: "La página tiene que ser al menos 1" })
  .default(1);

const limiteSchema = (porDefecto: number, maximo: number) =>
  z.coerce
    .number({ message: "El límite tiene que ser un número" })
    .int({ message: "El límite tiene que ser un número entero" })
    .min(1, { message: "El límite tiene que ser al menos 1" })
    .max(maximo, { message: `El límite no puede superar ${maximo}` })
    .default(porDefecto);

/** Texto del buscador: sin espacios de más, vacío = no enviado. */
const buscadorSchema = z
  .string({ message: "La búsqueda tiene que ser un texto" })
  .trim()
  .max(100, { message: "La búsqueda no puede exceder los 100 caracteres" })
  .optional()
  .transform((valor) => (valor ? valor : undefined));

/** Query param booleano: "true" o "false" (vacío = no enviado). */
const booleanoQuerySchema = z.preprocess(
  vacioAUndefined,
  z.enum(["true", "false"], { message: "Tiene que ser true o false" }).transform((v) => v === "true").optional(),
);

/** GET /api/portal-proveedor/publicaciones?q=&visibilidad=&aviso=&incluirQuitadas=&page=&limit= */
export const listarPublicacionesQuerySchema = z.object({
  q: buscadorSchema,
  visibilidad: z.preprocess(vacioAUndefined, visibilidadSchema.optional()),
  aviso: z.preprocess(
    vacioAUndefined,
    z.enum(["con_avisos"], { message: "Filtro de avisos inválido" }).optional(),
  ),
  incluirQuitadas: booleanoQuerySchema,
  page: paginaSchema,
  // 9999 = la opción "Todas" de GenericTable
  limit: limiteSchema(10, 9999),
});

/** GET /api/marketplace/catalogo?q=&proveedorId=&marcaId=&rubroId=&orden=&page=&limit= (D14) */
export const catalogoQuerySchema = z.object({
  q: buscadorSchema,
  proveedorId: z.preprocess(vacioAUndefined, idSchema.optional()),
  marcaId: z.preprocess(vacioAUndefined, idSchema.optional()),
  rubroId: z.preprocess(vacioAUndefined, idSchema.optional()),
  orden: z.preprocess(
    vacioAUndefined,
    z.enum(ORDENES_CATALOGO, { message: "Orden inválido" }).default("az"),
  ),
  page: paginaSchema,
  limit: limiteSchema(12, 48),
});

export type ConfiguracionPublicacionInput = z.infer<typeof configuracionPublicacionSchema>;
export type CrearPublicacionesInput = z.infer<typeof crearPublicacionesSchema>;
export type EditarPublicacionInput = z.infer<typeof editarPublicacionSchema>;
export type AccionMasivaPublicacionesInput = z.infer<typeof accionMasivaPublicacionesSchema>;
export type ListarPublicacionesQuery = z.infer<typeof listarPublicacionesQuerySchema>;
export type CatalogoQuery = z.infer<typeof catalogoQuerySchema>;
