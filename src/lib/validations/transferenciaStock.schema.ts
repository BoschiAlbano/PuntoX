import { z } from "zod";
import { redondearCantidad } from "@/lib/stock/cantidad";

/** Tope de renglones por transferencia (SPEC-STOCK-001, PD8). */
export const MAX_RENGLONES_TRANSFERENCIA = 300;

const MAX_CANTIDAD = 999_999_999;
const idSchema = z.number().int().positive();

/** Se redondea a 3 decimales antes de exigir que sea mayor a 0 (SPEC-STOCK-002). */
const cantidadSchema = z
  .number("La cantidad tiene que ser un número")
  .overwrite(redondearCantidad)
  .positive("La cantidad tiene que ser mayor a 0")
  .max(MAX_CANTIDAD, "La cantidad es demasiado grande");

const observacionSchema = z
  .string()
  .trim()
  .max(500, "La observación puede tener hasta 500 caracteres")
  .nullish()
  .transform((v) => v || null);

const sinRepetidos = (renglones: { articuloId: number }[]) =>
  new Set(renglones.map((r) => r.articuloId)).size === renglones.length;

const renglonesSchema = z
  .array(z.object({ articuloId: idSchema, cantidad: cantidadSchema }))
  .min(1, "Agregá al menos un artículo")
  .max(MAX_RENGLONES_TRANSFERENCIA, `Una transferencia puede tener hasta ${MAX_RENGLONES_TRANSFERENCIA} artículos`)
  .refine(sinRepetidos, "Hay un artículo repetido: dejalo en un solo renglón");

const datosBorrador = {
  sucursalDestinoId: idSchema,
  observacion: observacionSchema,
  renglones: renglonesSchema,
};

/** `POST /api/sucursales/transferencias`: crear el borrador. */
export const crearTransferenciaSchema = z.object(datosBorrador);

/** `PATCH /api/sucursales/transferencias/[id]`. */
export const accionTransferenciaSchema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("EDITAR"), ...datosBorrador }),
  z.object({ accion: z.literal("ENVIAR") }),
  z.object({
    accion: z.literal("RECIBIR"),
    observacion: observacionSchema,
    renglones: z
      .array(
        z.object({
          articuloId: idSchema,
          cantidadRecibida: z
            .number("La cantidad recibida tiene que ser un número")
            .overwrite(redondearCantidad)
            .min(0, "La cantidad recibida no puede ser negativa")
            .max(MAX_CANTIDAD, "No podés recibir más de lo enviado"),
        }),
      )
      .min(1, "Faltan las cantidades recibidas")
      .max(MAX_RENGLONES_TRANSFERENCIA)
      .refine(sinRepetidos, "Hay un artículo repetido"),
  }),
  z.object({ accion: z.literal("ANULAR") }),
]);

export type DatosBorrador = z.output<typeof crearTransferenciaSchema>;
export type AccionTransferencia = z.output<typeof accionTransferenciaSchema>;
export type DatosRecepcion = Omit<Extract<AccionTransferencia, { accion: "RECIBIR" }>, "accion">;
