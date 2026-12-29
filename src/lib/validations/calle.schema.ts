/**
 * Validaciones de `/api/calle/*` (SPEC-CALLE-002 §5.2, R2). Los cuerpos son `.strict()`: el
 * teléfono manda artículos y cantidades, nunca precios ni comercios.
 */
import { z } from "zod";
import { condicionPagoSchema, formaEntregaSchema, renglonesSchema } from "./pedido.schema";

/** Query param vacío ("?q=") cuenta como no enviado. */
const opcional = <T extends z.ZodType>(esquema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), esquema.optional());

export const idCalleSchema = z
  .union([z.number(), z.string().regex(/^\d+$/)], { message: "Id inválido" })
  .transform(Number)
  .pipe(
    z
      .number()
      .int({ message: "Id inválido" })
      .positive({ message: "Id inválido" })
      .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  );

/** Buscar en toda la cartera ("Fuera de ruta" y la pestaña Clientes). */
export const buscarClientesSchema = z.object({
  q: opcional(z.string().trim().max(100, { message: "La búsqueda es demasiado larga" })),
  page: opcional(z.coerce.number().int().min(1)).transform((v) => v ?? 1),
  limit: opcional(z.coerce.number().int().min(1).max(50)).transform((v) => v ?? 20),
});

/* ------------------------------ Visitas ------------------------------ */

const coordenadas = {
  latitud: z.number({ message: "Ubicación inválida" }).min(-90).max(90),
  longitud: z.number({ message: "Ubicación inválida" }).min(-180).max(180),
  /** Margen de error que informa el teléfono, en metros. */
  precision: z.number().min(0).optional(),
};
export const ubicacionTelefonoSchema = z.object(coordenadas).strict();

/** Los que elige una persona: `CON_PEDIDO` lo pone solo el envío de un pedido. */
export const RESULTADOS_MANUALES = ["SIN_PEDIDO", "CERRADO", "NO_ATENDIO"] as const;
export const MOTIVOS_SIN_PEDIDO = [
  "TIENE_STOCK",
  "SIN_DINERO",
  "COMPRA_A_OTRO",
  "PRECIO",
  "OTRO",
] as const;

export const registrarVisitaSchema = z
  .object({
    clienteId: idCalleSchema,
    /** Sin resultado, solo cambia las notas o la foto de la visita de hoy. */
    resultado: z.enum(RESULTADOS_MANUALES, { message: "Elegí el resultado de la visita" }).optional(),
    motivo: z.enum(MOTIVOS_SIN_PEDIDO, { message: "Elegí por qué no pidió" }).optional(),
    /** `null` o vacío las borra; sin mandar, quedan como estaban. */
    notas: z
      .string()
      .trim()
      .max(500, { message: "Las notas pueden tener hasta 500 caracteres" })
      .transform((v) => v || null)
      .nullable()
      .optional(),
    ubicacion: ubicacionTelefonoSchema.optional(),
    quitarFoto: z.boolean().optional(),
  })
  .strict()
  .refine((d) => d.resultado !== "SIN_PEDIDO" || d.motivo !== undefined, {
    message: "Elegí por qué no pidió",
    path: ["motivo"],
  })
  .refine((d) => d.motivo === undefined || d.resultado === "SIN_PEDIDO", {
    message: "El motivo es solo para una visita sin pedido",
    path: ["motivo"],
  });

export const guardarUbicacionSchema = z
  .object({ ...coordenadas, reemplazar: z.boolean().optional() })
  .strict();

/* ------------------------------ Pedidos ------------------------------ */

/** Lo que va en todo envío que crea o cambia un pedido. */
const envio = {
  /** La genera el teléfono, una por envío: reintentar con la misma no lo repite. */
  clave: z
    .string({ message: "Falta la clave del envío" })
    .regex(/^[\w-]{8,40}$/, { message: "Clave de envío inválida" }),
  renglones: renglonesSchema.refine((lista) => lista.length > 0, {
    message: "El pedido no tiene artículos",
  }),
  /** El total que muestra el teléfono, solo para comparar. */
  totalVisto: z.number({ message: "El total tiene que ser un número" }).min(0).optional(),
  ubicacion: ubicacionTelefonoSchema.optional(),
};

export const pedidoCalleSchema = z
  .object({
    ...envio,
    clienteId: idCalleSchema,
    condicionPago: condicionPagoSchema,
    formaEntrega: formaEntregaSchema.default("REPARTO"),
    notas: z
      .string()
      .trim()
      .max(500, { message: "Las notas pueden tener hasta 500 caracteres" })
      .optional()
      .transform((v) => v || undefined),
  })
  .strict();

export const agregarAPedidoSchema = z
  .object({ ...envio, accion: z.literal("AGREGAR", { message: "Acción inválida" }) })
  .strict();

/** `?validar=true`: devuelve precios, disponible y motivos sin guardar. */
export const validarQuerySchema = z.object({
  validar: opcional(z.enum(["true", "false"])).transform((v) => v === "true"),
});

export const misPedidosSchema = buscarClientesSchema.omit({ q: true });

/** Artículos para un cliente: los que coinciden con `q`, o los de su último pedido facturado. */
export const articulosCalleSchema = z.object({
  clienteId: idCalleSchema,
  q: opcional(z.string().trim().max(100, { message: "La búsqueda es demasiado larga" })),
  repetir: opcional(z.enum(["true", "false"])).transform((v) => v === "true"),
});

export type PedidoCalleInput = z.output<typeof pedidoCalleSchema>;
export type AgregarAPedidoInput = z.output<typeof agregarAPedidoSchema>;
export type UbicacionTelefono = z.output<typeof ubicacionTelefonoSchema>;
export type RegistrarVisitaInput = z.output<typeof registrarVisitaSchema>;
export type GuardarUbicacionInput = z.output<typeof guardarUbicacionSchema>;
