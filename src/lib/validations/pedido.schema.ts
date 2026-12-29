/**
 * Validaciones de las rutas de pedidos B2B (SPEC-PROV-005, §5.2).
 *
 * Todos los cuerpos son `.strict()`: un campo de más (precios, totales, disponible,
 * `tenantId`...) se rechaza, así el servidor calcula todo (R2) y el comercio sale siempre
 * de la sesión (R4). El único id de comercio que llega es `proveedorId`, el OTRO comercio:
 * solo vale si hay un vínculo con la tienda de la sesión.
 */
import { z } from "zod";
import { CANTIDAD_MAXIMA } from "@/lib/marketplace/publicacion";

/** Cuántos renglones se aceptan en un pedido o carrito. */
export const MAXIMO_RENGLONES_PEDIDO = 500;
/** Largo máximo de las notas y del motivo de rechazo (`VarChar(500)`). */
export const TEXTO_PEDIDO_MAX = 500;
/** Largo máximo del motivo de una anulación (lo recorta `anularPedido()`). */
export const MOTIVO_ANULACION_MAX = 200;
/** Largo máximo del comentario con el que el proveedor rechaza una diferencia (`PedidoB2B.ComentarioRechazo`). */
export const COMENTARIO_RECHAZO_MAX = 500;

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
const textoOpcional = (mensaje: string) =>
  z
    .string({ message: mensaje })
    .trim()
    .max(TEXTO_PEDIDO_MAX, { message: `No puede exceder los ${TEXTO_PEDIDO_MAX} caracteres` })
    .optional()
    .transform((valor) => (valor ? valor : undefined));

export const CONDICIONES_PAGO = ["CTA_CTE", "CONTRA_ENTREGA", "ANTICIPADO"] as const;
export const FORMAS_ENTREGA = ["REPARTO", "RETIRO"] as const;
export const ESTADOS_PEDIDO = [
  "EN_REVISION",
  "PENDIENTE",
  "CANCELADO",
  "RECHAZADO",
  "FACTURADO",
  "EN_REPARTO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
  "NO_ENTREGADO",
  "ANULADO",
] as const;
export const ORIGENES_PEDIDO = ["MARKETPLACE", "INTERNO", "PREVENTISTA", "AUTOVENTA"] as const;

export const condicionPagoSchema = z.enum(CONDICIONES_PAGO, { message: "Condición de pago inválida" });
export const formaEntregaSchema = z.enum(FORMAS_ENTREGA, { message: "Forma de entrega inválida" });

/** Un renglón: solo artículo y cantidad entera (en la unidad de venta). El precio nunca llega (R2). */
export const renglonPedidoSchema = z
  .object({
    articuloId: idSchema,
    cantidad: z
      .number({ message: "La cantidad tiene que ser un número" })
      .int({ message: "La cantidad tiene que ser un número entero" })
      .min(1, { message: "La cantidad tiene que ser mayor a 0" })
      .max(CANTIDAD_MAXIMA, { message: `La cantidad no puede superar ${CANTIDAD_MAXIMA}` }),
  })
  .strict();

/** Renglones sin artículos repetidos (el carrito tiene uno por artículo). */
export const renglonesSchema = z
  .array(renglonPedidoSchema, { message: "Los artículos tienen que ser una lista" })
  .max(MAXIMO_RENGLONES_PEDIDO, { message: `Un pedido admite hasta ${MAXIMO_RENGLONES_PEDIDO} artículos` })
  .refine((lista) => new Set(lista.map((r) => r.articuloId)).size === lista.length, {
    message: "Hay artículos repetidos",
  });

/**
 * POST /api/marketplace/carrito/validar: no guarda nada (D3). El carrito vacío es válido.
 * `sucursalEntregaId` y `formaEntrega` (opcionales, SPEC-PROV-007 D7) son lo que la tienda
 * está eligiendo en pantalla, para mostrarle la fecha de entrega con esos datos; sin ellos,
 * se usa la sucursal del vínculo y el reparto. Nunca llega una fecha (R3: el estricto la rechaza).
 */
export const validarCarritoSchema = z
  .object({
    proveedorId: idSchema,
    renglones: renglonesSchema,
    sucursalEntregaId: idSchema.optional(),
    formaEntrega: formaEntregaSchema.optional(),
  })
  .strict();

/**
 * POST /api/marketplace/pedidos: la tienda envía el pedido (D3 a D7, D17).
 * `totalVisto` (opcional, SPEC-PROV-013 PQ1) es el total que mostraba el carrito: solo se compara
 * con el del servidor, nunca se usa como precio (R2).
 */
export const enviarPedidoSchema = z
  .object({
    proveedorId: idSchema,
    renglones: renglonesSchema.refine((lista) => lista.length > 0, {
      message: "El pedido no tiene artículos",
    }),
    condicionPago: condicionPagoSchema,
    sucursalEntregaId: idSchema,
    notas: textoOpcional("Las notas deben ser un texto"),
    formaEntrega: formaEntregaSchema.default("REPARTO"),
    totalVisto: z
      .number({ message: "El total tiene que ser un número" })
      .min(0, { message: "El total no puede ser negativo" })
      .optional(),
  })
  .strict();

/** PATCH /api/marketplace/pedidos: la tienda cancela (D9). */
export const modificarPedidoTiendaSchema = z
  .object({
    id: idSchema,
    accion: z.literal("CANCELAR", { message: "Acción inválida" }),
  })
  .strict();

/** Número entero positivo de la query (`page`, `limit`). */
const enteroQuery = (max: number) =>
  z.coerce.number().int({ message: "Número inválido" }).min(1, { message: "Número inválido" }).max(max);

/** `?estado=` uno o varios separados por coma ("EN_REVISION,PENDIENTE"); vacío = todos. */
const estadosQuerySchema = z
  .string()
  .transform((valor) =>
    [...new Set(valor.split(",").map((e) => e.trim().toUpperCase()).filter(Boolean))],
  )
  .pipe(z.array(z.enum(ESTADOS_PEDIDO, { message: "Estado inválido" })));

/** GET /api/marketplace/pedidos: Mis pedidos (`?Id=` trae el detalle). */
export const listarPedidosTiendaQuerySchema = z.object({
  Id: idSchema.optional(),
  estado: estadosQuerySchema.optional(),
  proveedorId: idSchema.optional(),
  page: enteroQuery(100_000).default(1),
  limit: enteroQuery(100).default(10),
});

/** Booleano de la query: `"true"` / `"false"`; sin el parámetro, `false`. */
const booleanoQuery = z
  .enum(["true", "false"], { message: "Valor inválido" })
  .optional()
  .transform((valor) => valor === "true");

/** Orden de la bandeja del proveedor (SPEC-PROV-007): por fecha de alta o por fecha de entrega. */
export const ORDENES_BANDEJA = ["fechaCreacion", "fechaEntrega"] as const;

/**
 * GET /api/portal-proveedor/pedidos: la bandeja (`?Id=` trae el detalle).
 * `porVencerHoy=true` (SPEC-PROV-006 D12): pendientes cuya reserva vence hoy.
 * `paraVenta=true` (con `Id`, D1): lo que el POS precarga para facturar el pedido.
 * `zonaId` (SPEC-PROV-007): solo los pedidos de esa zona de reparto.
 * `conDiferencias=true` (SPEC-PROV-009): solo los que tienen una diferencia informada sin resolver.
 * `sortBy=fechaEntrega` (+ `sortOrder`): por fecha de entrega estimada (los que no tienen, al final).
 */
export const listarPedidosProveedorQuerySchema = z.object({
  Id: idSchema.optional(),
  estado: estadosQuerySchema.optional(),
  origen: z.enum(ORIGENES_PEDIDO, { message: "Origen inválido" }).optional(),
  q: z.string().trim().max(100, { message: "La búsqueda es demasiado larga" }).optional(),
  clienteId: idSchema.optional(),
  /** SPEC-CALLE-002: los que tomó ese preventista. */
  preventistaId: idSchema.optional(),
  porVencerHoy: booleanoQuery,
  paraVenta: booleanoQuery,
  zonaId: idSchema.optional(),
  /** SPEC-PROV-009: solo los pedidos con una diferencia de la tienda por resolver (`INFORMADA`). */
  conDiferencias: booleanoQuery,
  sortBy: z.enum(ORDENES_BANDEJA, { message: "Orden inválido" }).optional(),
  sortOrder: z.enum(["asc", "desc"], { message: "Sentido de orden inválido" }).optional(),
  page: enteroQuery(100_000).default(1),
  limit: enteroQuery(100).default(10),
});

/** POST /api/portal-proveedor/pedidos: pedido interno (D10, D17). */
export const crearPedidoInternoSchema = z
  .object({
    clienteId: idSchema,
    renglones: renglonesSchema.refine((lista) => lista.length > 0, {
      message: "El pedido no tiene artículos",
    }),
    condicionPago: condicionPagoSchema,
    formaEntrega: formaEntregaSchema.default("REPARTO"),
    notas: textoOpcional("Las notas deben ser un texto"),
  })
  .strict();

/** `?validar=true` del POST del pedido interno: devuelve los avisos sin guardar. */
export const validarInternoQuerySchema = z.object({
  validar: booleanoQuery,
});

/**
 * PATCH /api/portal-proveedor/pedidos: aceptar, rechazar, cambiar la forma de entrega
 * (PROV-005 D8, D17), volver a reservar un pedido con la reserva vencida (PROV-006 D13),
 * anularlo (PROV-008 D7) o resolver la diferencia que informó la tienda (PROV-009 D11).
 */
export const modificarPedidoProveedorSchema = z.discriminatedUnion("accion", [
  z.object({ id: idSchema, accion: z.literal("ACEPTAR") }).strict(),
  z.object({ id: idSchema, accion: z.literal("VOLVER_A_RESERVAR") }).strict(),
  z
    .object({
      id: idSchema,
      accion: z.literal("RECHAZAR"),
      motivo: z
        .string({ message: "Indicá el motivo del rechazo" })
        .trim()
        .min(1, { message: "Indicá el motivo del rechazo" })
        .max(TEXTO_PEDIDO_MAX, { message: `No puede exceder los ${TEXTO_PEDIDO_MAX} caracteres` }),
    })
    .strict(),
  z
    .object({
      id: idSchema,
      accion: z.literal("CAMBIAR_FORMA_ENTREGA"),
      formaEntrega: formaEntregaSchema,
    })
    .strict(),
  // SPEC-PROV-008 D7: anula un pedido facturado o no entregado, con la NC por el total
  z
    .object({
      id: idSchema,
      accion: z.literal("ANULAR"),
      motivo: z
        .string({ message: "El motivo tiene que ser un texto" })
        .trim()
        .max(MOTIVO_ANULACION_MAX, { message: `No puede exceder los ${MOTIVO_ANULACION_MAX} caracteres` })
        .optional()
        .transform((valor) => (valor ? valor : undefined)),
    })
    .strict(),
  // SPEC-PROV-009 D11: acepta la diferencia con una NC; el proveedor dice si la mercadería volvió
  z
    .object({
      id: idSchema,
      accion: z.literal("ACEPTAR_DIFERENCIA"),
      volvioAlDeposito: z.boolean({ message: "Indicá si la mercadería volvió al depósito" }),
    })
    .strict(),
  // SPEC-PROV-009 D11: rechaza la diferencia con un comentario para la tienda
  z
    .object({
      id: idSchema,
      accion: z.literal("RECHAZAR_DIFERENCIA"),
      comentario: z
        .string({ message: "Indicá por qué rechazás la diferencia" })
        .trim()
        .min(1, { message: "Indicá por qué rechazás la diferencia" })
        .max(COMENTARIO_RECHAZO_MAX, { message: `No puede exceder los ${COMENTARIO_RECHAZO_MAX} caracteres` }),
    })
    .strict(),
]);

export type ValidarCarritoInput = z.infer<typeof validarCarritoSchema>;
export type EnviarPedidoInput = z.infer<typeof enviarPedidoSchema>;
export type ModificarPedidoTiendaInput = z.infer<typeof modificarPedidoTiendaSchema>;
export type CrearPedidoInternoInput = z.infer<typeof crearPedidoInternoSchema>;
export type ModificarPedidoProveedorInput = z.infer<typeof modificarPedidoProveedorSchema>;
