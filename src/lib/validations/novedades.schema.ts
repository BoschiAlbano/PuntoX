/**
 * Validaciones de las novedades de la tienda (SPEC-PROV-012, D11).
 */
import { z } from "zod";
import { TipoComunicado } from "../../../prisma/generated/prisma";
import { listarProveedoresDirectorioQuerySchema } from "@/lib/validations/directorio.schema";

const vacioAUndefined = (v: unknown) => (v === "" ? undefined : v);

const idSchema = z.coerce
  .number({ message: "Id inválido" })
  .int({ message: "Id inválido" })
  .min(1, { message: "Id inválido" })
  .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" });

const booleanoSchema = z.preprocess(
  vacioAUndefined,
  z.enum(["true", "false"], { message: "Tiene que ser true o false" }).transform((v) => v === "true").optional(),
);

/** GET /api/marketplace/novedades: listado, `?Id=` (detalle) o `?soloContador=true` (menú). */
export const listarNovedadesQuerySchema = z.object({
  Id: idSchema.optional(),
  soloContador: booleanoSchema,
  proveedorId: z.preprocess(vacioAUndefined, idSchema.optional()),
  tipo: z.preprocess(vacioAUndefined, z.enum(TipoComunicado, { message: "Tipo inválido" }).optional()),
  sinLeer: booleanoSchema,
  page: listarProveedoresDirectorioQuerySchema.shape.page,
  limit: listarProveedoresDirectorioQuerySchema.shape.limit,
});

/** PATCH /api/marketplace/novedades. */
export const accionNovedadSchema = z.strictObject({
  comunicadoId: z
    .number({ message: "Id inválido" })
    .int({ message: "Id inválido" })
    .min(1, { message: "Id inválido" })
    .max(Number.MAX_SAFE_INTEGER, { message: "Id inválido" }),
  accion: z.enum(["LEER", "CLIC"], { message: "Acción inválida" }),
});

export type AccionNovedad = z.infer<typeof accionNovedadSchema>["accion"];
