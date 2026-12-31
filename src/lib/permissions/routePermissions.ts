/**
 * Mapeo de rutas a permisos de página ({modulo}:page)
 *
 * Los permisos :get y :set se verifican directamente en cada API route.
 * Este archivo solo maneja el acceso a nivel de navegación/página.
 */

/**
 * Cada ruta pide un permiso de página, o cualquiera de una lista (basta uno; vacía = libre). La
 * ruta más específica gana siempre (ver `getPermisosForRoute`).
 */
export const ROUTE_TO_PERMISO_KEY: Record<string, string | readonly string[]> = {
  "/ventas": "ventas:page",
  // Listado general (SPEC-FISC-004). El detalle `/comprobantes/[id]` sigue libre: lo abren Ventas,
  // Caja y Clientes, y la API valida su permiso.
  "/comprobantes": "comprobantes:page",
  "/comprobantes/": [],
  "/caja": "caja:page",
  // Supervisión de caja (CAJA-002 T13): se concede con su propio permiso, no con `caja:page`.
  "/caja/supervision": "caja_supervision:page",
  // El historial y el detalle de cada caja también los ve quien supervisa.
  "/caja/historial": ["caja:page", "caja_supervision:page"],
  "/clientes": "clientes:page",
  "/productos": "productos:page",
  "/proveedores": "proveedores:page",
  "/compras": "compras:page",
  // Marketplace (PROV-003 T03): gana a `/compras` por ser más específica.
  "/compras/marketplace": "marketplace:page",
  // Vínculos del proveedor; `/portal-proveedor/perfil` sigue sin permiso (solo administrador).
  "/portal-proveedor/vinculos": "vinculos:page",
  // Publicaciones del proveedor (PROV-004 T02)
  "/portal-proveedor/publicaciones": "publicaciones:page",
  // Categorías del Marketplace por rubro (PROV-011 T14): mismo permiso que Publicaciones
  "/portal-proveedor/categorias": "publicaciones:page",
  // Pedidos B2B recibidos por el proveedor (PROV-005 T02)
  "/portal-proveedor/pedidos": "pedidos_b2b:page",
  // Entregas del proveedor (PROV-008 T03)
  "/portal-proveedor/entregas": "entregas:page",
  // Reparto del proveedor (PROV-007 T02)
  "/portal-proveedor/reparto": "reparto:page",
  // Comunicados del proveedor a sus seguidores (seguir-comunicados T02)
  "/portal-proveedor/comunicados": "comunicados:page",
  // Promociones del proveedor (PROV-013 T10): mismo permiso que Comunicados
  "/portal-proveedor/promociones": "comunicados:page",
  // Preventa (SPEC-CALLE-001): además pide el módulo prendido, ver `modulos.ts`
  "/portal-proveedor/preventa": "preventa:page",
  // Lo que hacen el preventista, el repartidor y el vendedor desde el teléfono (SPEC-CALLE-002 a 004)
  "/calle": ["calle_preventa:page", "calle_reparto:page", "calle_autoventa:page"],
  "/analiticas": "analiticas:page",
  "/configuracion": "configuracion:page",
  "/empleados": "empleados:page",
  "/sucursales": "sucursales:page",
  // Transferencias de stock (SPEC-STOCK-001 D11): gana a `/sucursales` por ser más específica.
  "/sucursales/transferencias": "transferencias:page",
  "/reportes": "reportes:page",
  "/auditoria": "auditoria:page",
};

// Nombres legibles para la UI (por clave :page)
export const PERMISO_KEY_TO_NAME: Record<string, string> = {
  "ventas:page": "Ventas",
  "comprobantes:page": "Comprobantes",
  "caja:page": "Caja",
  "caja_supervision:page": "Supervisión de caja",
  "clientes:page": "Clientes",
  "productos:page": "Productos",
  "proveedores:page": "Proveedores",
  "compras:page": "Compras",
  "marketplace:page": "Mis proveedores",
  "vinculos:page": "Tiendas vinculadas",
  "publicaciones:page": "Publicaciones",
  "pedidos_b2b:page": "Pedidos",
  "entregas:page": "Entregas",
  "reparto:page": "Reparto",
  "comunicados:page": "Comunicados",
  "preventa:page": "Preventa",
  "calle_preventa:page": "Calle: preventista",
  "calle_reparto:page": "Calle: repartidor",
  "calle_autoventa:page": "Calle: autoventa",
  "analiticas:page": "Analíticas",
  "configuracion:page": "Configuración",
  "empleados:page": "Empleados",
  "sucursales:page": "Sucursales",
  "transferencias:page": "Transferencias",
  "reportes:page": "Reportes",
  "auditoria:page": "Auditoría",
};

/** Rutas ordenadas de la más específica a la más general: `/caja/supervision` gana a `/caja`. */
const RUTAS_POR_ESPECIFICIDAD = Object.entries(ROUTE_TO_PERMISO_KEY).sort(
  ([a], [b]) => b.length - a.length,
);

/**
 * Permisos de página que habilitan una ruta (alcanza con uno), o null si es libre.
 * Coincide la ruta exacta o por prefijo (`/configuracion/seguridad`); si varias
 * coinciden, vale la más específica.
 */
export function getPermisosForRoute(route: string): string[] | null {
  const normalizedRoute = route.split("?")[0].replace(/\/$/, "") || "/";

  for (const [routePath, permisoKey] of RUTAS_POR_ESPECIFICIDAD) {
    if (normalizedRoute.startsWith(routePath)) {
      if (typeof permisoKey === "string") return [permisoKey];
      return permisoKey.length > 0 ? [...permisoKey] : null;
    }
  }

  return null;
}

/**
 * Obtiene la clave del permiso requerido para una ruta (la primera, si acepta
 * varias). Para decidir el acceso usar `tienePermisoParaRuta`.
 */
export function getPermisoForRoute(route: string): string | null {
  return getPermisosForRoute(route)?.[0] ?? null;
}

/**
 * Verifica si un usuario tiene permiso para acceder a una ruta
 */
export function tienePermisoParaRuta(
  permisos: string[],
  route: string,
): boolean {
  const permisosRequeridos = getPermisosForRoute(route);

  if (!permisosRequeridos) {
    // Ruta sin permiso requerido → acceso libre
    return true;
  }

  return permisosRequeridos.some((permiso) => permisos.includes(permiso));
}

/**
 * Filtra las rutas del menú según los permisos del usuario
 */
export function filtrarRutasPorPermisos<T extends { href: string }>(
  rutas: T[],
  permisos: string[],
): T[] {
  return rutas.filter((ruta) => tienePermisoParaRuta(permisos, ruta.href));
}
