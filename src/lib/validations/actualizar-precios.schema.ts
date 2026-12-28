import { z } from "zod";
import { audienciaElegidaSchema } from "./comunicados.schema";
import { idVinculosSchema } from "./vinculos.schema";

// Ajuste: 4 tipos simples con signo integrado en el nombre
export const TipoAjustePrecioEnum = z.enum([
  "incremento_porcentaje", // base x (1 + valor/100)  ->  +5%
  "decremento_porcentaje", // base x (1 - valor/100)  ->  -5%
  "incremento_fijo", // base + valor             ->  +$50
  "decremento_fijo", // base - valor             ->  -$50
]);
export type TipoAjustePrecio = z.infer<typeof TipoAjustePrecioEnum>;

export const TipoRedondeoEnum = z.enum(["none", "ceil", "ceil_99", "floor"]);
export type TipoRedondeo = z.infer<typeof TipoRedondeoEnum>;

export const TipoObjetivoEnum = z.enum([
  "todas_las_listas",
  "lista_especifica",
  "costo",
]);
export type TipoObjetivo = z.infer<typeof TipoObjetivoEnum>;

/** Un día que existe, "AAAA-MM-DD". El rango (de mañana a 90 días) lo controla `cambios.ts`. */
const fechaVigenciaSchema = z.iso.date("Fecha inválida");

export const actualizarPreciosMasivoSchema = z.object({
  articuloIds: z
    .array(z.number().int().positive())
    .min(1, "Debe seleccionar al menos 1 articulo"),
  objetivo: TipoObjetivoEnum.default("todas_las_listas"),
  listaPrecioId: z.number().int().positive().nullable().optional(),
  tipo: TipoAjustePrecioEnum,
  valor: z
    .number()
    .min(0, "El valor debe ser positivo")
    .max(500, "El incremento no puede superar el 500%"),
  redondear: z.boolean().default(false),
  redondeoTipo: TipoRedondeoEnum.default("none"),
  /** Sin fecha, se aplica en el momento (SPEC-PREC-001 D1). */
  vigenteDesde: fechaVigenciaSchema.nullish(),
  descripcion: z
    .string()
    .trim()
    .max(200, "La descripción puede tener hasta 200 caracteres")
    .nullish()
    .transform((v) => v || null),
  /** "Avisar a mis clientes": solo al programar y solo un proveedor (D10). */
  aviso: audienciaElegidaSchema.optional(),
}).superRefine((d, ctx) => {
  if (d.aviso && !d.vigenteDesde) {
    ctx.addIssue({
      code: "custom",
      path: ["aviso"],
      message: "Solo se puede avisar de un cambio programado: elegí la fecha",
    });
  }
  // Sin este control, se actualizaban todas las listas
  if (d.objetivo === "lista_especifica" && d.listaPrecioId == null) {
    ctx.addIssue({ code: "custom", path: ["listaPrecioId"], message: "Elegí la lista de precios" });
  }
});

export type ActualizarPreciosMasivoInput = z.infer<
  typeof actualizarPreciosMasivoSchema
>;

/** PATCH /api/precios/cambios. */
export const accionCambioPrecioSchema = z.object({
  id: idVinculosSchema,
  accion: z.enum(["CANCELAR", "APLICAR_AHORA"], "Acción inválida"),
});

/** GET /api/precios/cambios. Sin filtros: todos, del más nuevo al más viejo. */
export const filtrosCambiosPrecioSchema = z.object({
  estado: z.enum(["PROGRAMADO", "APLICADO", "CANCELADO"], "Estado inválido").optional(),
  sortBy: z
    .enum(
      ["Id", "numero", "fecha", "descripcion", "articulos", "estado", "fechaCreacion"],
      "Orden inválido",
    )
    .default("numero"),
  sortOrder: z.enum(["asc", "desc"], "Orden inválido").default("desc"),
});
export type FiltrosCambiosPrecio = z.infer<typeof filtrosCambiosPrecioSchema>;

/** Filtro del detalle (`?Id=`). */
export const resultadoCambioPrecioSchema = z
  .enum(["APLICADO", "HABIA_CAMBIADO", "OMITIDO"], "Resultado inválido")
  .optional();
