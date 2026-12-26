/**
 * Validaciones del reparto del proveedor (SPEC-PROV-007, D1, D2, D9, §5.2).
 * Los cuerpos son `.strict()`: ningún campo de más, en particular ningún tenant (R7).
 * El comercio sale siempre de la sesión.
 */
import { z } from "zod";
import { fechaStringADb } from "@/lib/utils/rangoFechas";

/** Tope de localidades de una zona (el catálogo es provincial, no hay zonas más grandes). */
export const MAX_LOCALIDADES_POR_ZONA = 500;
/** Tope de fechas sin reparto que se cargan de una vez. */
export const MAX_FECHAS_SIN_REPARTO = 400;

/** Query param vacío ("?q=") cuenta como no enviado. */
const vacioAUndefined = (valor: unknown) => (valor === "" ? undefined : valor);

/** Id numérico positivo que llega como número o como texto (body o query). */
const idSchema = z
  .union([
    z.number({ message: "Id inválido" }),
    z.string({ message: "Id inválido" }).regex(/^\d+$/, { message: "Id inválido" }),
  ])
  .transform((valor) => Number(valor))
  .pipe(
    z
      .number()
      .int({ message: "Id inválido" })
      .positive({ message: "Id inválido" })
      .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  );

/* ------------------------------ Zonas ------------------------------ */

const nombreZonaSchema = z
  .string({ message: "El nombre de la zona tiene que ser un texto" })
  .trim()
  .min(1, { message: "El nombre de la zona es obligatorio" })
  .max(100, { message: "El nombre de la zona no puede exceder los 100 caracteres" });

/** Días de reparto: 1 = lunes … 7 = domingo; al menos uno y sin repetidos (D1). */
const diasRepartoSchema = z
  .array(
    z
      .number({ message: "Los días de reparto tienen que ser números" })
      .int({ message: "Los días de reparto tienen que ser números enteros" })
      .min(1, { message: "Los días de reparto van de 1 (lunes) a 7 (domingo)" })
      .max(7, { message: "Los días de reparto van de 1 (lunes) a 7 (domingo)" }),
    { message: "Los días de reparto tienen que ser una lista" },
  )
  .min(1, { message: "Elegí al menos un día de reparto" })
  .refine((dias) => new Set(dias).size === dias.length, {
    message: "Hay días de reparto repetidos",
  })
  .transform((dias) => [...dias].sort((a, b) => a - b));

/** Localidades de la zona: ids del catálogo, sin repetidos. Puede quedar vacía. */
const localidadIdsSchema = z
  .array(idSchema, { message: "Las localidades tienen que ser una lista" })
  .max(MAX_LOCALIDADES_POR_ZONA, {
    message: `Una zona no puede tener más de ${MAX_LOCALIDADES_POR_ZONA} localidades`,
  })
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "Hay localidades repetidas",
  });

const camposZona = {
  nombre: nombreZonaSchema,
  diasReparto: diasRepartoSchema,
  localidadIds: localidadIdsSchema,
};

/** POST `{ nombre, diasReparto, localidadIds }`. */
export const crearZonaSchema = z.object(camposZona).strict();

/** PATCH `{ id, nombre, diasReparto, localidadIds }`: reemplaza las localidades de la zona. */
export const editarZonaSchema = z.object({ id: idSchema, ...camposZona }).strict();

/** Texto del buscador: sin espacios de más, vacío = no enviado. */
const buscadorSchema = z
  .string({ message: "La búsqueda tiene que ser un texto" })
  .trim()
  .max(100, { message: "La búsqueda no puede exceder los 100 caracteres" })
  .optional()
  .transform((valor) => (valor ? valor : undefined));

/**
 * GET /api/portal-proveedor/reparto/zonas
 * `?q=&page=&limit=&incluirInactivos=` (listado), `?Id=` (una zona) o
 * `?localidades=ocupadas[&excluirZonaId=]` (localidades ya usadas, D9).
 * Los parámetros que no se conocen (`sortBy`, etc.) se ignoran.
 */
export const listarZonasQuerySchema = z.object({
  Id: z.preprocess(vacioAUndefined, idSchema.optional()),
  q: buscadorSchema,
  page: z.coerce
    .number({ message: "La página tiene que ser un número" })
    .int({ message: "La página tiene que ser un número entero" })
    .min(1, { message: "La página tiene que ser al menos 1" })
    .default(1),
  // 9999 = la opción "Todas" de GenericTable
  limit: z.coerce
    .number({ message: "El límite tiene que ser un número" })
    .int({ message: "El límite tiene que ser un número entero" })
    .min(1, { message: "El límite tiene que ser al menos 1" })
    .max(9999, { message: "El límite no puede superar 9999" })
    .default(10),
  incluirInactivos: z.preprocess(
    vacioAUndefined,
    z
      .enum(["true", "false"], { message: "Tiene que ser true o false" })
      .transform((v) => v === "true")
      .default(false),
  ),
  localidades: z.preprocess(
    vacioAUndefined,
    z.enum(["ocupadas"], { message: "Filtro de localidades inválido" }).optional(),
  ),
  excluirZonaId: z.preprocess(vacioAUndefined, idSchema.optional()),
});

/* ------------------------------ Configuración ------------------------------ */

const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** "AAAA-MM-DD" que existe en el calendario (no acepta 2026-02-30). */
const fechaSchema = z
  .string({ message: "La fecha tiene que ser un texto AAAA-MM-DD" })
  .regex(SOLO_FECHA, { message: "La fecha tiene que tener el formato AAAA-MM-DD" })
  .refine(
    (valor) => {
      try {
        fechaStringADb(valor);
        return true;
      } catch {
        return false;
      }
    },
    { message: "La fecha no existe en el calendario" },
  );

const fechaSinRepartoSchema = z
  .object({
    fecha: fechaSchema,
    motivo: z
      .string({ message: "El motivo tiene que ser un texto" })
      .trim()
      .max(100, { message: "El motivo no puede exceder los 100 caracteres" })
      .nullish()
      .transform((valor) => (valor ? valor : null)),
  })
  .strict();

/** PUT de la configuración de reparto (D2): reemplaza las fechas futuras. */
export const configuracionRepartoSchema = z
  .object({
    /** "HH:mm" en hora Argentina; vacío o null = sin corte. */
    horarioCorte: z.preprocess(
      (valor) => (valor === "" ? null : valor),
      z
        .string({ message: "El horario de corte tiene que ser un texto HH:mm" })
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, {
          message: "El horario de corte tiene que tener el formato HH:mm (por ejemplo 18:00)",
        })
        .nullish()
        .transform((valor) => valor ?? null),
    ),
    diasPreparacion: z
      .number({ message: "Los días de preparación tienen que ser un número" })
      .int({ message: "Los días de preparación tienen que ser un número entero" })
      .min(0, { message: "Los días de preparación no pueden ser negativos" })
      .max(30, { message: "Los días de preparación no pueden superar 30" }),
    /** 0 = entrega en el día; 1..60 = plazo estimado; null = fuera de zona no se estima. */
    diasEntregaFueraZona: z
      .number({ message: "Los días fuera de zona tienen que ser un número" })
      .int({ message: "Los días fuera de zona tienen que ser un número entero" })
      .min(0, { message: "Los días fuera de zona no pueden ser negativos (0 es entrega en el día)" })
      .max(60, { message: "Los días fuera de zona no pueden superar 60" })
      .nullish()
      .transform((valor) => valor ?? null),
    fechasSinReparto: z
      .array(fechaSinRepartoSchema, { message: "Las fechas sin reparto tienen que ser una lista" })
      .max(MAX_FECHAS_SIN_REPARTO, {
        message: `No se pueden cargar más de ${MAX_FECHAS_SIN_REPARTO} fechas sin reparto`,
      })
      .superRefine((fechas, ctx) => {
        const vistas = new Set<string>();
        const repetidas = new Set<string>();
        for (const { fecha } of fechas) {
          if (vistas.has(fecha)) repetidas.add(fecha);
          vistas.add(fecha);
        }
        if (repetidas.size > 0) {
          ctx.addIssue({
            code: "custom",
            message: `Hay fechas sin reparto repetidas: ${[...repetidas].join(", ")}`,
          });
        }
      }),
  })
  .strict();

/* ------------------------------ Vista previa ------------------------------ */

/** ISO con zona horaria explícita (no depende de la hora del servidor). */
const MOMENTO_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** GET /api/portal-proveedor/reparto/vista-previa?localidadId=&momento=&formaEntrega= (D9). */
export const vistaPreviaQuerySchema = z
  .object({
    localidadId: z.preprocess(vacioAUndefined, idSchema.optional()),
    momento: z.preprocess(
      vacioAUndefined,
      z
        .string({ message: "El momento tiene que ser una fecha ISO" })
        .regex(MOMENTO_ISO, {
          message:
            "El momento tiene que ser una fecha ISO con zona horaria (por ejemplo 2026-12-15T19:00:00-03:00)",
        })
        .transform((valor) => new Date(valor))
        .refine((fecha) => !Number.isNaN(fecha.getTime()), {
          message: "El momento no es una fecha válida",
        })
        .optional(),
    ),
    formaEntrega: z.preprocess(
      vacioAUndefined,
      z.enum(["REPARTO", "RETIRO"], { message: "Forma de entrega inválida" }).default("REPARTO"),
    ),
  })
  .superRefine((query, ctx) => {
    // El retiro no usa la localidad (D11); el reparto sí
    if (query.formaEntrega === "REPARTO" && query.localidadId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["localidadId"],
        message: "Elegí la localidad de entrega",
      });
    }
  });

export type CrearZonaInput = z.infer<typeof crearZonaSchema>;
export type EditarZonaInput = z.infer<typeof editarZonaSchema>;
export type ListarZonasQuery = z.infer<typeof listarZonasQuerySchema>;
export type ConfiguracionRepartoInput = z.infer<typeof configuracionRepartoSchema>;
export type VistaPreviaQuery = z.infer<typeof vistaPreviaQuerySchema>;
