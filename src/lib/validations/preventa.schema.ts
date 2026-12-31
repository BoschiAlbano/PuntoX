/**
 * Validaciones de la preventa (SPEC-CALLE-001 §5.2, R5). Los cuerpos son `.strict()`: ningún
 * campo de más, en particular ningún comercio (R4), que sale siempre de la sesión.
 */
import { z } from "zod";
import { FRECUENCIAS } from "@/lib/preventa/ruta";
import { fechaArgentina, fechaStringADb, sumarDias } from "@/lib/utils/rangoFechas";
import { claveSchema } from "./calle.schema";
import { CANTIDAD_MAXIMA } from "@/lib/marketplace/publicacion";
import { renglonesSchema } from "./pedido.schema";

/** Tope de clientes de una acción masiva (PD7). */
export const MAX_CLIENTES_POR_ACCION = 2000;
/** Tope de filas de un listado: lo que pide "Todas" en las tablas. */
const MAX_FILAS = 9999;

/** Query param vacío ("?q=") cuenta como no enviado. */
const opcional = <T extends z.ZodType>(esquema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), esquema.optional());

const idSchema = z
  .union([z.number(), z.string().regex(/^\d+$/)], { message: "Id inválido" })
  .transform(Number)
  .pipe(
    z
      .number()
      .int({ message: "Id inválido" })
      .positive({ message: "Id inválido" })
      .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  );

const diaSchema = z
  .number({ message: "Los días van de 1 (lunes) a 7 (domingo)" })
  .int({ message: "Los días van de 1 (lunes) a 7 (domingo)" })
  .min(1, { message: "Los días van de 1 (lunes) a 7 (domingo)" })
  .max(7, { message: "Los días van de 1 (lunes) a 7 (domingo)" });

/** Días de visita, siempre ordenados: así se comparan los del cliente con los de su zona. */
const diasSchema = z
  .array(diaSchema, { message: "Los días de visita tienen que ser una lista" })
  .refine((d) => new Set(d).size === d.length, { message: "Hay días de visita repetidos" })
  .transform((d) => [...d].sort((a, b) => a - b));

const frecuenciaSchema = z
  .number({ message: "La frecuencia tiene que ser cada 1, 2 o 4 semanas" })
  .refine((f) => (FRECUENCIAS as readonly number[]).includes(f), {
    message: "La frecuencia tiene que ser cada 1, 2 o 4 semanas",
  });

const fechaSchema = z.string({ message: "La fecha tiene que ser AAAA-MM-DD" }).refine(
  (v) => {
    try {
      fechaStringADb(v);
      return true;
    } catch {
      return false;
    }
  },
  { message: "La fecha no es válida (AAAA-MM-DD)" },
);

/** Texto opcional: vacío se guarda como `null`. */
const textoOpcional = (max: number, que: string) =>
  z
    .string()
    .trim()
    .max(max, { message: `${que} no puede exceder los ${max} caracteres` })
    .nullable()
    .transform((v) => v || null);

const listado = {
  Id: opcional(idSchema),
  q: opcional(z.string().trim().max(100, { message: "La búsqueda es demasiado larga" })),
  page: z.coerce.number({ message: "Página inválida" }).int().min(1).default(1),
  limit: z.coerce.number({ message: "Límite inválido" }).int().min(1).max(MAX_FILAS).default(10),
};

/* ------------------------------ Preventistas ------------------------------ */

export const accesoDepositoSchema = z
  .object({ usuarioId: idSchema, accion: z.literal("DAR_ACCESO_DEPOSITO") })
  .strict();

/* ------------------------------ Zonas de venta ------------------------------ */

const camposZona = {
  nombre: z
    .string({ message: "El nombre de la zona es obligatorio" })
    .trim()
    .min(1, { message: "El nombre de la zona es obligatorio" })
    .max(80, { message: "El nombre de la zona no puede exceder los 80 caracteres" }),
  diasVisita: diasSchema.refine((d) => d.length > 0, { message: "Elegí al menos un día de visita" }),
  preventistaId: idSchema.nullable(),
  zonaRepartoId: idSchema.nullable(),
};

export const crearZonaVentaSchema = z.object(camposZona).strict();
export const editarZonaVentaSchema = z.object({ id: idSchema, ...camposZona }).strict();

/** Pasar a los clientes de la zona su preventista, sus días o las dos cosas (D7, PQ5). */
export const reasignarZonaSchema = z
  .object({
    id: idSchema,
    accion: z.literal("REASIGNAR_CLIENTES"),
    preventista: z.boolean(),
    dias: z.boolean(),
    /** Los días que tenía la zona: quien tenga otros, los tiene propios y no se toca. */
    diasAnteriores: diasSchema.optional(),
    incluirDiasPropios: z.boolean().default(false),
  })
  .strict()
  .refine((d) => d.preventista || d.dias, { message: "Elegí qué pasar a los clientes" })
  .refine((d) => !d.dias || d.incluirDiasPropios || d.diasAnteriores !== undefined, {
    message: "Faltan los días que tenía la zona",
  });

export const listarZonasVentaSchema = z.object({
  ...listado,
  incluirInactivos: opcional(z.enum(["true", "false"])).transform((v) => v === "true"),
});

/* ------------------------------ Cartera ------------------------------ */

const latitudSchema = z
  .number({ message: "La latitud tiene que ser un número" })
  .min(-90, { message: "La latitud va de -90 a 90" })
  .max(90, { message: "La latitud va de -90 a 90" });
const longitudSchema = z
  .number({ message: "La longitud tiene que ser un número" })
  .min(-180, { message: "La longitud va de -180 a 180" })
  .max(180, { message: "La longitud va de -180 a 180" });

export const editarCarteraSchema = z
  .object({
    id: idSchema,
    zonaVentaId: idSchema.nullable(),
    preventistaId: idSchema.nullable(),
    diasVisita: diasSchema,
    frecuenciaSemanas: frecuenciaSchema,
    /** Sin fecha, la próxima visita. */
    fechaReferencia: fechaSchema.optional(),
    latitud: latitudSchema.nullable(),
    longitud: longitudSchema.nullable(),
    horarioAtencion: textoOpcional(150, "El horario de atención"),
    observaciones: textoOpcional(500, "Las observaciones"),
  })
  .strict()
  .refine((d) => (d.latitud === null) === (d.longitud === null), {
    message: "La ubicación necesita la latitud y la longitud",
  });

const idsSchema = z
  .array(idSchema, { message: "Los clientes tienen que ser una lista" })
  .min(1, { message: "Elegí al menos un cliente" })
  .max(MAX_CLIENTES_POR_ACCION, {
    message: `No se pueden cambiar más de ${MAX_CLIENTES_POR_ACCION} clientes a la vez`,
  })
  .transform((ids) => [...new Set(ids)]);

export const asignarCarteraSchema = z
  .object({
    accion: z.literal("ASIGNAR"),
    ids: idsSchema,
    zonaVentaId: idSchema.optional(),
    preventistaId: idSchema.optional(),
    diasVisita: diasSchema.optional(),
    frecuenciaSemanas: frecuenciaSchema.optional(),
    fechaReferencia: fechaSchema.optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.zonaVentaId !== undefined ||
      d.preventistaId !== undefined ||
      d.diasVisita !== undefined ||
      d.frecuenciaSemanas !== undefined,
    { message: "Elegí qué asignar: zona, preventista, días o frecuencia" },
  );

export const quitarCarteraSchema = z
  .object({ accion: z.literal("QUITAR"), ids: idsSchema })
  .strict();

export const listarCarteraSchema = z.object({
  ...listado,
  zonaId: opcional(idSchema),
  preventistaId: opcional(idSchema),
  localidadId: opcional(idSchema),
  dia: opcional(z.coerce.number().pipe(diaSchema)),
  sinAsignar: opcional(z.enum(["true", "false"])).transform((v) => v === "true"),
  /** Solo los ids de los que cumplen los filtros, para "seleccionar todos los resultados". */
  soloIds: opcional(z.enum(["true", "false"])).transform((v) => v === "true"),
  /** Las localidades de los clientes, para el filtro. */
  opciones: opcional(z.literal("localidades")),
});

/** Pedido de ubicación: un link de Google Maps o una dirección (D9). */
export const ubicacionSchema = z.union(
  [
    z.object({ link: z.string().trim().min(1).max(2000) }).strict(),
    z.object({ direccion: z.string().trim().min(1).max(400), localidadId: idSchema }).strict(),
  ],
  { message: "Pegá un link de Google Maps o cargá la dirección del cliente" },
);

/* ------------------------------ Ruta y panel ------------------------------ */

export const verRutaSchema = z.object({
  preventistaId: idSchema,
  fecha: opcional(fechaSchema),
});

export const reordenarRutaSchema = z
  .object({ preventistaId: idSchema, fecha: fechaSchema, ids: idsSchema })
  .strict();

export const PERIODOS_PANEL = ["hoy", "semana", "mes"] as const;

/** Los previstos salen de la cartera actual: más atrás dejarían de decir la verdad (PQ5). */
export const DIAS_ATRAS_PANEL = 30;

const diaDelPanelSchema = fechaSchema.refine(
  (f) => {
    const hoy = fechaArgentina(new Date());
    return f <= hoy && f >= sumarDias(hoy, -DIAS_ATRAS_PANEL);
  },
  { message: `Elegí un día de los últimos ${DIAS_ATRAS_PANEL}` },
);

export const panelPreventaSchema = z
  .object({
    periodo: opcional(z.enum(PERIODOS_PANEL, { message: "El período es hoy, semana o mes" })),
    /** Un día en particular, en vez del período */
    fecha: opcional(diaDelPanelSchema),
    preventistaId: opcional(idSchema),
  })
  .transform((v) => ({ ...v, periodo: v.fecha ? "hoy" : (v.periodo ?? "semana") }) as const);

export const visitasDelDiaSchema = z.object({
  fecha: opcional(diaDelPanelSchema),
  preventistaId: opcional(idSchema),
  page: z.coerce.number({ message: "Página inválida" }).int().min(1).default(1),
  /** Con tope bajo: cada foto lleva su link firmado */
  limit: z.coerce.number({ message: "Límite inválido" }).int().min(1).max(100).default(20),
});

/* ------------------------------ Cargas (SPEC-CALLE-002 D16, D17, D19) ------------------------------ */

export const salidaCargaSchema = z
  .object({
    clave: claveSchema,
    preventistaUsuarioId: idSchema,
    renglones: renglonesSchema.refine((lista) => lista.length > 0, {
      message: "Elegí qué mercadería sale",
    }),
  })
  .strict();

export const vueltaCargaSchema = z
  .object({
    id: idSchema,
    accion: z.literal("VUELTA", { message: "Acción inválida" }),
    renglones: z
      .array(
        z
          .object({
            articuloId: idSchema,
            cantidadVuelta: z
              .number({ message: "Lo que vuelve tiene que ser un número" })
              .int({ message: "Lo que vuelve tiene que ser un número entero" })
              .min(0, { message: "Lo que vuelve no puede ser negativo" })
              .max(CANTIDAD_MAXIMA, { message: `Lo que vuelve no puede superar ${CANTIDAD_MAXIMA}` }),
          })
          .strict(),
        { message: "Lo que vuelve tiene que ser una lista" },
      )
      .refine((lista) => new Set(lista.map((r) => r.articuloId)).size === lista.length, {
        message: "Hay artículos repetidos",
      }),
    observacion: textoOpcional(400, "La observación").optional(),
    /** Vuelve más de lo esperado y se registra igual. */
    confirmarDeMas: z.boolean().optional(),
  })
  .strict();

/** "Deshacer entrega" (D19): el pedido de esta carga. */
const deshacerEntregaSchema = z
  .object({ id: idSchema, accion: z.literal("DESHACER_ENTREGA"), pedidoId: idSchema })
  .strict();

export const cambiarCargaSchema = z.discriminatedUnion(
  "accion",
  [vueltaCargaSchema, deshacerEntregaSchema],
  { message: "Acción inválida" },
);

export const listarCargasSchema = z.object({
  Id: opcional(idSchema),
  estado: opcional(z.enum(["ABIERTA", "CERRADA"], { message: "Estado inválido" })),
  preventistaId: opcional(idSchema),
  page: z.coerce.number({ message: "Página inválida" }).int().min(1).default(1),
  limit: z.coerce.number({ message: "Límite inválido" }).int().min(1).max(100).default(20),
});

/* ------------------------------ Clientes nuevos de la calle (SPEC-CALLE-004 D5) ------------------------------ */

export const listarAltasSchema = listarCargasSchema.pick({ page: true, limit: true });

export const revisarAltaSchema = z
  .object({ clienteId: idSchema, accion: z.literal("REVISADA", { message: "Acción inválida" }) })
  .strict();

export type SalidaCargaInput = z.output<typeof salidaCargaSchema>;
export type VueltaCargaInput = z.output<typeof vueltaCargaSchema>;
export type ZonaVentaInput = z.output<typeof crearZonaVentaSchema>;
export type ReasignarZonaInput = z.output<typeof reasignarZonaSchema>;
export type EditarCarteraInput = z.output<typeof editarCarteraSchema>;
export type AsignarCarteraInput = z.output<typeof asignarCarteraSchema>;
export type FiltrosCartera = z.output<typeof listarCarteraSchema>;
export type PeriodoPanel = (typeof PERIODOS_PANEL)[number];
