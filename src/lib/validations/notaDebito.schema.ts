import { z } from "zod";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

/** Alícuotas de IVA para una Nota de Débito A o B (la C no discrimina IVA). */
export const ALICUOTAS_NOTA_DEBITO = [21, 10.5, 27] as const;

/** Formas de cobro de una Nota de Débito. */
export const FORMAS_COBRO_NOTA_DEBITO = [
  TIPO_PAGO.CUENTA_CORRIENTE,
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TRANSFERENCIA,
] as const;

export const crearNotaDebitoSchema = z.object({
  facturaId: z.coerce.number().int().positive(),
  concepto: z
    .string()
    .trim()
    .min(3, "Escribí el concepto (ej. Intereses por pago fuera de término)")
    .max(200, "El concepto puede tener hasta 200 caracteres"),
  /** Importe final, IVA incluido. Se redondea a centavos. */
  importe: z
    .number({ message: "Ingresá el importe" })
    .positive("El importe tiene que ser mayor a cero")
    .max(999_999_999, "Importe demasiado alto")
    .transform((v) => Math.round(v * 100) / 100),
  /** Se ignora si la factura es C. */
  alicuotaIva: z
    .number()
    .refine((v) => (ALICUOTAS_NOTA_DEBITO as readonly number[]).includes(v), {
      message: "Alícuota de IVA inválida",
    })
    .default(21),
  tipoPago: z
    .number()
    .refine((v) => (FORMAS_COBRO_NOTA_DEBITO as readonly number[]).includes(v), {
      message: "Forma de cobro inválida",
    }),
  /** Autorizar en ARCA al confirmar; sin el campo, se autoriza (SPEC-FISC-005). */
  solicitarArca: z.boolean().optional(),
});

export type CrearNotaDebitoInput = z.input<typeof crearNotaDebitoSchema>;
