import { z } from "zod";
import { ACCIONES_RESOLUCION, MOTIVO_MAX, MOTIVO_MIN } from "@/lib/facturacion/accionesResolucion";

/**
 * Body de `POST /api/facturacion/electronica/[id]/resolver` (SPEC-FISC-003 T08).
 * Motivo obligatorio y una de las acciones permitidas; cualquier otro campo se rechaza
 * (no se aceptan CAE, importes ni nada que altere el comprobante).
 */
export const resolverInconsistenciaSchema = z
  .object({
    motivo: z
      .string({ message: "El motivo es obligatorio" })
      .trim()
      .min(MOTIVO_MIN, `El motivo debe tener al menos ${MOTIVO_MIN} caracteres`)
      .max(MOTIVO_MAX, `El motivo no puede superar los ${MOTIVO_MAX} caracteres`),
    accion: z.enum(ACCIONES_RESOLUCION, {
      message: `Acción no permitida. Las permitidas son: ${ACCIONES_RESOLUCION.join(", ")}`,
    }),
  })
  .strict();

export type ResolverInconsistenciaInput = z.infer<typeof resolverInconsistenciaSchema>;
