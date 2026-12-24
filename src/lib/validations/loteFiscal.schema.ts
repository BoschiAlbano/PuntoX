import { z } from "zod";
import { listadoComprobantesSchema } from "./listadoComprobantes.schema";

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

/** Body de `POST /api/facturacion/lotes/verificar`: solo consulta, sin fecha ni tipo. */
export const verificarLoteSchema = crearLoteFiscalSchema.pick({ comprobantesIds: true });

/**
 * Body de `POST /api/facturacion/lotes/previa` (SPEC-FISC-004 PD10 y PD11): los comprobantes
 * marcados, o `filtros` para tomar todos los del listado (hasta el tope de un lote).
 */
export const previaLoteSchema = crearLoteFiscalSchema
  .partial({ comprobantesIds: true })
  .extend({
    accion: z.enum(["autorizar", "verificar"], { message: "Acción no permitida" }),
    filtros: listadoComprobantesSchema.optional(),
  })
  .refine((b) => !!b.comprobantesIds !== !!b.filtros, {
    message: "Elegí comprobantes o usá los filtros del listado",
  });

/** Query de `GET /api/facturacion/lotes`. */
export const listaLotesSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

/** Body de `PATCH /api/facturacion/lotes/[id]`: por ahora, sólo cancelar. */
export const accionLoteFiscalSchema = z
  .object({
    accion: z.literal("cancelar", { message: "Acción no permitida. La única permitida es: cancelar" }),
  })
  .strict();

export type AccionLoteFiscalInput = z.infer<typeof accionLoteFiscalSchema>;
