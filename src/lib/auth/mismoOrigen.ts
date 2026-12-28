/**
 * Si un pedido va a PuntoX. A los demás sitios (el mapa, Supabase) no se les agrega nada: un
 * encabezado propio les hace rechazar el pedido por CORS y les cuenta un dato interno.
 */
export function vaAlMismoOrigen(url: string, pagina: string): boolean {
  try {
    return new URL(url, pagina).origin === new URL(pagina).origin;
  } catch {
    return false;
  }
}
