/**
 * Validaciones de las rutas de recepción de la tienda (SPEC-PROV-009, §5.2).
 *
 * Todos los cuerpos son `.strict()`: el comercio sale de la sesión (R4), así que un `tenantId` o
 * cualquier campo de más se rechaza. Los ids de otras tablas (renglón, artículo, lista) se validan
 * acá como enteros positivos; que sean de la tienda lo verifica el dominio.
 */
import { z } from "zod";
import { MOTIVOS_RECEPCION } from "@/lib/marketplace/recepcion/calculos";

/** Largo máximo del comentario de un renglón (`DetallePedidoB2B.ComentarioRecepcion`). */
export const COMENTARIO_RECEPCION_MAX = 300;
/** Cuántos renglones se aceptan en una recepción. */
export const MAXIMO_RENGLONES_RECEPCION = 500;

/** Id que viene de la pantalla o de la URL: número entero positivo (o su texto). */
export const idRecepcionSchema = z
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

/** Forma de pago: 1 efectivo, 2 tarjeta, 3 cheque, 4 cuenta corriente, 5 transferencia. */
const formaPagoSchema = z
  .object({
    tipoPago: z
      .number({ message: "Medio de pago inválido" })
      .int({ message: "Medio de pago inválido" })
      .min(1, { message: "Medio de pago inválido" })
      .max(5, { message: "Medio de pago inválido" }),
    monto: z.number({ message: "Monto inválido" }).positive({ message: "El monto tiene que ser mayor a cero" }),
  })
  .strict();

const renglonRecepcionSchema = z
  .object({
    /** Renglón del pedido. */
    detalleId: idRecepcionSchema,
    /** Artículo de la tienda; al contar puede faltar (renglón "Sin asociar"). */
    articuloId: idRecepcionSchema.nullish(),
    /** Unidades de la tienda por unidad del proveedor (D4): mayor que 0; los decimales los valida el dominio. */
    factor: z.number({ message: "Factor inválido" }).positive({ message: "El factor tiene que ser mayor a cero" }).nullish(),
    cantidadRecibida: z
      .number({ message: "Cantidad inválida" })
      .min(0, { message: "Lo recibido no puede ser negativo" }),
    motivo: z.enum(MOTIVOS_RECEPCION, { message: "Motivo inválido" }).nullish(),
    comentario: z
      .string({ message: "El comentario tiene que ser un texto" })
      .max(COMENTARIO_RECEPCION_MAX, {
        message: `El comentario puede tener hasta ${COMENTARIO_RECEPCION_MAX} caracteres`,
      })
      .nullish(),
    /** D6: porcentaje de ganancia a aplicar por lista antes de confirmar. */
    preciosLista: z
      .array(
        z
          .object({
            listaPrecioId: idRecepcionSchema,
            porcentajeGanancia: z
              .number({ message: "Porcentaje inválido" })
              .min(0, { message: "El porcentaje no puede ser negativo" }),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();

export const ACCIONES_RECEPCION = ["CONTAR", "CONFIRMAR", "MARCAR_RECIBIDO"] as const;

/**
 * POST /api/marketplace/pedidos/[id]/recepcion.
 * - `CONTAR` (D15): guarda el conteo, sin caja. Pide `renglones`.
 * - `CONFIRMAR` (D7 a D10): pide `renglones` y `formasPago`.
 * - `MARCAR_RECIBIDO` (D19): sin compra ni caja; `renglones` y `formasPago` son opcionales.
 */
export const recepcionPedidoSchema = z
  .object({
    accion: z.enum(ACCIONES_RECEPCION, { message: "Acción inválida" }),
    renglones: z.array(renglonRecepcionSchema).max(MAXIMO_RENGLONES_RECEPCION).optional(),
    formasPago: z.array(formaPagoSchema).max(10).optional(),
  })
  .strict()
  .superRefine((datos, ctx) => {
    if (datos.accion !== "MARCAR_RECIBIDO" && (!datos.renglones || datos.renglones.length === 0)) {
      ctx.addIssue({ code: "custom", path: ["renglones"], message: "Falta lo recibido de cada renglón" });
    }
    if (datos.accion === "CONFIRMAR" && (!datos.formasPago || datos.formasPago.length === 0)) {
      ctx.addIssue({ code: "custom", path: ["formasPago"], message: "Elegí cómo se paga la compra" });
    }
  });

export type RecepcionPedidoInput = z.output<typeof recepcionPedidoSchema>;

/** POST /api/marketplace/pedidos/[id]/pago (D16): sin body, paga todo lo pendiente. */
export const registrarPagoSchema = z
  .object({
    monto: z.number({ message: "Monto inválido" }).positive({ message: "El monto tiene que ser mayor a cero" }).optional(),
    formasPago: z.array(formaPagoSchema).min(1, { message: "Elegí el medio de pago" }).max(10).optional(),
  })
  .strict();

/** POST /api/marketplace/pedidos/[id]/nota-credito (D16): la NC del proveedor a registrar. */
export const registrarNotaCreditoSchema = z.object({ ncId: idRecepcionSchema }).strict();

/** GET /api/marketplace/asociaciones (D13). */
export const listarAsociacionesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int({ message: "Número inválido" }).min(1, { message: "Número inválido" }).max(100_000).default(1),
  limit: z.coerce.number().int({ message: "Número inválido" }).min(1, { message: "Número inválido" }).max(100).default(10),
  sortBy: z.string().max(30).optional(),
  sortOrder: z.enum(["asc", "desc"], { message: "Orden inválido" }).optional(),
  proveedorTenantId: idRecepcionSchema.optional(),
});

/** PATCH /api/marketplace/asociaciones: cambiar el artículo o el factor (D13, R5). */
export const actualizarAsociacionSchema = z
  .object({
    Id: idRecepcionSchema,
    articuloId: idRecepcionSchema.optional(),
    factor: z.number({ message: "Factor inválido" }).positive({ message: "El factor tiene que ser mayor a cero" }).optional(),
  })
  .strict()
  .refine((d) => d.articuloId !== undefined || d.factor !== undefined, {
    message: "No hay nada para cambiar: enviá el artículo o el factor",
  });

/** DELETE /api/marketplace/asociaciones?Id=. */
export const borrarAsociacionQuerySchema = z.object({ Id: idRecepcionSchema });
