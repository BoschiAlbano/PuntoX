import { z } from "zod";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";

/**
 * Body de `POST /api/CtaCteCliente` (cobro de cuenta corriente de un cliente).
 *
 * `.strict()`: rechaza campos de más (SPEC-CTA-001, PD8). En particular `esperaFactura`
 * no se expone por la API: es solo para los flujos del portal, vía el servicio.
 * `facturaImputadaId` es opcional: la factura a la que se aplica el cobro (D8).
 */
export const pagoCtaCteSchema = z
  .object({
    clienteId: z.number().int().positive(),
    monto: z
      .number()
      .positive()
      .max(999_999_999_999, "El monto no puede exceder el límite permitido"),
    formasPago: z.array(lineaPagoSchema("COBRO_CTA_CTE", { controlarMedio: false })).min(1),
    facturaImputadaId: z.number().int().positive().optional(),
  })
  .strict();

export type PagoCtaCteInput = z.infer<typeof pagoCtaCteSchema>;
