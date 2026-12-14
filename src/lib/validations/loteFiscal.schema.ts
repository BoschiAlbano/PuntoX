import { z } from "zod";

/** Tope de comprobantes por lote: con más, el lote tardaría demasiados tramos. */
export const MAX_COMPROBANTES_POR_LOTE = 500;

/** Facturas A, B y C: los únicos tipos entre los que se puede cambiar en un lote. */
export const TIPOS_FACTURA_LOTE = [1, 2, 3] as const;

/**
 * Body de `POST /api/facturacion/electronica/bulk-reprocesar` (SPEC-FISC-003 T09).
 * `fecha` (AAAA-MM-DD) y `tipoComprobante` son opcionales y se aplican a todo el lote.
 * El comercio sale de la sesión, nunca del body.
 */
export const crearLoteFiscalSchema = z.object({
  comprobantesIds: z
    .array(
      z.union([
        z.number().int().positive(),
        z.string().regex(/^\d{1,18}$/, "Id de comprobante inválido"),
      ]),
      { message: "Debe proporcionar una lista de IDs de comprobantes" },
    )
    .min(1, "Debe proporcionar una lista de IDs de comprobantes")
    .max(
      MAX_COMPROBANTES_POR_LOTE,
      `Un lote admite hasta ${MAX_COMPROBANTES_POR_LOTE} comprobantes`,
    ),
  fecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida. Debe ser en formato YYYY-MM-DD")
    .nullish()
    .or(z.literal("")),
  tipoComprobante: z
    .coerce.number()
    .int()
    .refine((tipo) => (TIPOS_FACTURA_LOTE as readonly number[]).includes(tipo), {
      message: "El tipo de comprobante debe ser Factura A, B o C",
    })
    .nullish()
    .or(z.literal("")),
});

export type CrearLoteFiscalInput = z.infer<typeof crearLoteFiscalSchema>;

/** Body de `PATCH /api/facturacion/lotes/[id]`: por ahora, sólo cancelar. */
export const accionLoteFiscalSchema = z
  .object({
    accion: z.literal("cancelar", { message: "Acción no permitida. La única permitida es: cancelar" }),
  })
  .strict();

export type AccionLoteFiscalInput = z.infer<typeof accionLoteFiscalSchema>;
