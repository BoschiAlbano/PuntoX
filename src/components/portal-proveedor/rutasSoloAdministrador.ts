/**
 * Pantallas del portal del proveedor que ve solo el administrador (o el
 * superadmin) del comercio, sin permiso propio (SPEC-PROV-002, D9 y PD2).
 * El menú y `ProtectRoute` usan esta lista; la API lo valida igual del lado
 * del servidor.
 */
export const RUTAS_SOLO_ADMINISTRADOR: readonly string[] = [
  "/portal-proveedor/perfil",
];

/** ¿Esta ruta la ve solo el administrador? Compara por segmento, sin query ni barra final. */
export function rutaSoloAdministrador(ruta: string): boolean {
  const limpia = (ruta.split(/[?#]/)[0] ?? "").replace(/\/+$/, "");
  return RUTAS_SOLO_ADMINISTRADOR.some(
    (base) => limpia === base || limpia.startsWith(`${base}/`),
  );
}
