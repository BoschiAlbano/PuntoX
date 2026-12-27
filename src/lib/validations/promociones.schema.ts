/**
 * Validaciones de las promociones del proveedor (SPEC-PROV-013). Lo que depende de la base o del
 * día de hoy (artículos publicados, audiencia, fecha de inicio) se controla en `lib/promociones`.
 */
import { z } from "zod";
import { AUDIENCIAS_CON_REFS, REFS_AUDIENCIA_MAX } from "./comunicados.schema";
import { idVinculosSchema } from "./vinculos.schema";

export const NOMBRE_PROMOCION_MAX = 80;
export const ARTICULOS_PROMOCION_MAX = 200;
export const PORCENTAJE_PROMOCION_MIN = 1;
export const PORCENTAJE_PROMOCION_MAX = 90;

/** Audiencias de una promoción (D2): solo clientes. */
export const AUDIENCIAS_PROMOCION = ["CLIENTES", "ZONAS", "LOCALIDADES", "LISTA_PRECIO"] as const;

export const ESTADOS_PROMOCION = [
  "PROGRAMADA",
  "VIGENTE",
  "AGOTADA",
  "PAUSADA",
  "TERMINADA",
] as const;

const hastaDosDecimales = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-4;
const sinRepetir = (ids: string[]) => new Set(ids).size === ids.length;

const tope = z
  .number({ message: "El tope tiene que ser un número" })
  .int("El tope tiene que ser un número entero")
  .positive("El tope tiene que ser mayor a 0")
  .max(999_999_999, "El tope es demasiado grande")
  .nullable()
  .default(null);

const camposAlcance = {
  fechaDesde: z.iso.date({ message: "Elegí desde qué día vale" }),
  fechaHasta: z.iso.date({ message: "Elegí hasta qué día vale" }),
  audiencia: z.enum(AUDIENCIAS_PROMOCION, { message: "Elegí para quién es la promoción" }),
  audienciaRefIds: z
    .array(idVinculosSchema)
    .max(REFS_AUDIENCIA_MAX, `Podés elegir hasta ${REFS_AUDIENCIA_MAX}`)
    .refine(sinRepetir, { message: "Hay elementos repetidos" })
    .default([]),
};

const camposPromocion = {
  nombre: z
    .string({ message: "Escribí un nombre" })
    .trim()
    .min(1, "Escribí un nombre")
    .max(NOMBRE_PROMOCION_MAX, `El nombre puede tener hasta ${NOMBRE_PROMOCION_MAX} caracteres`),
  tipo: z.enum(["PORCENTAJE", "PRECIO_ESPECIAL"], { message: "Elegí un tipo de promoción" }),
  porcentaje: z
    .number({ message: "El porcentaje tiene que ser un número" })
    .min(PORCENTAJE_PROMOCION_MIN, `El porcentaje va de ${PORCENTAJE_PROMOCION_MIN} a ${PORCENTAJE_PROMOCION_MAX}`)
    .max(PORCENTAJE_PROMOCION_MAX, `El porcentaje va de ${PORCENTAJE_PROMOCION_MIN} a ${PORCENTAJE_PROMOCION_MAX}`)
    .refine(hastaDosDecimales, { message: "El porcentaje puede tener hasta 2 decimales" })
    .nullable()
    .default(null),
  articulos: z
    .array(
      z.strictObject({
        articuloId: idVinculosSchema,
        precioEspecial: z
          .number({ message: "El precio especial tiene que ser un número" })
          .positive("El precio especial tiene que ser mayor a 0")
          .max(999_999_999_999, "El precio especial es demasiado grande")
          .refine(hastaDosDecimales, { message: "El precio puede tener hasta 2 decimales" })
          .nullable()
          .default(null),
      }),
    )
    .min(1, "Elegí al menos un artículo")
    .max(ARTICULOS_PROMOCION_MAX, `Podés elegir hasta ${ARTICULOS_PROMOCION_MAX} artículos`)
    .refine((a) => sinRepetir(a.map((x) => x.articuloId)), { message: "Hay artículos repetidos" }),
  ...camposAlcance,
  topePorPedido: tope,
  topeTotal: tope,
  /**
   * Día del aviso a los seguidores (D11); hoy = enseguida. `null` = sin aviso. Al editar, omitido
   * deja el que está, que se mueve solo si cambia el inicio.
   */
  avisarEl: z.iso.date({ message: "Elegí qué día sale el aviso" }).nullable().optional(),
};

interface Alcance {
  fechaDesde: string;
  fechaHasta: string;
  audiencia: (typeof AUDIENCIAS_PROMOCION)[number];
  audienciaRefIds: string[];
}

function controlarAlcance(d: Alcance, ctx: z.RefinementCtx) {
  // "AAAA-MM-DD" se compara bien como texto
  if (d.fechaHasta < d.fechaDesde) {
    ctx.addIssue({
      code: "custom",
      path: ["fechaHasta"],
      message: "El último día no puede ser anterior al primero",
    });
  }
  const llevaRefs = (AUDIENCIAS_CON_REFS as readonly string[]).includes(d.audiencia);
  if (llevaRefs !== d.audienciaRefIds.length > 0) {
    ctx.addIssue({
      code: "custom",
      path: ["audienciaRefIds"],
      message: "Elegí las localidades, zonas o listas solo cuando la audiencia las necesita",
    });
  }
}

function controlarPromocion(
  d: Alcance & {
    tipo: "PORCENTAJE" | "PRECIO_ESPECIAL";
    porcentaje: number | null;
    articulos: { precioEspecial: number | null }[];
  },
  ctx: z.RefinementCtx,
) {
  controlarAlcance(d, ctx);
  const error = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  if (d.tipo === "PORCENTAJE") {
    if (d.porcentaje === null) error("porcentaje", "Indicá el porcentaje");
    if (d.articulos.some((a) => a.precioEspecial !== null)) {
      error("articulos", "Una promoción con porcentaje no lleva precios especiales");
    }
  } else {
    if (d.porcentaje !== null) error("porcentaje", "Una promoción con precio especial no lleva porcentaje");
    if (d.articulos.some((a) => a.precioEspecial === null)) {
      error("articulos", "Indicá el precio especial de cada artículo");
    }
  }
}

/** POST /api/portal-proveedor/promociones. */
export const promocionSchema = z.strictObject(camposPromocion).superRefine(controlarPromocion);

export type PromocionInput = z.infer<typeof promocionSchema>;

/**
 * PATCH /api/portal-proveedor/promociones. `EDITAR` manda la promoción completa: un tope omitido
 * queda sin tope. `Id` va con mayúscula porque así lo agrega `GenericCrud`.
 */
export const patchPromocionSchema = z.discriminatedUnion(
  "accion",
  [
    z
      .strictObject({ Id: idVinculosSchema, accion: z.literal("EDITAR"), ...camposPromocion })
      .superRefine(controlarPromocion),
    z.strictObject({ Id: idVinculosSchema, accion: z.literal("PAUSAR") }),
    z.strictObject({ Id: idVinculosSchema, accion: z.literal("REANUDAR") }),
    z.strictObject({ Id: idVinculosSchema, accion: z.literal("TERMINAR") }),
  ],
  { message: "Acción inválida" },
);

/** POST /api/portal-proveedor/promociones/superposiciones. */
export const superposicionesSchema = z
  .strictObject({
    articuloIds: z
      .array(idVinculosSchema)
      .min(1, "Elegí al menos un artículo")
      .max(ARTICULOS_PROMOCION_MAX, `Podés elegir hasta ${ARTICULOS_PROMOCION_MAX} artículos`)
      .refine(sinRepetir, { message: "Hay artículos repetidos" }),
    ...camposAlcance,
    /** La promoción que se está editando. */
    excluirId: idVinculosSchema.nullable().default(null),
  })
  .superRefine(controlarAlcance);

export type SuperposicionesInput = z.infer<typeof superposicionesSchema>;

/** Filtros y orden del listado. Vacío = todas, de la más nueva a la más vieja. */
export const filtrosPromocionesSchema = z.object({
  estado: z.enum(ESTADOS_PROMOCION, { message: "Estado inválido" }).optional(),
  sortBy: z
    .enum(["Id", "nombre", "fechaDesde", "fechaHasta"], { message: "Orden inválido" })
    .default("Id"),
  sortOrder: z.enum(["asc", "desc"], { message: "Orden inválido" }).default("desc"),
});
