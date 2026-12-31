/**
 * Validaciones de `/api/calle/*` (SPEC-CALLE-002 §5.2, R2). Los cuerpos son `.strict()`: el
 * teléfono manda artículos y cantidades, nunca precios ni comercios.
 */
import { z } from "zod";
import { CANTIDAD_MAXIMA } from "@/lib/marketplace/publicacion";
import { documentoSchema } from "./documento";
import { cobroSchema, MOTIVOS_NO_ENTREGA, renglonesEntregaSchema } from "./entregas.schema";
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

/** La genera el teléfono, una por envío: reintentar con la misma no lo repite. */
export const claveSchema = z
  .string({ message: "Falta la clave del envío" })
  .regex(/^[\w-]{8,40}$/, { message: "Clave de envío inválida" });

/** Lo que va en todo envío que crea o cambia un pedido. */
const envio = {
  clave: claveSchema,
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

/** "Entregado en el momento" (D9): lo entregado de cada renglón, el cobro y si quiere los papeles. */
export const entregarPedidoSchema = z
  .object({
    accion: z.literal("ENTREGAR", { message: "Acción inválida" }),
    clave: claveSchema,
    renglones: z
      .array(
        z
          .object({
            detalleId: idCalleSchema,
            cantidad: z
              .number({ message: "La cantidad tiene que ser un número" })
              .int({ message: "La cantidad tiene que ser un número entero" })
              .min(0, { message: "La cantidad no puede ser negativa" })
              .max(CANTIDAD_MAXIMA, { message: `La cantidad no puede superar ${CANTIDAD_MAXIMA}` }),
          })
          .strict(),
        { message: "Los renglones tienen que ser una lista" },
      )
      .min(1, { message: "Indicá qué entregaste" })
      .refine((lista) => new Set(lista.map((r) => r.detalleId)).size === lista.length, {
        message: "Hay renglones repetidos",
      }),
    cobro: cobroSchema.nullish().transform((v) => v ?? undefined),
    quierePapeles: z.boolean().default(false),
  })
  .strict();

const papelesEntregadosSchema = z.object({ accion: z.literal("PAPELES_ENTREGADOS") }).strict();

/** PATCH de un pedido: agregar (D12), entregar en el momento (D9) o entregar los papeles (D15). */
export const cambiarPedidoCalleSchema = z.discriminatedUnion(
  "accion",
  [agregarAPedidoSchema, entregarPedidoSchema, papelesEntregadosSchema],
  { message: "Acción inválida" },
);

export const enlaceEntregaSchema = z
  .object({ papel: z.enum(["REMITO", "FACTURA"], { message: "Papel inválido" }) })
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

/* ------------------------------ Reparto y cobros (SPEC-CALLE-003) ------------------------------ */

/** Texto opcional: vacío cuenta como no enviado. */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: `Puede tener hasta ${max} caracteres` })
    .nullish()
    .transform((v) => v || undefined);

const importeSchema = z
  .number({ message: "El monto tiene que ser un número" })
  .multipleOf(0.01, { message: "El monto puede tener hasta 2 decimales" })
  .max(1_000_000_000_000, { message: "El monto es demasiado grande" });
/** Un monto que se cobra, se gasta o se da de cambio. */
export const montoSchema = importeSchema.positive({ message: "El monto tiene que ser mayor a 0" });
/** Efectivo contado: puede ser cero. */
export const efectivoSchema = importeSchema.min(0, { message: "El efectivo no puede ser negativo" });

export const salirSchema = z
  .object({ accion: z.literal("SALIR", { message: "Acción inválida" }) })
  .strict();

const paradaBase = {
  resultado: z.enum(["ENTREGADO", "ENTREGADO_PARCIAL", "NO_ENTREGADO"], {
    message: "Resultado inválido",
  }),
  renglones: renglonesEntregaSchema.optional(),
};

export const marcarParadaCalleSchema = z
  .object({
    ...paradaBase,
    clave: claveSchema,
    motivoNoEntrega: z.enum(MOTIVOS_NO_ENTREGA, { message: "Motivo de no entrega inválido" }).optional(),
    detalle: textoOpcional(500),
    cobro: cobroSchema.nullish().transform((v) => v ?? undefined),
  })
  .strict();

/** `?validar=true`: cuánto hay que cobrar con esas cantidades, sin guardar nada. */
export const montoParadaSchema = z.object(paradaBase).strict();

export const cobroCalleSchema = z
  .object({
    clave: claveSchema,
    clienteId: idCalleSchema,
    /** A cuál se aplica; sin elegir, a lo más viejo. */
    facturaId: idCalleSchema.optional(),
    cobro: cobroSchema,
  })
  .strict();

export const clienteQuerySchema = z.object({ clienteId: idCalleSchema });

export const gastoCalleSchema = z
  .object({
    clave: claveSchema,
    conceptoId: idCalleSchema,
    monto: montoSchema,
    descripcion: textoOpcional(300),
  })
  .strict();

export const rendirSchema = z
  .object({
    accion: z.literal("RENDIR", { message: "Acción inválida" }),
    efectivoContado: efectivoSchema,
  })
  .strict();

/* ------------------------------ Autoventa (SPEC-CALLE-004) ------------------------------ */

const ventaBase = { clienteId: idCalleSchema, renglones: envio.renglones };

export const autoventaSchema = z
  .object({
    ...ventaBase,
    clave: claveSchema,
    condicion: z.enum(["CONTADO", "CTA_CTE"], { message: "Elegí contado o cuenta corriente" }),
    cobro: cobroSchema.nullish().transform((v) => v ?? undefined),
    quierePapeles: z.boolean().default(false),
    /** Obligatorio: si el total ya no es ese, no se registra */
    totalVisto: z.number({ message: "Falta el total" }).min(0),
    ubicacion: ubicacionTelefonoSchema.optional(),
  })
  .strict();

/** `?validar=true` */
export const validarAutoventaSchema = z.object(ventaBase).strict();

export const articulosAutoventaSchema = articulosCalleSchema.omit({ repetir: true });

const textoObligatorio = (falta: string, max: number) =>
  z
    .string({ message: falta })
    .trim()
    .min(1, { message: falta })
    .max(max, { message: `Puede tener hasta ${max} caracteres` });

export const altaRapidaSchema = z
  .object({
    clave: claveSchema,
    nombre: textoObligatorio("Escribí el nombre", 200),
    direccion: textoObligatorio("Escribí la dirección", 400),
    localidadId: idCalleSchema,
    telefono: textoOpcional(25),
    documento: documentoSchema.nullish().transform((v) => v || undefined),
    /** Sin elegir, Consumidor Final */
    condicionIvaId: idCalleSchema.optional(),
    /** Ya hay uno con el mismo nombre en la localidad y es otro */
    confirmarParecido: z.boolean().default(false),
  })
  .strict();

export type AutoventaInput = z.output<typeof autoventaSchema>;
export type ValidarAutoventaInput = z.output<typeof validarAutoventaSchema>;
export type AltaRapidaInput = z.output<typeof altaRapidaSchema>;
export type MarcarParadaCalleInput = z.output<typeof marcarParadaCalleSchema>;
export type MontoParadaInput = z.output<typeof montoParadaSchema>;
export type CobroCalleInput = z.output<typeof cobroCalleSchema>;
export type GastoCalleInput = z.output<typeof gastoCalleSchema>;
export type PedidoCalleInput = z.output<typeof pedidoCalleSchema>;
export type EntregarPedidoInput = z.output<typeof entregarPedidoSchema>;
export type AgregarAPedidoInput = z.output<typeof agregarAPedidoSchema>;
export type UbicacionTelefono = z.output<typeof ubicacionTelefonoSchema>;
export type RegistrarVisitaInput = z.output<typeof registrarVisitaSchema>;
export type GuardarUbicacionInput = z.output<typeof guardarUbicacionSchema>;
