/**
 * Acciones permitidas de la resolución supervisada de una inconsistencia fiscal
 * (SPEC-FISC-003, FIS-D10) y largo del motivo.
 *
 * Módulo puro, sin Prisma ni red: lo comparten el servicio (`recuperacion.ts`), el
 * esquema Zod de la ruta y el modal de la UI, para que los literales vivan en un solo lugar.
 *
 * - `REVERIFICAR_Y_CONSOLIDAR`: vuelve a consultar ARCA; solo consolida si ahora coincide
 *   por completo y hay CAE.
 * - `DERIVAR_A_SOPORTE`: no cambia estados; deja la derivación auditada y la exportación
 *   sanitizada para soporte.
 *
 * Ninguna acción permite cargar un CAE a mano, vincular uno ajeno ni liberar la reserva.
 */
export const ACCIONES_RESOLUCION = ["REVERIFICAR_Y_CONSOLIDAR", "DERIVAR_A_SOPORTE"] as const;
export type AccionResolucion = (typeof ACCIONES_RESOLUCION)[number];

/** Largo mínimo del motivo de una resolución supervisada. */
export const MOTIVO_MIN = 10;
/** Largo máximo del motivo de una resolución supervisada. */
export const MOTIVO_MAX = 500;
