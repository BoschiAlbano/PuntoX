import { z } from "zod";

/** Un límite del plan: número entero positivo, o null = ilimitado. */
const limite = z
  .number({ message: "El límite debe ser un número" })
  .int({ message: "El límite debe ser un número entero" })
  .min(1, { message: "El límite debe ser al menos 1" })
  .max(1_000_000, { message: "El límite es demasiado alto" })
  .nullable();

/** Límites de un plan. Se guardan como JSON en PlanSaaS.Caracteristicas. */
export const planLimitesSchema = z.object({
  maxSucursales: limite,
  maxUsuarios: limite,
  maxArticulos: limite,
  incluyeAFIP: z.boolean(),
});

export type PlanLimites = z.infer<typeof planLimitesSchema>;

/**
 * Tipos de comercio. Literal local para poder usarlo también en el cliente
 * sin traer el enum generado de Prisma.
 */
export const TIPOS_COMERCIO = ["TIENDA", "PROVEEDOR"] as const;
export type TipoComercioPlan = (typeof TIPOS_COMERCIO)[number];

/** Para qué tipo de comercio es un plan. `null` = sirve para los dos. */
export const tipoComercioPlanSchema = z.enum(TIPOS_COMERCIO, {
  message: "El tipo de comercio no es válido",
});

/**
 * R4 (SPEC-PROV-002): un comercio solo puede tener un plan de su tipo o sin
 * tipo. Devuelve el mensaje de error si el plan no le corresponde, o `null`
 * si es válido.
 */
export function mensajePlanIncompatible(
  tipoComercio: TipoComercioPlan | string | null | undefined,
  tipoPlan: TipoComercioPlan | string | null | undefined,
): string | null {
  if (!tipoPlan || tipoPlan === (tipoComercio ?? "TIENDA")) return null;
  return tipoPlan === "PROVEEDOR"
    ? "Ese plan es para proveedores"
    : "Ese plan es para tiendas";
}

/** Comunicados manuales por día de un plan nuevo si no se indica otro valor. */
export const COMUNICADOS_DIARIOS_DEFECTO = 3;
export const COMUNICADOS_DIARIOS_MAXIMO = 50;

export const createPlanSchema = z.object({
  Nombre: z
    .string({ message: "El nombre es requerido" })
    .trim()
    .min(1, { message: "El nombre es requerido" })
    .max(200, { message: "El nombre no puede exceder los 200 caracteres" }),
  Descripcion: z
    .string()
    .trim()
    .max(800, { message: "La descripción no puede exceder los 800 caracteres" })
    .nullable()
    .optional(),
  CostoMensual: z
    .number({ message: "El costo debe ser un número" })
    .min(0, { message: "El costo no puede ser negativo" })
    .max(99_999_999, { message: "El costo es demasiado alto" }),
  Limites: planLimitesSchema,
  /** Para qué tipo de comercio es el plan; vacío (null) = para los dos. */
  TipoComercio: tipoComercioPlanSchema.nullable().optional(),
  /**
   * Comunicados manuales por día (0 = solo los automáticos). Sin `.default()`:
   * el PATCH reusa este schema y pisaría el valor guardado.
   */
  LimiteComunicadosDiarios: z
    .number({ message: "Los comunicados por día deben ser un número" })
    .int({ message: "Los comunicados por día deben ser un número entero" })
    .min(0, { message: "Los comunicados por día no pueden ser negativos" })
    .max(COMUNICADOS_DIARIOS_MAXIMO, {
      message: `Los comunicados por día no pueden ser más de ${COMUNICADOS_DIARIOS_MAXIMO}`,
    })
    .optional(),
});

export const updatePlanSchema = createPlanSchema.partial().extend({
  Id: z.union([z.number(), z.string().regex(/^\d+$/)]),
});
