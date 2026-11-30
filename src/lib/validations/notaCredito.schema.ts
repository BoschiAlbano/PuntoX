import { z } from "zod";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

/** Formas de devolución del dinero de una Nota de Crédito. */
export const FORMAS_DEVOLUCION_NOTA_CREDITO = [
  TIPO_PAGO.CUENTA_CORRIENTE,
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TRANSFERENCIA,
  TIPO_PAGO.TARJETA,
] as const;

export const crearNotaCreditoSchema = z.object({
  facturaId: z.coerce.number().int().positive(),
  /** Renglones de la factura a acreditar, con la cantidad de cada uno. */
  items: z
    .array(
      z.object({
        detalleId: z.number().int().positive(),
        cantidad: z.number().positive("La cantidad tiene que ser mayor a cero"),
      }),
    )
    .min(1, "Elegí al menos un producto para acreditar")
    .max(500),
  tipoPago: z
    .number()
    .refine(
      (v) => (FORMAS_DEVOLUCION_NOTA_CREDITO as readonly number[]).includes(v),
      { message: "Forma de devolución inválida" },
    ),
});
