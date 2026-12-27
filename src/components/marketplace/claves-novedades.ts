/**
 * Claves de las novedades de la tienda (SPEC-PROV-012, D11) y la cantidad sin leer del menú. Archivo
 * liviano: el menú no carga los hooks del Marketplace.
 */
export const NOVEDADES_QUERY_KEY = ["marketplace", "novedades"] as const;
export const NOVEDADES_SIN_LEER_QUERY_KEY = [...NOVEDADES_QUERY_KEY, "sin-leer"] as const;

/** Cuántas novedades tiene sin leer la tienda. Si falla, no hay número y el menú sigue igual. */
export async function pedirNovedadesSinLeer(): Promise<number> {
  const res = await fetch("/api/marketplace/novedades?soloContador=true", { credentials: "include" });
  if (!res.ok) return 0;
  const cuerpo = (await res.json().catch(() => null)) as { sinLeer?: number } | null;
  return Number(cuerpo?.sinLeer ?? 0) || 0;
}
