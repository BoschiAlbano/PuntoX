/** Filtros de `GET /api/comprobantes` y `/api/comprobantes/resumen` (SPEC-FISC-004 T1, plan §6). */
import { z } from "zod";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { fechaStringADb } from "@/lib/utils/rangoFechas";

/** Estado visible por su nombre en la dirección (`?estado=por-verificar`). */
export const ESTADO_POR_SLUG = {
  autorizada: "Sí",
  no: "No",
  pendiente: "Pendiente",
  procesando: "Procesando",
  rechazada: "Rechazada",
  "por-verificar": "Por verificar",
  inconsistente: "Inconsistente",
  "no-aplica": "No aplica",
} as const satisfies Record<string, EstadoVisibleFiscal>;

export type SlugEstadoFiscal = keyof typeof ESTADO_POR_SLUG;

export const SLUGS_ESTADO_FISCAL = Object.keys(ESTADO_POR_SLUG) as SlugEstadoFiscal[];

export const PAGOS_LISTADO = ["cobrado", "cuenta-corriente", "pendiente"] as const;
export type PagoListado = (typeof PAGOS_LISTADO)[number];

export const ORDENES_LISTADO = ["fecha", "numero", "total"] as const;

/** Tipos de venta del listado (PD2): las compras nunca entran. */
export const TIPOS_LISTADO: number[] = Object.values(TIPO_COMPROBANTE_VENTA);

export const MAX_POR_PAGINA = 100;

const vacioAUndefined = (valor: unknown) => (valor === "" ? undefined : valor);
const opcional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(vacioAUndefined, schema.optional());

const id = z
  .string()
  .regex(/^[1-9]\d{0,17}$/, "Id inválido")
  .transform((v) => BigInt(v));

const dia = z.string().refine((v) => {
  try {
    fechaStringADb(v);
    return true;
  } catch {
    return false;
  }
}, "Fecha inválida: se espera AAAA-MM-DD");

const rangoValido = (desde?: string, hasta?: string) => !desde || !hasta || desde <= hasta;

export const listadoComprobantesSchema = z
  .object({
    q: opcional(z.string().trim().max(100, "La búsqueda admite hasta 100 caracteres")),
    estado: opcional(
      z.enum(SLUGS_ESTADO_FISCAL as [SlugEstadoFiscal, ...SlugEstadoFiscal[]], {
        message: "Estado fiscal inválido",
      }),
    ),
    tipo: opcional(
      z.coerce
        .number({ message: "Tipo de comprobante inválido" })
        .refine((t) => TIPOS_LISTADO.includes(t), "Tipo de comprobante inválido"),
    ),
    pago: opcional(z.enum(PAGOS_LISTADO, { message: "Forma de pago inválida" })),
    sucursalId: opcional(id),
    usuarioId: opcional(id),
    cajaId: opcional(id),
    fechaDesde: opcional(dia),
    fechaHasta: opcional(dia),
    cobroDesde: opcional(dia),
    cobroHasta: opcional(dia),
    fiscalDesde: opcional(dia),
    fiscalHasta: opcional(dia),
    page: z.preprocess(vacioAUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
    limit: z.preprocess(
      vacioAUndefined,
      z.coerce.number().int().min(1).max(MAX_POR_PAGINA).default(20),
    ),
    sortBy: z.preprocess(vacioAUndefined, z.enum(ORDENES_LISTADO).default("fecha")),
    sortOrder: z.preprocess(vacioAUndefined, z.enum(["asc", "desc"]).default("desc")),
  })
  .refine((f) => rangoValido(f.fechaDesde, f.fechaHasta), {
    message: "La fecha desde no puede ser posterior a la fecha hasta",
    path: ["fechaDesde"],
  })
  .refine((f) => rangoValido(f.cobroDesde, f.cobroHasta), {
    message: "La fecha de cobro desde no puede ser posterior a la fecha hasta",
    path: ["cobroDesde"],
  })
  .refine((f) => rangoValido(f.fiscalDesde, f.fiscalHasta), {
    message: "La fecha fiscal desde no puede ser posterior a la fecha hasta",
    path: ["fiscalDesde"],
  });

export type FiltrosListado = z.infer<typeof listadoComprobantesSchema>;
