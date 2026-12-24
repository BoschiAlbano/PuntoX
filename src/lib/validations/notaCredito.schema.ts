import { z } from "zod";
import { TIPOS_TARJETA, problemasDeLinea, type TipoTarjetaPago } from "@/lib/pagos/medios";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

/** Formas de devolución del dinero de una Nota de Crédito. */
export const FORMAS_DEVOLUCION_NOTA_CREDITO = [
  TIPO_PAGO.CUENTA_CORRIENTE,
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TRANSFERENCIA,
  TIPO_PAGO.TARJETA,
] as const;

export const tipoTarjetaDevolucionSchema = z
  .enum(TIPOS_TARJETA, { message: "El tipo de tarjeta tiene que ser crédito o débito" })
  .nullish();

/** Tarjeta pide crédito o débito, y los demás medios no lo admiten. */
export function controlarTipoTarjetaDevolucion(
  datos: { tipoPago: number; tipoTarjeta?: TipoTarjetaPago | null },
  ctx: z.RefinementCtx,
): void {
  for (const p of problemasDeLinea({ ...datos, monto: 1 }, "NOTA_CREDITO")) {
    if (p.campo !== "tipoTarjeta") continue;
    ctx.addIssue({ code: "custom", path: [p.campo], message: p.mensaje });
  }
}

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
  /** Crédito o débito: obligatorio si se devuelve en tarjeta (SPEC-PAGO-001). */
  tipoTarjeta: tipoTarjetaDevolucionSchema,
  /** Autorizar en ARCA al confirmar; sin el campo, se autoriza (SPEC-FISC-005). */
  solicitarArca: z.boolean().optional(),
}).superRefine(controlarTipoTarjetaDevolucion);
