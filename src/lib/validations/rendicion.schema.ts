/** Validaciones de `/api/rendiciones/*` (SPEC-CALLE-003 §5.2). */
import { z } from "zod";
import { efectivoSchema, idCalleSchema, montoSchema } from "./calle.schema";

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: `Puede tener hasta ${max} caracteres` })
    .nullish()
    .transform((v) => v || undefined);

export const ESTADOS_RENDICION = ["ABIERTA", "ENTREGADA", "RECIBIDA"] as const;

/** `?estado=ENTREGADA,ABIERTA`; sin mandar, lo que falta recibir. */
export const listarRendicionesSchema = z.object({
  estado: z
    .string()
    .default("ENTREGADA,ABIERTA")
    .transform((v) => [...new Set(v.split(",").filter(Boolean))])
    .pipe(z.array(z.enum(ESTADOS_RENDICION, { message: "Estado inválido" })).min(1)),
  /** Solo cuántas hay, para el número del menú: `{ total }`. */
  soloCantidad: z.literal("true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const recibirRendicionSchema = z
  .object({
    id: idCalleSchema,
    accion: z.literal("RECIBIR", { message: "Acción inválida" }),
    efectivoRecibido: efectivoSchema,
    /** Lo esperado que vio en pantalla: si cambió, 409. Puede ser negativo si se anuló un cobro. */
    efectivoEsperado: z.number({ message: "Falta el efectivo esperado" }),
    /** Cada cheque (¿lo entregó?) y cada transferencia (¿se acreditó?) */
    medios: z
      .array(z.object({ formaPagoId: idCalleSchema, confirmado: z.boolean() }).strict())
      .max(2000)
      .default([]),
    observacion: texto(500),
    /** Obligatorio si la persona no la rindió (PQ3). */
    motivoSinRendir: texto(300),
  })
  .strict();

export const darCambioSchema = z.object({ usuarioId: idCalleSchema, monto: montoSchema }).strict();

export const anularCobroSchema = z
  .object({
    accion: z.literal("ANULAR", { message: "Acción inválida" }),
    motivo: z
      .string({ message: "Escribí el motivo" })
      .trim()
      .min(3, { message: "Escribí el motivo" })
      .max(300, { message: "Puede tener hasta 300 caracteres" }),
  })
  .strict();

export type RecibirRendicionInput = z.output<typeof recibirRendicionSchema>;
