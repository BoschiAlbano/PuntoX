import z from "zod";
import { documentoSchema } from "./documento";

/**
 * Plazo de pago del cliente en días (SPEC-CTA-001, D1): entero de 0 a 365.
 * Vacío (null o texto vacío) = sin plazo; 0 = contado. Que el cliente tenga
 * cuenta corriente y no sea el Consumidor Final lo controla la ruta.
 */
export const diasPlazoPagoSchema = z.preprocess(
  (v) => (v === "" ? null : v),
  z
    .number("El plazo de pago debe ser un número")
    .int("El plazo de pago debe ser un número entero de días")
    .min(0, "El plazo de pago no puede ser negativo")
    .max(365, "El plazo de pago no puede superar los 365 días")
    .nullable()
    .optional(),
);

// Schema para crear cliente
export const createClienteSchema = z.object({
  Nombre: z.string().min(1, "El nombre es requerido"),
  Apellido: z.string().min(1, "El apellido es requerido"),
  Dni: documentoSchema.optional().nullable(),
  Direccion: z.string().min(1, "La dirección es requerida"),
  Telefono: z.string().max(25).optional().nullable(),
  Mail: z.string().email("Email inválido"),
  LocalidadId: z.union([z.number(), z.string()]),
  CondicionIvaId: z.union([z.number(), z.string()]),
  ActivarCtaCte: z.boolean().optional().default(false),
  TieneLimiteCompra: z.boolean().optional().default(false),
  ListaPrecioId: z.union([z.number(), z.string()]).optional().nullable(),
  MontoMaximoCtaCte: z
    .number()
    .min(0)
    .max(
      999_999_999_999,
      "El monto máximo de cuenta corriente no puede exceder el límite",
    )
    .optional()
    .default(0),
  DiasPlazoPago: diasPlazoPagoSchema,
});

// Schema para actualizar cliente
export const updateClienteSchema = z.object({
  Id: z.union([z.number(), z.string()]),
  Nombre: z.string().min(1).optional(),
  Apellido: z.string().min(1).optional(),
  Dni: documentoSchema.optional().nullable(),
  Direccion: z.string().min(1).optional(),
  Telefono: z.string().max(25).optional().nullable(),
  Mail: z.string().email().optional(),
  LocalidadId: z.union([z.number(), z.string()]).optional(),
  CondicionIvaId: z.union([z.number(), z.string()]).optional(),
  ActivarCtaCte: z.boolean().optional(),
  TieneLimiteCompra: z.boolean().optional(),
  ListaPrecioId: z.union([z.number(), z.string()]).optional().nullable(),
  MontoMaximoCtaCte: z
    .number()
    .min(0)
    .max(
      999_999_999_999,
      "El monto máximo de cuenta corriente no puede exceder el límite",
    )
    .optional(),
  DiasPlazoPago: diasPlazoPagoSchema,
  EstaEliminado: z.boolean().optional(),
});

export type CreateClienteInput = z.infer<typeof createClienteSchema>;
export type UpdateClienteInput = z.infer<typeof updateClienteSchema>;

export interface Cliente {
  Id: number;
  Nombre: string;
  Apellido: string;
  Dni: string | null;
  Direccion: string;
  Telefono: string | null;
  Mail: string;
  LocalidadId: number;
  Localidad: string;
  ProvinciaId: number;
  Provincia: string;
  DepartamentoId: number;
  Departamento: string;
  CondicionIvaId: number;
  CondicionIva: string;
  ActivarCtaCte: boolean;
  TieneLimiteCompra: boolean;
  MontoMaximoCtaCte: number;
  ListaPrecioId?: number | null;
  /** Plazo de pago en días; null = sin plazo (SPEC-CTA-001). */
  DiasPlazoPago?: number | null;
  SaldoCtaCte?: number;
  /** Deuda vencida a hoy (SPEC-CTA-001). */
  VencidoCtaCte?: number;
  /** Días de atraso de la deuda vencida más vieja; 0 si no hay. */
  DiasAtrasoCtaCte?: number;
  EstaEliminado?: boolean;
  /** Vínculo con una tienda en PuntoX; solo lo trae la API para comercios proveedor (SPEC-PROV-003). */
  VinculoPuntoX?: { id: number; estado: string } | null;
}
