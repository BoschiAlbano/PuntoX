/**
 * Claves de TanStack Query de los pedidos del proveedor (SPEC-PROV-005, T11).
 * Archivo liviano: lo importa también el menú lateral para refrescar el número de
 * pedidos en revisión sin traer el resto de la pantalla.
 */

/** Tabla de la bandeja (las mutaciones la invalidan). */
export const PEDIDOS_QUERY_KEY = "pedidos-proveedor";

/** Detalle de un pedido: `[PEDIDO_DETALLE_QUERY_KEY, id]`. */
export const PEDIDO_DETALLE_QUERY_KEY = "pedido-proveedor-detalle";

/** Número de pedidos en revisión (menú y pestaña "En revisión"). */
export const PEDIDOS_RESUMEN_QUERY_KEY = ["pedidos-proveedor-resumen"] as const;
