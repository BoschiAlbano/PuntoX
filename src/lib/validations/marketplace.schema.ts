/**
 * Validaciones de las rutas de la tienda en el Marketplace (SPEC-PROV-003, §5.2).
 *
 * Todos los cuerpos son `.strict()`: un campo de más (por ejemplo `tenantId` o
 * `tiendaTenantId`) se rechaza, así el comercio sale siempre de la sesión (R1).
 * El único id de comercio que llega en un body es `proveedorTenantId`: es el
 * OTRO comercio y la ruta lo valida (proveedor activo y distinto de la tienda).
 */
import { z } from "zod";

/** Largo máximo del mensaje de la solicitud y del motivo (coincide con la base). */
export const TEXTO_VINCULO_MAX = 500;

/** Id que viene de la pantalla: número entero positivo (o su texto). */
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

/** Texto opcional: vacío o solo espacios cuenta como no enviado. */
const textoOpcional = (max: number, mensaje: string) =>
  z
    .string({ message: mensaje })
    .trim()
    .max(max, { message: `No puede exceder los ${max} caracteres` })
    .optional()
    .transform((valor) => (valor ? valor : undefined));

/** Lo que completa la tienda al crear el proveedor local (D7, D13). */
const crearProveedorLocalSchema = z
  .object({
    mail: z
      .string({ message: "El mail debe ser un texto" })
      .trim()
      .max(250, { message: "El mail no puede exceder los 250 caracteres" })
      .optional()
      .transform((valor) => (valor ? valor.toLowerCase() : undefined))
      .pipe(z.email({ message: "Email inválido" }).optional()),
    localidadId: idSchema.optional(),
    condicionIvaId: idSchema.optional(),
  })
  .strict();

/** Proveedor local de la tienda: uno suyo o uno nuevo (D7, PD5). */
export const proveedorLocalSchema = z.union([
  z.object({ proveedorId: idSchema }).strict(),
  z.object({ crear: crearProveedorLocalSchema }).strict(),
]);

/** GET /api/marketplace/proveedores/buscar?cuit= (D6). */
export const buscarProveedorQuerySchema = z.object({
  cuit: z
    .string({ message: "Indicá el CUIT del proveedor" })
    .trim()
    .min(1, { message: "Indicá el CUIT del proveedor" })
    .max(20, { message: "El CUIT no es válido" }),
});

/** Estados que acepta el filtro del listado. */
export const ESTADOS_VINCULO = [
  "PENDIENTE",
  "APROBADO",
  "RECHAZADO",
  "SUSPENDIDO",
  "BLOQUEADO",
  "CANCELADO",
] as const;

/** GET /api/marketplace/vinculos?estado= */
export const listarVinculosQuerySchema = z.object({
  estado: z.enum(ESTADOS_VINCULO, { message: "Estado inválido" }).optional(),
});

/** POST /api/marketplace/vinculos: solicitar ser cliente de un proveedor (D6, D7). */
export const solicitarVinculoSchema = z
  .object({
    proveedorTenantId: idSchema,
    sucursalEntregaId: idSchema,
    mensaje: textoOpcional(TEXTO_VINCULO_MAX, "El mensaje debe ser un texto"),
    proveedorLocal: proveedorLocalSchema,
  })
  .strict();

/** PATCH /api/marketplace/vinculos: cancelar o cambiar la sucursal de entrega. */
export const modificarVinculoSchema = z.discriminatedUnion("accion", [
  z
    .object({
      id: idSchema,
      accion: z.literal("CANCELAR"),
      motivo: textoOpcional(TEXTO_VINCULO_MAX, "El motivo debe ser un texto"),
    })
    .strict(),
  z
    .object({
      id: idSchema,
      accion: z.literal("CAMBIAR_SUCURSAL"),
      sucursalEntregaId: idSchema,
    })
    .strict(),
]);

/** POST /api/marketplace/invitaciones/[token]: aceptar la invitación (D4, D7). */
export const aceptarInvitacionSchema = z
  .object({
    sucursalEntregaId: idSchema,
    proveedorLocal: proveedorLocalSchema,
  })
  .strict();

export type SolicitarVinculoInput = z.infer<typeof solicitarVinculoSchema>;
export type ModificarVinculoInput = z.infer<typeof modificarVinculoSchema>;
export type AceptarInvitacionInput = z.infer<typeof aceptarInvitacionSchema>;
