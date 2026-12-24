import { z } from "zod";
import { MODALIDADES_AUTORIZACION } from "@/lib/facturacion/politicaAutorizacion";

const modalidad = z.enum(MODALIDADES_AUTORIZACION, {
  message: "Modalidad inválida: usá AUTOMATICA o DELEGADA_CONTROLADA",
});

/** Configuración › Fiscal: política del comercio y de sus sucursales (SPEC-FISC-005). */
export const politicaAutorizacionSchema = z.object({
  comercio: z.object({ modalidad, solicitarAlConfirmar: z.boolean() }),
  sucursales: z
    .array(
      z.object({
        sucursalId: z.number().int().positive(),
        /** `null` = usa la del comercio. Si no, la configuración propia es completa. */
        propia: z.object({ modalidad, solicitarAlConfirmar: z.boolean() }).nullable(),
      }),
    )
    .max(500)
    .refine((l) => new Set(l.map((s) => s.sucursalId)).size === l.length, {
      message: "Hay sucursales repetidas",
    }),
});

export type PoliticaAutorizacionInput = z.infer<typeof politicaAutorizacionSchema>;

/** Consulta de los modales de Nota de Crédito y Nota de Débito. */
export const consultaOportunidadSchema = z.object({
  operacion: z.enum(["nota-credito", "nota-debito"], { message: "Operación inválida" }),
  facturaId: z.coerce.number().int().positive(),
});
