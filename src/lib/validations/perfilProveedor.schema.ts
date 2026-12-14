import { z } from "zod";

/** Largo máximo de la descripción (coincide con `PerfilProveedor.Descripcion`). */
export const DESCRIPCION_PERFIL_MAX = 1000;

/**
 * Cuerpo del PATCH del perfil del proveedor (SPEC-PROV-002 D8).
 * `.strict()`: cualquier campo de más (por ejemplo `tenantId`) se rechaza, así
 * el comercio sale siempre de la sesión (R7). Hace falta al menos un campo.
 */
export const perfilProveedorSchema = z
  .object({
    descripcion: z
      .string({ message: "La descripción debe ser un texto" })
      .trim()
      .max(DESCRIPCION_PERFIL_MAX, {
        message: `La descripción no puede exceder los ${DESCRIPCION_PERFIL_MAX} caracteres`,
      })
      // Vacía (o solo espacios) borra la descripción
      .transform((valor) => (valor === "" ? null : valor))
      .nullable()
      .optional(),
    depositoPedidosId: z
      .number({ message: "El depósito de pedidos debe ser un número" })
      .int({ message: "El depósito de pedidos no es válido" })
      .positive({ message: "El depósito de pedidos no es válido" })
      .optional(),
  })
  .strict()
  .refine(
    (datos) => datos.descripcion !== undefined || datos.depositoPedidosId !== undefined,
    { message: "Indicá al menos un dato para actualizar" },
  );

export type PerfilProveedorInput = z.infer<typeof perfilProveedorSchema>;
