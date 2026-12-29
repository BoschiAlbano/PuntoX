/**
 * A qué pantalla va cada usuario del módulo de calle (SPEC-CALLE-002 D1, PD10). Función pura, sin
 * Prisma: la usan `ProtectRoute` y el diseño del panel.
 *
 * No hay vueltas infinitas: `/dashboard` manda a `/calle` solo a quien cumple `soloDeCalle`, que
 * incluye el permiso de `/calle`; y `/calle` manda a `/dashboard` solo a quien no lo tiene. Con el
 * módulo apagado, `/calle` no redirige: muestra un mensaje.
 */
import { tienePermisoParaRuta } from "@/lib/permissions/routePermissions";
import { tipoComercioDe } from "@/lib/tenant/modulos";

export const RUTA_CALLE = "/calle";

interface UsuarioDeSesion {
  tenant: { Tipo?: unknown } | null | undefined;
  permissions: readonly string[];
  isAdministrador: boolean;
  isSuperAdmin: boolean;
}

/** ¿Las únicas pantallas que puede abrir son las de calle? */
export function soloDeCalle(u: UsuarioDeSesion): boolean {
  if (u.isAdministrador || u.isSuperAdmin) return false;
  if (tipoComercioDe(u.tenant?.Tipo) !== "PROVEEDOR") return false;
  const pantallas = u.permissions.filter((p) => p.endsWith(":page"));
  return tienePermisoParaRuta(pantallas, RUTA_CALLE) && pantallas.every((p) => p.startsWith("calle_"));
}
