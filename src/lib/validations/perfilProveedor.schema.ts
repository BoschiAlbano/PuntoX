import { z } from "zod";

/** Largo máximo de la descripción (coincide con `PerfilProveedor.Descripcion`). */
export const DESCRIPCION_PERFIL_MAX = 1000;

/** Monto mínimo de un pedido: tope de `Decimal(18, 2)` redondeado a un número seguro. */
export const MONTO_MINIMO_PEDIDO_MAX = 999_999_999_999;

/** Días de tolerancia de deuda vencida: tope razonable (un año). */
export const DIAS_TOLERANCIA_MAX = 365;

/** Días de vigencia de la reserva de un pedido: 0 = no vence, tope un mes (PROV-006 D11). */
export const DIAS_VIGENCIA_RESERVA_MAX = 30;

/**
 * Cuerpo del PATCH del perfil del proveedor (SPEC-PROV-002 D8; SPEC-PROV-005 D5,
 * D6, D7 y D17 suman los campos de pedidos; SPEC-PROV-006 D11 suma la vigencia de la reserva).
 * `.strict()`: cualquier campo de más (por ejemplo `tenantId`) se rechaza, así
 * el comercio sale siempre de la sesión (R7). Hace falta al menos un campo.
 */
export const perfilProveedorSchema = z
  .object({
    descripcion: z
      .string({ message: "La descripción debe ser un texto" })
      .trim()
      .max(DESCRIPCION_PERFIL_MAX, {
        message: `La descripción no puede exceder los ${DESCRIPCION_PERFIL_MAX} caracteres`,
      })
      // Vacía (o solo espacios) borra la descripción
      .transform((valor) => (valor === "" ? null : valor))
      .nullable()
      .optional(),
    depositoPedidosId: z
      .number({ message: "El depósito de pedidos debe ser un número" })
      .int({ message: "El depósito de pedidos no es válido" })
      .positive({ message: "El depósito de pedidos no es válido" })
      .optional(),
    /** Monto mínimo del pedido, con IVA y sin percepciones (D5). 0 = sin mínimo. */
    montoMinimoPedido: z
      .number({ message: "El monto mínimo debe ser un número" })
      .min(0, { message: "El monto mínimo no puede ser negativo" })
      .max(MONTO_MINIMO_PEDIDO_MAX, { message: "El monto mínimo es demasiado alto" })
      .transform((valor) => Math.round(valor * 100) / 100)
      .optional(),
    /** Acepta "contra entrega" como condición de pago (D6). */
    aceptaContraEntrega: z
      .boolean({ message: "Indicá si acepta contra entrega" })
      .optional(),
    /** Acepta "anticipado" como condición de pago (D6). */
    aceptaAnticipado: z.boolean({ message: "Indicá si acepta pago anticipado" }).optional(),
    /** Días de atraso que se toleran antes de pasar el pedido a revisión (D7). */
    diasToleranciaDeudaVencida: z
      .number({ message: "Los días de tolerancia deben ser un número" })
      .int({ message: "Los días de tolerancia deben ser un número entero" })
      .min(0, { message: "Los días de tolerancia no pueden ser negativos" })
      .max(DIAS_TOLERANCIA_MAX, {
        message: `Los días de tolerancia no pueden superar ${DIAS_TOLERANCIA_MAX}`,
      })
      .optional(),
    /** Todos los pedidos de las tiendas pasan por revisión (D7). */
    revisarTodosLosPedidos: z
      .boolean({ message: "Indicá si se revisan todos los pedidos" })
      .optional(),
    /** Los clientes pueden retirar en el local (D17). */
    permiteRetiro: z.boolean({ message: "Indicá si los clientes pueden retirar" }).optional(),
    /** Días que dura la reserva de un pedido; 0 = no vence (SPEC-PROV-006 D11). */
    diasVigenciaReserva: z
      .number({ message: "Los días de vigencia de la reserva deben ser un número" })
      .int({ message: "Los días de vigencia de la reserva deben ser un número entero" })
      .min(0, { message: "Los días de vigencia de la reserva no pueden ser negativos" })
      .max(DIAS_VIGENCIA_RESERVA_MAX, {
        message: `Los días de vigencia de la reserva no pueden superar ${DIAS_VIGENCIA_RESERVA_MAX}`,
      })
      .optional(),
    /** Aparecer en el directorio del Marketplace; solo rige si está verificado (SPEC-PROV-011). */
    mostrarEnDirectorio: z
      .boolean({ message: "Indicá si querés aparecer en el directorio" })
      .optional(),
    /** Qué precios ve quien no es cliente (SPEC-PROV-011). */
    preciosPublicos: z
      .enum(["OCULTOS", "LISTA_POR_DEFECTO"], { message: "El modo de precios no es válido" })
      .optional(),
    /** Prende o apaga el módulo de preventa (SPEC-CALLE-001 D1). */
    moduloPreventaActivo: z
      .boolean({ message: "Indicá si usás el módulo de preventa" })
      .optional(),
    /** Avisa a las tiendas el día antes de la visita (SPEC-CALLE-002 D11). */
    avisarVisita: z.boolean({ message: "Indicá si avisás las visitas" }).optional(),
    /** Pide foto o firma al entregar desde la calle (SPEC-CALLE-003 D6). */
    pedirComprobanteEntrega: z
      .boolean({ message: "Indicá si pedís foto o firma al entregar" })
      .optional(),
    /** Los preventistas pueden cobrar en sus visitas (SPEC-CALLE-003 D7). */
    preventistaCobra: z.boolean({ message: "Indicá si los preventistas pueden cobrar" }).optional(),
    /** Los preventistas pueden entregar en el momento (SPEC-CALLE-002 D9). */
    entregaEnCalle: z
      .boolean({ message: "Indicá si los preventistas pueden entregar en el momento" })
      .optional(),
    /** Se puede vender desde el vehículo (SPEC-CALLE-004 D1). */
    autoventa: z.boolean({ message: "Indicá si se puede vender desde el vehículo" }).optional(),
  })
  .strict()
  .refine((datos) => Object.values(datos).some((valor) => valor !== undefined), {
    message: "Indicá al menos un dato para actualizar",
  });

export type PerfilProveedorInput = z.infer<typeof perfilProveedorSchema>;
