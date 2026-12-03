import { z } from "zod";

/**
 * Id del comprobante cuyo link se consulta, crea o anula.
 * Acepta número o string numérico (viene del body o de la query).
 */
export const enlaceComprobanteSchema = z.object({
  comprobanteId: z.coerce
    .number({ message: "Id de comprobante inválido" })
    .int("Id de comprobante inválido")
    .positive("Id de comprobante inválido"),
});

export type EnlaceComprobanteInput = z.infer<typeof enlaceComprobanteSchema>;
