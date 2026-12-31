/**
 * Sistema de permisos de 3 niveles.
 *
 * Fuente unica de verdad: al agregar un modulo aca se derivan automaticamente
 * labels, claves, descripciones y catalogos para UI/scripts.
 */

/**
 * Tipo de comercio para el cliente (espejo de `TipoTenant` de Prisma, sin importarlo).
 * Vive acá para que las definiciones puedan declarar `tipos` sin ciclos con `modulos.ts`.
 */
export type TipoComercio = "TIENDA" | "PROVEEDOR";

/** Forma mínima de una definición de módulo. `tipos` ausente = sirve a los dos tipos. */
/** Módulos opcionales que el comercio prende o apaga (SPEC-CALLE-001 D1). */
export type ModuloOpcional = "PREVENTA";

export interface DefinicionPermiso {
  module: string;
  label: string;
  page: string;
  get: string;
  set?: string;
  tipos?: readonly TipoComercio[];
  /** Solo se ofrece con ese módulo opcional prendido. */
  requiere?: ModuloOpcional;
}

export const PERMISSION_DEFINITIONS = {
  VENTAS: {
    module: "ventas",
    label: "Ventas",
    page: "ventas:page",
    get: "ventas:get",
    set: "ventas:set",
  },
  CAJA: {
    module: "caja",
    label: "Caja",
    page: "caja:page",
    get: "caja:get",
    set: "caja:set",
  },
  /**
   * Supervisión de caja (SPEC-CAJA-001). page: navegación; page+get: consultar
   * cajas de otras personas; page+get+set: solo cierre excepcional auditado.
   * `set` nunca habilita operar ventas, gastos ni movimientos.
   */
  CAJA_SUPERVISION: {
    module: "caja_supervision",
    label: "Supervisión de caja",
    page: "caja_supervision:page",
    get: "caja_supervision:get",
    set: "caja_supervision:set",
  },
  /**
   * Comprobantes (SPEC-FISC-003). page: navegación; get: consultar comprobantes,
   * historial de intentos fiscales y verificar en ARCA (solo lectura); set:
   * reprocesar, autorizar pendientes y recuperar autorizaciones. No resuelve
   * inconsistencias fiscales (eso es `facturacion_supervision`).
   */
  COMPROBANTES: {
    module: "comprobantes",
    label: "Comprobantes",
    page: "comprobantes:page",
    get: "comprobantes:get",
    set: "comprobantes:set",
  },
  /**
   * Facturación electrónica (SPEC-FISC-003). get: tablero y alertas fiscales;
   * set: elegir la oportunidad de autorización ("Solicitar autorización en ARCA")
   * en operaciones elegibles. No da resolución de inconsistencias.
   */
  FACTURACION: {
    module: "facturacion",
    label: "Facturación",
    page: "facturacion:page",
    get: "facturacion:get",
    set: "facturacion:set",
  },
  /**
   * Supervisión fiscal (SPEC-FISC-003). get: auditar series bloqueadas e
   * inconsistencias; set: resolver inconsistencias con motivo obligatorio.
   */
  FACTURACION_SUPERVISION: {
    module: "facturacion_supervision",
    label: "Supervisión fiscal",
    page: "facturacion_supervision:page",
    get: "facturacion_supervision:get",
    set: "facturacion_supervision:set",
  },
  PRODUCTOS: {
    module: "productos",
    label: "Productos",
    page: "productos:page",
    get: "productos:get",
    set: "productos:set",
  },
  PROVEEDORES: {
    module: "proveedores",
    label: "Proveedores",
    page: "proveedores:page",
    get: "proveedores:get",
    set: "proveedores:set",
  },
  COMPRAS: {
    module: "compras",
    label: "Compras",
    page: "compras:page",
    get: "compras:get",
    set: "compras:set",
  },
  EMPLEADOS: {
    module: "empleados",
    label: "Empleados",
    page: "empleados:page",
    get: "empleados:get",
    set: "empleados:set",
  },
  CLIENTES: {
    module: "clientes",
    label: "Clientes",
    page: "clientes:page",
    get: "clientes:get",
    set: "clientes:set",
  },
  REPORTES: {
    module: "reportes",
    label: "Reportes",
    page: "reportes:page",
    get: "reportes:get",
  },
  CONFIGURACION: {
    module: "configuracion",
    label: "Configuracion",
    page: "configuracion:page",
    get: "configuracion:get",
    set: "configuracion:set",
  },
  SUCURSALES: {
    module: "sucursales",
    label: "Sucursales",
    page: "sucursales:page",
    get: "sucursales:get",
    set: "sucursales:set",
  },
  /**
   * Transferencias de stock entre sucursales (SPEC-STOCK-001, D11). Permiso propio: quien
   * recibe mercadería en un local no tiene que poder crear ni editar sucursales.
   */
  TRANSFERENCIAS: {
    module: "transferencias",
    label: "Transferencias de stock",
    page: "transferencias:page",
    get: "transferencias:get",
    set: "transferencias:set",
  },
  AUDITORIA: {
    module: "auditoria",
    label: "Auditoria",
    page: "auditoria:page",
    get: "auditoria:get",
  },
  ANALITICAS: {
    module: "analiticas",
    label: "Analiticas",
    page: "analiticas:page",
    get: "analiticas:get",
  },
  /**
   * Vínculos comerciales del lado proveedor (SPEC-PROV-003, D12). Solo existe para
   * comercios `PROVEEDOR`: solicitudes, tiendas vinculadas e invitaciones.
   */
  VINCULOS: {
    module: "vinculos",
    label: "Vínculos comerciales",
    page: "vinculos:page",
    get: "vinculos:get",
    set: "vinculos:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Publicaciones del proveedor (SPEC-PROV-004, D11): qué artículos muestra a sus
   * tiendas vinculadas. Solo existe para comercios `PROVEEDOR`.
   */
  PUBLICACIONES: {
    module: "publicaciones",
    label: "Publicaciones",
    page: "publicaciones:page",
    get: "publicaciones:get",
    set: "publicaciones:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Pedidos B2B recibidos por el proveedor (SPEC-PROV-005, PD10): bandeja, aceptar,
   * rechazar y pedidos internos. Solo existe para comercios `PROVEEDOR`; la tienda
   * usa `marketplace:get` / `marketplace:set`.
   */
  PEDIDOS_B2B: {
    module: "pedidos_b2b",
    label: "Pedidos",
    page: "pedidos_b2b:page",
    get: "pedidos_b2b:get",
    set: "pedidos_b2b:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Entregas del proveedor (SPEC-PROV-008, D14): carga del vehículo, hoja de carga,
   * entregas y bajas de stock. Solo existe para comercios `PROVEEDOR`.
   */
  ENTREGAS: {
    module: "entregas",
    label: "Entregas",
    page: "entregas:page",
    get: "entregas:get",
    set: "entregas:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Reparto del proveedor (SPEC-PROV-007, D10): zonas, localidades, días y fechas sin
   * reparto, y la configuración de entrega. Solo existe para comercios `PROVEEDOR`.
   */
  REPARTO: {
    module: "reparto",
    label: "Reparto",
    page: "reparto:page",
    get: "reparto:get",
    set: "reparto:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Comunicados del proveedor (PD13): novedades a sus seguidores y métricas. Solo existe
   * para comercios `PROVEEDOR`; la tienda las lee con `marketplace`.
   */
  COMUNICADOS: {
    module: "comunicados",
    label: "Comunicados",
    page: "comunicados:page",
    get: "comunicados:get",
    set: "comunicados:set",
    tipos: ["PROVEEDOR"],
  },
  /**
   * Preventa (SPEC-CALLE-001, D2): zonas de venta, cartera, ruta y panel, para la
   * administración del proveedor. Los tres módulos de calle piden la preventa activa.
   */
  PREVENTA: {
    module: "preventa",
    label: "Preventa",
    page: "preventa:page",
    get: "preventa:get",
    set: "preventa:set",
    tipos: ["PROVEEDOR"],
    requiere: "PREVENTA",
  },
  /** Lo que hace el preventista en la calle (SPEC-CALLE-001 D2; lo usa la spec 19). */
  CALLE_PREVENTA: {
    module: "calle_preventa",
    label: "Calle: preventista",
    page: "calle_preventa:page",
    get: "calle_preventa:get",
    set: "calle_preventa:set",
    tipos: ["PROVEEDOR"],
    requiere: "PREVENTA",
  },
  /** Lo que hace el repartidor en la calle (SPEC-CALLE-001 D2; lo usa la spec 20). */
  CALLE_REPARTO: {
    module: "calle_reparto",
    label: "Calle: repartidor",
    page: "calle_reparto:page",
    get: "calle_reparto:get",
    set: "calle_reparto:set",
    tipos: ["PROVEEDOR"],
    requiere: "PREVENTA",
  },
  /** Vender desde el vehículo (SPEC-CALLE-004 D2). No viene en ningún perfil predefinido. */
  CALLE_AUTOVENTA: {
    module: "calle_autoventa",
    label: "Calle: autoventa",
    page: "calle_autoventa:page",
    get: "calle_autoventa:get",
    set: "calle_autoventa:set",
    tipos: ["PROVEEDOR"],
    requiere: "PREVENTA",
  },
  /**
   * Marketplace del lado tienda (SPEC-PROV-003, D12): "Mis proveedores" y, más
   * adelante, las pantallas de las specs 7 y 8. Solo existe para comercios `TIENDA`.
   */
  MARKETPLACE: {
    module: "marketplace",
    label: "Marketplace",
    page: "marketplace:page",
    get: "marketplace:get",
    set: "marketplace:set",
    tipos: ["TIENDA"],
  },
} as const satisfies Record<string, DefinicionPermiso>;

type PermissionDefinitions = typeof PERMISSION_DEFINITIONS;
type PermissionDefinitionKey = keyof PermissionDefinitions;
type WritablePermissionDefinitionKey = {
  [K in PermissionDefinitionKey]: PermissionDefinitions[K] extends {
    set: string;
  }
    ? K
    : never;
}[PermissionDefinitionKey];

export type PermissionModule =
  PermissionDefinitions[PermissionDefinitionKey]["module"];
export type WritablePermissionModule =
  PermissionDefinitions[WritablePermissionDefinitionKey]["module"];

export const PAGE_PERMISSIONS = Object.fromEntries(
  Object.entries(PERMISSION_DEFINITIONS).map(([key, definition]) => [
    key,
    definition.page,
  ]),
) as {
  [K in PermissionDefinitionKey]: PermissionDefinitions[K]["page"];
};

export const GET_PERMISSIONS = Object.fromEntries(
  Object.entries(PERMISSION_DEFINITIONS).map(([key, definition]) => [
    key,
    definition.get,
  ]),
) as {
  [K in PermissionDefinitionKey]: PermissionDefinitions[K]["get"];
};

export const SET_PERMISSIONS = Object.fromEntries(
  Object.entries(PERMISSION_DEFINITIONS)
    .filter(
      (
        entry,
      ): entry is [
        WritablePermissionDefinitionKey,
        PermissionDefinitions[WritablePermissionDefinitionKey],
      ] => "set" in entry[1],
    )
    .map(([key, definition]) => [key, definition.set]),
) as {
  [K in WritablePermissionDefinitionKey]: PermissionDefinitions[K] extends {
    set: string;
  }
    ? PermissionDefinitions[K]["set"]
    : never;
};

export type PagePermission =
  (typeof PAGE_PERMISSIONS)[keyof typeof PAGE_PERMISSIONS];
export type GetPermission =
  (typeof GET_PERMISSIONS)[keyof typeof GET_PERMISSIONS];
export type SetPermission =
  (typeof SET_PERMISSIONS)[keyof typeof SET_PERMISSIONS];
export type Permission = PagePermission | GetPermission | SetPermission;

// Alias legacy: evita la colision previa de spreads y mantiene compatibilidad.
export const PERMISSIONS = PAGE_PERMISSIONS;

export const PERMISSION_MODULES = Object.values(PERMISSION_DEFINITIONS).map(
  (definition) => definition.module,
) as PermissionModule[];

export const WRITABLE_MODULES = Object.values(PERMISSION_DEFINITIONS)
  .filter(
    (
      definition,
    ): definition is PermissionDefinitions[WritablePermissionDefinitionKey] =>
      "set" in definition,
  )
  .map((definition) => definition.module) as WritablePermissionModule[];

export const PERMISSION_MODULE_LABELS = Object.fromEntries(
  Object.values(PERMISSION_DEFINITIONS).map((definition) => [
    definition.module,
    definition.label,
  ]),
) as Record<PermissionModule, string>;

export function getModulePermissions(module: PermissionModule): Permission[] {
  const definition = Object.values(PERMISSION_DEFINITIONS).find(
    (item) => item.module === module,
  );

  if (!definition) return [];

  const permissions: Permission[] = [definition.page, definition.get];
  if ("set" in definition) {
    permissions.push(definition.set);
  }

  return permissions;
}

export const ALL_PERMISSIONS = PERMISSION_MODULES.flatMap((module) =>
  getModulePermissions(module),
) as Permission[];

/**
 * Definiciones visibles para un tipo de comercio, en el orden de siempre.
 * Un módulo sin `tipos` sirve a los dos. `definiciones` se inyecta solo en tests.
 * Los que piden un módulo opcional salen solo si está en `activos`.
 */
export function modulosDePermisos(
  tipo: TipoComercio,
  definiciones: Readonly<Record<string, DefinicionPermiso>> = PERMISSION_DEFINITIONS,
  activos: readonly ModuloOpcional[] = [],
): DefinicionPermiso[] {
  return Object.values(definiciones).filter(
    (definicion) =>
      (!definicion.tipos || definicion.tipos.includes(tipo)) &&
      (!definicion.requiere || activos.includes(definicion.requiere)),
  );
}

/** Claves `page/get/set` permitidas para un tipo de comercio. */
export function clavesDeTipo(
  tipo: TipoComercio,
  definiciones: Readonly<Record<string, DefinicionPermiso>> = PERMISSION_DEFINITIONS,
): string[] {
  return modulosDePermisos(tipo, definiciones).flatMap((definicion) => {
    const claves = [definicion.page, definicion.get];
    if (definicion.set) claves.push(definicion.set);
    return claves;
  });
}

/** Definición del módulo al que pertenece una clave (`undefined` si no existe). */
export function moduloDeClave(
  clave: string,
  definiciones: Readonly<Record<string, DefinicionPermiso>> = PERMISSION_DEFINITIONS,
): DefinicionPermiso | undefined {
  return Object.values(definiciones).find(
    (definicion) =>
      definicion.page === clave ||
      definicion.get === clave ||
      definicion.set === clave,
  );
}

export function getModuleLabel(module: PermissionModule): string {
  return PERMISSION_MODULE_LABELS[module] ?? module;
}

/** Descripciones específicas (las claves fiscales necesitan más que "Acceso a Modificar"). */
const DESCRIPCIONES_ESPECIFICAS: Record<string, string> = {
  "comprobantes:page": "Ver la pantalla de comprobantes",
  "comprobantes:get":
    "Consultar comprobantes, su historial de intentos fiscales y verificar en ARCA (solo lectura)",
  "comprobantes:set":
    "Reprocesar comprobantes rechazados, autorizar pendientes y recuperar autorizaciones en ARCA",
  "facturacion:page": "Ver la sección de facturación electrónica",
  "facturacion:get": "Consultar el tablero y las alertas de facturación electrónica",
  "facturacion:set":
    "Elegir cuándo solicitar la autorización en ARCA en las operaciones elegibles (no resuelve inconsistencias)",
  "facturacion_supervision:page": "Ver la sección de supervisión fiscal",
  "facturacion_supervision:get":
    "Auditar series fiscales bloqueadas e inconsistencias con ARCA",
  "facturacion_supervision:set":
    "Resolver inconsistencias fiscales con motivo obligatorio",
};

export function getPermissionDescription(permission: string): string {
  const especifica = DESCRIPCIONES_ESPECIFICAS[permission];
  if (especifica) return especifica;
  const [module, level] = permission.split(":");
  const label = PERMISSION_MODULE_LABELS[module as PermissionModule] ?? module;

  switch (level) {
    case "page":
      return `Acceso a Pagina de ${label}`;
    case "get":
      return `Acceso a Obtener ${label}`;
    case "set":
      return `Acceso a Modificar ${label}`;
    default:
      return `Acceso a ${label}`;
  }
}

export const PERMISSION_DESCRIPTIONS = Object.fromEntries(
  ALL_PERMISSIONS.map((permission) => [
    permission,
    getPermissionDescription(permission),
  ]),
) as Record<Permission, string>;
