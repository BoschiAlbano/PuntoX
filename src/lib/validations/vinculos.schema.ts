/**
 * Validaciones de las rutas del proveedor para vínculos e invitaciones
 * (SPEC-PROV-003, D3, D8, D9). Todos los cuerpos son `.strict()`: ningún campo de
 * más, en particular ningún tenant (R1).
 */
import { z } from "zod";
import { diasPlazoPagoSchema } from "./cliente.schema";

/** Id numérico que llega como número o como texto (body o query). */
export const idVinculosSchema = z
  .union([z.number(), z.string()], { message: "Id inválido" })
  .transform((valor) => String(valor).trim())
  .pipe(z.string().regex(/^[1-9]\d{0,17}$/, { message: "Id inválido" }));

/** Estados del vínculo, en el mismo orden que el enum de Prisma. */
export const ESTADOS_VINCULO = [
  "PENDIENTE",
  "APROBADO",
  "RECHAZADO",
  "SUSPENDIDO",
  "BLOQUEADO",
  "CANCELADO",
] as const;

/** Acciones que puede hacer el proveedor sobre un vínculo (D2, D8, D9). */
export const ACCIONES_PROVEEDOR = [
  "APROBAR",
  "RECHAZAR",
  "SUSPENDER",
  "BLOQUEAR",
  "REACTIVAR",
] as const;

/** Canales de la invitación (D3). */
export const CANALES_INVITACION = ["WHATSAPP", "EMAIL", "LINK"] as const;

/** Largo máximo del motivo y del mensaje (`VarChar(500)`). */
export const MOTIVO_VINCULO_MAX = 500;

/**
 * `?estado=` del listado: uno o varios separados por coma ("APROBADO,SUSPENDIDO").
 * Devuelve la lista sin repetidos; vacío o ausente = todos.
 */
export const estadosQuerySchema = z
  .string()
  .transform((valor) =>
    [...new Set(valor.split(",").map((e) => e.trim().toUpperCase()).filter(Boolean))],
  )
  .pipe(z.array(z.enum(ESTADOS_VINCULO, { message: "Estado inválido" })));

/** Condiciones comerciales del cliente al aprobar (D8, Q2): campos de `Persona_Cliente`. */
export const condicionesVinculoSchema = z
  .object({
    listaPrecioId: idVinculosSchema.nullable().optional(),
    activarCtaCte: z.boolean({ message: "La cuenta corriente debe ser sí o no" }).optional(),
    tieneLimiteCompra: z.boolean({ message: "El límite de compra debe ser sí o no" }).optional(),
    montoMaximoCtaCte: z
      .number({ message: "El límite de cuenta corriente debe ser un número" })
      .min(0, "El límite de cuenta corriente no puede ser negativo")
      .max(999_999_999_999, "El límite de cuenta corriente excede el máximo")
      .optional(),
    diasPlazoPago: diasPlazoPagoSchema,
  })
  .strict();

/** Datos que completa el proveedor al crear el cliente desde la tienda (D13). */
const crearClienteSchema = z
  .object({
    mail: z.string().trim().max(250).email("Email inválido").optional(),
    localidadId: idVinculosSchema.optional(),
    condicionIvaId: idVinculosSchema.optional(),
  })
  .strict();

/** Cliente al aprobar: uno existente o crear uno nuevo con los datos de la tienda. */
const clienteAprobacionSchema = z.union([
  z.object({ personaClienteId: idVinculosSchema }).strict(),
  z
    .object({
      // `crear: true` equivale a crear sin completar nada
      crear: z.union([
        z.literal(true).transform((): z.infer<typeof crearClienteSchema> => ({})),
        crearClienteSchema,
      ]),
    })
    .strict(),
]);

/**
 * Cuerpo del PATCH de vínculos: `{ id, accion, motivo?, cliente?, condiciones? }`.
 * `cliente` solo se usa con APROBAR (la ruta lo exige); `motivo` con SUSPENDER y
 * BLOQUEAR es obligatorio (lo controla la ruta con `motivoObligatorio`).
 */
export const patchVinculoSchema = z
  .object({
    id: idVinculosSchema,
    accion: z.enum(ACCIONES_PROVEEDOR, { message: "Acción inválida" }),
    motivo: z
      .string({ message: "El motivo debe ser un texto" })
      .trim()
      .max(MOTIVO_VINCULO_MAX, {
        message: `El motivo no puede exceder los ${MOTIVO_VINCULO_MAX} caracteres`,
      })
      .optional(),
    cliente: clienteAprobacionSchema.optional(),
    condiciones: condicionesVinculoSchema.optional(),
  })
  .strict();

/** Cuerpo del POST de invitaciones: `{ personaClienteId, canal }` (D3). */
export const crearInvitacionSchema = z
  .object({
    personaClienteId: idVinculosSchema,
    canal: z.enum(CANALES_INVITACION, { message: "Canal inválido" }),
  })
  .strict();

export type PatchVinculoInput = z.infer<typeof patchVinculoSchema>;
export type CrearInvitacionInput = z.infer<typeof crearInvitacionSchema>;
