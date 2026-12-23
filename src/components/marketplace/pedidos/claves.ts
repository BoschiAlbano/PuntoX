/**
 * Clave de la consulta del número de pedidos sin confirmar que se ve en el menú (SPEC-PROV-009, D12).
 * Cuelga de `PEDIDOS_TIENDA_QUERY_KEY` (`["marketplace", "pedidos"]`): cualquier cambio de un pedido de
 * la tienda la refresca. Vive en un archivo liviano para que el menú no cargue los hooks del Marketplace.
 */
export const SIN_CONFIRMAR_QUERY_KEY = ["marketplace", "pedidos", "sin-confirmar"] as const;

/**
 * Cuántos pedidos entregados le faltan confirmar a la tienda: `sinConfirmar` de la lista de "Mis
 * pedidos", pedida con una sola fila porque el número no depende de la página ni del filtro. Si falla,
 * no hay número y el menú sigue igual.
 */
export async function pedirSinConfirmar(): Promise<number> {
  const res = await fetch("/api/marketplace/pedidos?page=1&limit=1", { credentials: "include" });
  if (!res.ok) return 0;
  const cuerpo = (await res.json().catch(() => null)) as { sinConfirmar?: number } | null;
  return Number(cuerpo?.sinConfirmar ?? 0) || 0;
}
