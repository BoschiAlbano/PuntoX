/**
 * Módulos por tipo de comercio (SPEC-PROV-002, D4).
 *
 * Único lugar del frontend que pregunta por el tipo de comercio (R2): el menú,
 * `ProtectRoute`, el onboarding y el editor de roles reciben la respuesta de acá.
 * Funciones puras, sin Prisma: se pueden importar desde el cliente. Un tipo vacío
 * o desconocido se trata como `TIENDA` (R8).
 */

import {
  modulosDePermisos as modulosDePermisosDe,
  clavesDeTipo as clavesDeTipoDe,
  type DefinicionPermiso,
  type ModuloOpcional,
  type TipoComercio,
} from "@/lib/constants/permissions";

export type { TipoComercio, DefinicionPermiso };

/** Pasos del asistente de onboarding (ids reales de `onboarding/page.tsx`). */
export type PasoOnboardingId =
  | "perfil"
  | "perfil-comercial"
  | "fiscal"
  | "ventas"
  | "seguridad"
  | "notificaciones";

/** Rendiciones de la calle (SPEC-CALLE-003): el menú la ofrece con la preventa o si quedó alguna. */
export const RUTA_RENDICIONES = "/caja/rendiciones";

/** Prefijos de pantalla (y de API de pantalla) que sirven a un solo tipo. */
export const PREFIJOS_EXCLUSIVOS: readonly {
  prefijo: string;
  tipo: TipoComercio;
}[] = [
  { prefijo: "/portal-proveedor", tipo: "PROVEEDOR" },
  { prefijo: "/compras/marketplace", tipo: "TIENDA" },
  { prefijo: RUTA_RENDICIONES, tipo: "PROVEEDOR" },
  // Pide además el módulo de preventa, pero con el módulo apagado no se redirige: la pantalla
  // lo explica. Mandar al inicio a quien solo tiene calle sería una vuelta infinita.
  { prefijo: "/calle", tipo: "PROVEEDOR" },
];

/** Pantallas de un módulo opcional: existen solo si el comercio lo prendió (SPEC-CALLE-001 R1). */
const PREFIJOS_MODULO: readonly { prefijo: string; modulo: ModuloOpcional }[] = [
  { prefijo: "/portal-proveedor/preventa", modulo: "PREVENTA" },
];

/**
 * Módulos opcionales prendidos del comercio de la sesión (`tenant` de `/api/auth/me`).
 * Es el único lugar del frontend que lo mira.
 */
export function modulosActivos(tenant: unknown): ModuloOpcional[] {
  const t = tenant as
    | { Tipo?: unknown; PerfilProveedor?: { ModuloPreventaActivo?: unknown } | null }
    | null
    | undefined;
  return tipoComercioDe(t?.Tipo) === "PROVEEDOR" &&
    t?.PerfilProveedor?.ModuloPreventaActivo === true
    ? ["PREVENTA"]
    : [];
}

/** Normaliza cualquier valor al tipo de comercio; vacío o desconocido = `TIENDA` (R8). */
export function tipoComercioDe(valor: unknown): TipoComercio {
  return valor === "PROVEEDOR" ? "PROVEEDOR" : "TIENDA";
}

/** Quita query, hash y barras finales para comparar por segmentos. */
function normalizarRuta(ruta: string): string {
  const sinQuery = ruta.split(/[?#]/)[0] ?? "";
  return sinQuery.length > 1 ? sinQuery.replace(/\/+$/, "") : sinQuery;
}

/**
 * ¿Esta ruta es para este tipo de comercio? Los prefijos exclusivos se comparan
 * por segmento (`/portal-proveedores-x` no cuenta como `/portal-proveedor`). Las de
 * un módulo opcional piden además que esté en `activos`.
 */
export function rutaPermitida(
  tipo: unknown,
  ruta: string,
  activos: readonly ModuloOpcional[] = [],
): boolean {
  const tipoNormal = tipoComercioDe(tipo);
  const limpia = normalizarRuta(ruta);
  const cae = (prefijo: string) => limpia === prefijo || limpia.startsWith(`${prefijo}/`);
  return (
    PREFIJOS_EXCLUSIVOS.every((p) => !cae(p.prefijo) || p.tipo === tipoNormal) &&
    PREFIJOS_MODULO.every((p) => !cae(p.prefijo) || activos.includes(p.modulo))
  );
}

/** Definiciones de permisos visibles para el tipo (los 17 módulos comunes sirven a los dos). */
export function modulosDePermisos(
  tipo: unknown,
  definiciones?: Readonly<Record<string, DefinicionPermiso>>,
  activos: readonly ModuloOpcional[] = [],
): DefinicionPermiso[] {
  return modulosDePermisosDe(tipoComercioDe(tipo), definiciones, activos);
}

/** Claves `page/get/set` permitidas para el tipo. */
export function clavesDeTipo(
  tipo: unknown,
  definiciones?: Readonly<Record<string, DefinicionPermiso>>,
): string[] {
  return definiciones
    ? clavesDeTipoDe(tipoComercioDe(tipo), definiciones)
    : clavesDeTipoDe(tipoComercioDe(tipo));
}

/** Ids de los pasos del onboarding; el proveedor suma "perfil-comercial" tras "perfil" (D10). */
export function pasosOnboarding(tipo: unknown): PasoOnboardingId[] {
  const comunes: PasoOnboardingId[] = [
    "perfil",
    "fiscal",
    "ventas",
    "seguridad",
    "notificaciones",
  ];
  if (tipoComercioDe(tipo) !== "PROVEEDOR") return comunes;
  return ["perfil", "perfil-comercial", ...comunes.slice(1)];
}
