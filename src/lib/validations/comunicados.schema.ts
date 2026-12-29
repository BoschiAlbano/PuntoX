/**
 * Validaciones de seguir proveedores y comunicados (SPEC-PROV-012).
 */
import { z } from "zod";
import { idVinculosSchema } from "./vinculos.schema";

/**
 * Tipos de comunicado que una tienda puede silenciar (D2). `REPOSICION` no: la tienda la pidió para
 * un artículo (PQ1). `VISITA` sí (SPEC-CALLE-002 D11).
 */
export const TIPOS_SILENCIABLES = [
  "NUEVO_PRODUCTO",
  "PROMOCION",
  "CAMBIO_PRECIO",
  "AVISO",
  "VISITA",
] as const;

export type TipoSilenciable = (typeof TIPOS_SILENCIABLES)[number];

/** PATCH /api/marketplace/proveedores/[id]/preferencias: al menos un campo. */
export const preferenciasSeguimientoSchema = z
  .strictObject({
    silenciado: z.boolean({ message: "Silenciado tiene que ser verdadero o falso" }).optional(),
    tiposSilenciados: z
      .array(z.enum(TIPOS_SILENCIABLES, { message: "Ese tipo de comunicado no se puede silenciar" }))
      .refine((tipos) => new Set(tipos).size === tipos.length, { message: "Hay tipos repetidos" })
      .optional(),
  })
  .refine((d) => d.silenciado !== undefined || d.tiposSilenciados !== undefined, {
    message: "Indicá qué querés cambiar",
  });

export type PreferenciasSeguimientoInput = z.infer<typeof preferenciasSeguimientoSchema>;

/* ------------------------- Comunicados del proveedor ------------------------- */

/** Tipos que se eligen a mano (D5). `REPOSICION` y `VISITA` son automáticos. */
export const TIPOS_COMUNICADO_MANUAL = [
  "AVISO",
  "NUEVO_PRODUCTO",
  "CAMBIO_PRECIO",
  "PROMOCION",
] as const;

/** Audiencias que se eligen a mano (D4): todas menos `PIDIERON_AVISO`. */
export const AUDIENCIAS_MANUALES = [
  "SEGUIDORES",
  "CLIENTES",
  "LOCALIDADES",
  "ZONAS",
  "LISTA_PRECIO",
] as const;

/** Audiencias que necesitan elegir localidades, zonas o listas. */
export const AUDIENCIAS_CON_REFS = ["LOCALIDADES", "ZONAS", "LISTA_PRECIO"] as const;

export const TITULO_COMUNICADO_MAX = 80;
export const MENSAJE_COMUNICADO_MAX = 1000;
export const ARTICULOS_COMUNICADO_MAX = 20;
export const REFS_AUDIENCIA_MAX = 200;

const idsSinRepetir = (max: number, mensajeMax: string) =>
  z
    .array(idVinculosSchema)
    .max(max, mensajeMax)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Hay elementos repetidos" });

const tipoManual = z.enum(TIPOS_COMUNICADO_MANUAL, { message: "Elegí un tipo de comunicado válido" });
const audienciaManual = z.enum(AUDIENCIAS_MANUALES, { message: "Elegí una audiencia válida" });
const refsAudiencia = idsSinRepetir(REFS_AUDIENCIA_MAX, `Podés elegir hasta ${REFS_AUDIENCIA_MAX}`).default(
  []
);

/** Las audiencias con refs exigen al menos una; las demás no las llevan. */
const refsCorrectas = (audiencia: (typeof AUDIENCIAS_MANUALES)[number], refs: string[]) =>
  (AUDIENCIAS_CON_REFS as readonly string[]).includes(audiencia) === refs.length > 0;
const MENSAJE_REFS = "Elegí las localidades, zonas o listas solo cuando la audiencia las necesita";

/** Audiencia del aviso de un cambio de precios programado (SPEC-PREC-001 D10). */
export const audienciaElegidaSchema = z
  .strictObject({ audiencia: audienciaManual, audienciaRefIds: refsAudiencia })
  .refine((d) => refsCorrectas(d.audiencia, d.audienciaRefIds), {
    message: MENSAJE_REFS,
    path: ["audienciaRefIds"],
  });

export type AudienciaElegida = z.infer<typeof audienciaElegidaSchema>;

const camposBorrador = {
  tipo: tipoManual,
  titulo: z
    .string({ message: "Escribí un título" })
    .trim()
    .min(1, "Escribí un título")
    .max(TITULO_COMUNICADO_MAX, `El título puede tener hasta ${TITULO_COMUNICADO_MAX} caracteres`),
  mensaje: z
    .string({ message: "Escribí un mensaje" })
    .trim()
    .min(1, "Escribí un mensaje")
    .max(MENSAJE_COMUNICADO_MAX, `El mensaje puede tener hasta ${MENSAJE_COMUNICADO_MAX} caracteres`),
  /** Lo que devolvió la subida. Que sea de la carpeta del proveedor lo controla la ruta. */
  imagenPath: z.string().max(300).nullable().default(null),
  articuloIds: idsSinRepetir(
    ARTICULOS_COMUNICADO_MAX,
    `Podés enlazar hasta ${ARTICULOS_COMUNICADO_MAX} artículos`
  ).default([]),
  audiencia: audienciaManual,
  audienciaRefIds: refsAudiencia,
};

/** POST /api/portal-proveedor/comunicados. */
export const borradorComunicadoSchema = z
  .strictObject(camposBorrador)
  .refine((d) => refsCorrectas(d.audiencia, d.audienciaRefIds), {
    message: MENSAJE_REFS,
    path: ["audienciaRefIds"],
  });

export type BorradorComunicadoInput = z.infer<typeof borradorComunicadoSchema>;

/** PATCH /api/portal-proveedor/comunicados. `EDITAR` reemplaza todos los campos del borrador. */
export const patchComunicadoSchema = z.discriminatedUnion(
  "accion",
  [
    z
      .strictObject({ id: idVinculosSchema, accion: z.literal("EDITAR"), ...camposBorrador })
      .refine((d) => refsCorrectas(d.audiencia, d.audienciaRefIds), {
        message: MENSAJE_REFS,
        path: ["audienciaRefIds"],
      }),
    z.strictObject({
      id: idVinculosSchema,
      accion: z.literal("PROGRAMAR"),
      fecha: z.iso.date({ message: "Elegí un día válido" }),
    }),
    z.strictObject({ id: idVinculosSchema, accion: z.literal("ENVIAR") }),
    z.strictObject({ id: idVinculosSchema, accion: z.literal("CANCELAR") }),
    z.strictObject({ id: idVinculosSchema, accion: z.literal("RETIRAR") }),
  ],
  { message: "Acción inválida" }
);

export type PatchComunicadoInput = z.infer<typeof patchComunicadoSchema>;

/** POST /api/portal-proveedor/comunicados/audiencia: "Le llega a N tiendas". */
export const vistaAudienciaSchema = z
  .strictObject({ tipo: tipoManual, audiencia: audienciaManual, refIds: refsAudiencia })
  .refine((d) => refsCorrectas(d.audiencia, d.refIds), { message: MENSAJE_REFS, path: ["refIds"] });

/** Filtros del listado; incluye los tipos automáticos. Vacío = todos. */
export const filtrosComunicadosSchema = z.object({
  estado: z
    .enum(["BORRADOR", "PROGRAMADO", "ENVIADO", "RETIRADO"], { message: "Estado inválido" })
    .optional(),
  tipo: z
    .enum([...TIPOS_COMUNICADO_MANUAL, "REPOSICION", "VISITA"], { message: "Tipo inválido" })
    .optional(),
});
