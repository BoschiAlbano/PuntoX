/**
 * Validaciones de "Avisame cuando haya" (SPEC-PROV-012, D10).
 */
import { z } from "zod";

const publicacionIdSchema = z
  .union([z.number(), z.string().regex(/^\d+$/)], { message: "Publicación inválida" })
  .transform(Number)
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER, { message: "Publicación inválida" }));

/** Cuerpo del POST y query del DELETE de /api/marketplace/avisos-reposicion. */
export const avisoReposicionSchema = z.strictObject({ publicacionId: publicacionIdSchema });
