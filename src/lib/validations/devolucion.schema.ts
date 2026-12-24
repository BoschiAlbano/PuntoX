import { z } from "zod";
import {
  FORMAS_DEVOLUCION_NOTA_CREDITO,
  controlarTipoTarjetaDevolucion,
  tipoTarjetaDevolucionSchema,
} from "@/lib/validations/notaCredito.schema";

/** Pedido de Devolución de un presupuesto o remito (SPEC-COMP-003). Las formas de devolución son las de la Nota de Crédito. */
export const crearDevolucionSchema = z.object({
  comprobanteId: z.coerce.number().int().positive(),
  /** Renglones del comprobante a devolver, con la cantidad de cada uno. */
  items: z
    .array(
      z.object({
        detalleId: z.number().int().positive(),
        cantidad: z.number().positive("La cantidad tiene que ser mayor a cero"),
      }),
    )
    .min(1, "Elegí al menos un producto para devolver")
    .max(500),
  tipoPago: z
    .number()
    .refine(
      (v) => (FORMAS_DEVOLUCION_NOTA_CREDITO as readonly number[]).includes(v),
      { message: "Forma de devolución inválida" },
    ),
  /** Crédito o débito: obligatorio si se devuelve en tarjeta (SPEC-PAGO-001). */
  tipoTarjeta: tipoTarjetaDevolucionSchema,
}).superRefine(controlarTipoTarjetaDevolucion);

/** Consulta de lo devuelto y lo que queda por renglón (`GET ?comprobanteId=`). */
export const consultaDevolucionSchema = z.object({
  comprobanteId: z.coerce
    .number({ message: "comprobanteId inválido" })
    .int("comprobanteId inválido")
    .positive("comprobanteId inválido"),
});
