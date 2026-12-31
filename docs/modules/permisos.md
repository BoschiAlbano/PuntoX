# Módulo: Permisos y roles

**Actualizado:** 17 de diciembre de 2026 (módulo `reparto`, SPEC-PROV-007; módulo `pedidos_b2b`, SPEC-PROV-005; permisos por tipo de comercio desde SPEC-PROV-002)

Quién puede ver y hacer qué. Los roles se administran desde Empleados ([empleados-roles.md](empleados-roles.md)); acá está el modelo de permisos y cómo se verifica.

---

## 1. Modelo

### Tres niveles por módulo
Definidos en **un solo lugar**: `PERMISSION_DEFINITIONS` en `src/lib/constants/permissions.ts`. De ahí salen `PAGE_PERMISSIONS`, `GET_PERMISSIONS` y `SET_PERMISSIONS` (re-exportados también desde `src/lib/constants/comprobantes.ts`).

| Nivel | Clave | Qué habilita |
|---|---|---|
| Página | `modulo:page` | Ver la pantalla y su entrada en el menú |
| Lectura | `modulo:get` | Los GET de la API del módulo |
| Escritura | `modulo:set` | POST / PUT / PATCH / DELETE |

| Módulo | page | get | set |
|---|---|---|---|
| `ventas`, `caja`, `productos`, `proveedores`, `compras`, `empleados`, `clientes`, `configuracion`, `sucursales`, `transferencias` | ✅ | ✅ | ✅ |
| `comprobantes`, `facturacion`, `facturacion_supervision` (SPEC-FISC-003) | ✅ | ✅ | ✅ |
| `reportes`, `auditoria`, `analiticas` | ✅ | ✅ | — (solo lectura) |

**Módulos fiscales** (detalle y aviso para roles existentes en [facturacion-afip.md](facturacion-afip.md#6-permisos)): `comprobantes:get` consulta comprobantes, historial fiscal y verifica en ARCA (solo lectura); `comprobantes:set` reprocesa, autoriza pendientes, recupera, corrige un comprobante rechazado y lanza el reproceso masivo; `facturacion:get` abre el tablero ARCA y `facturacion:set` elige la oportunidad de autorización; `facturacion_supervision:set` resuelve inconsistencias con motivo. Las rutas validan además el acceso a la sucursal **del comprobante**. Ningún rol existente recibe estos permisos solo.

### Roles (`Perfiles.Tipo`)
| Tipo | Permisos |
|---|---|
| `SUPERADMIN` | Todo, en todos los comercios, más el panel `/admin`. Rol de plataforma |
| `ADMINISTRADOR` | Todos los permisos de su comercio (no necesita tenerlos asignados) |
| `EMPLEADO` | Solo los marcados en su rol (`PerfilPermiso`) |

Tablas: `Perfiles` (roles), `Permiso` (catálogo de claves), `PerfilPermiso` (permisos de cada rol), `PerfilUsuario` (rol de cada usuario).

## 2. Verificación en la API

```ts
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CLIENTES,
    });
    // ...
  } catch (error) {
    return handleError(error);
  }
}
```

`getAuthContext` (ver [ARCHITECTURE.md](../ARCHITECTURE.md#4-flujo-de-una-petición)):
1. Superadmin y administrador pasan siempre.
2. Para el resto busca el permiso en el JWT (`app_metadata.permissions`).
3. Si no está, **recalcula desde la base** (`calcularPermisosUsuario`) por si el token quedó viejo después de un cambio de rol; si tampoco está, 403.

`requirePermiso()` (`src/lib/requirePermiso.ts`) es el helper anterior; las rutas nuevas usan `getAuthContext`.

### Permisos en el JWT
- `actualizarPermisosEnJWT` (`src/lib/auth/updateUserPermissions.ts`) guarda las claves en `app_metadata.permissions`. Se llama al crear un comercio o un empleado, al cambiarle el rol, al editar un rol (a todos sus usuarios) y desde `POST /api/auth/sync-permissions`.
- `GET /api/permisos` devuelve los permisos del usuario actual (primero del JWT).

## 3. Verificación en el frontend

- `useUserStore` (`src/store/useUserStore.ts`) guarda permisos y roles del usuario.
- `canAccessRoute(ruta)` / `hasPermission(ruta)` usan `tienePermisoParaRuta` de `src/lib/permissions/routePermissions.ts`, que mapea cada ruta a su `modulo:page`.
- `components/auth/ProtectRoute.tsx` redirige si la página no está permitida; `Sidebar` oculta lo que no se puede ver.

El frontend **solo oculta**: la seguridad real está en la API.

## 4. Reglas de seguridad

- Un administrador de comercio no puede crear ni cambiar un rol a tipo `SUPERADMIN` (corregido el 27/11/2026).
- Las rutas `/api/admin/*` son solo para superadmin.
- Las tasas de IVA (catálogo global) solo las modifica el superadmin.
- El dashboard (`/api/dashboard/*`) es visible para cualquier usuario con sesión (decisión del 27/11/2026).
- `src/app/api/permisos-rutas.test.ts` fija el permiso exigido por las rutas sensibles: si se cambia uno sin querer, falla.

El permiso de cada operación está en [API.md](../API.md).

## 5. Permisos por tipo de comercio (SPEC-PROV-002)

Un comercio es una **tienda** o un **proveedor** ([portal-proveedor.md](portal-proveedor.md)). Cada módulo de `PERMISSION_DEFINITIONS` puede declarar para qué tipos es con el campo opcional `tipos` (`readonly ("TIENDA" | "PROVEEDOR")[]`); **si no lo declara, sirve a los dos**. Desde SPEC-STOCK-001 (23/12/2026) hay 23 módulos, y desde SPEC-PROV-012 (26/12/2026), 24: `vinculos`, `publicaciones`, `pedidos_b2b`, `entregas`, `reparto` y `comunicados` (`tipos: ["PROVEEDOR"]`) y `marketplace` (`tipos: ["TIENDA"]`) son de un solo tipo y los otros 17 sirven a los dos, así que el proveedor ve **23 módulos y 66 claves**, y la tienda **18 módulos y 51 claves** (`routePermissions.ts` mapea `/portal-proveedor/vinculos` a `vinculos:page`, `/portal-proveedor/publicaciones` a `publicaciones:page`, `/portal-proveedor/pedidos` a `pedidos_b2b:page`, `/portal-proveedor/reparto` a `reparto:page` y `/compras/marketplace` —con el carrito y "Mis pedidos"— a `marketplace:page`). La tienda pide y cancela con `marketplace:set`; validar el carrito y ver sus pedidos es `marketplace:get`. Las claves nuevas entran en la tabla `Permiso` al guardar un rol o con `scripts/sync-permisos.ts`.

- **Helpers** (`src/lib/constants/permissions.ts`): `modulosDePermisos(tipo)` (definiciones visibles para el tipo, en el orden de siempre), `clavesDeTipo(tipo)` (sus claves `page/get/set`) y `moduloDeClave(clave)` (a qué módulo pertenece una clave). `src/lib/tenant/modulos.ts` los expone al resto del frontend y trata un tipo vacío o desconocido como `TIENDA`.
- **Editor de roles:** `RolForm` muestra solo los módulos de `modulosDePermisos(tipo del comercio)`.
- **API de roles:** `POST` y `PATCH /api/roles` responden **400** "El permiso `x` no está disponible para este tipo de comercio" si llega una clave de un módulo de otro tipo, y el rol no cambia (R5). Las claves que no existen se siguen descartando en silencio. El tipo sale de `ctx.tipoComercio` de `getAuthContext`.
- **Tipo en `getAuthContext`:** devuelve `tipoComercio` siempre y acepta la opción `tipoComercio: "PROVEEDOR" | "TIENDA"`: si el comercio de la sesión es de otro tipo, 403 "Esta función es solo para proveedores" (o "…para tiendas"), **también para el superadmin** (no es un permiso, es lo que el comercio es). El tipo sale de la misma consulta del tenant que ya hace la suscripción, con su caché de 30 s.
- **Pantallas del perfil del proveedor:** `/portal-proveedor/perfil` y su API no tienen permiso de módulo (Q3): exigen ser administrador o superadmin del comercio. Por eso el menú y `ProtectRoute` usan `rutasSoloAdministrador.ts` (`src/components/portal-proveedor/`).
- **Cada spec del portal agrega su permiso** (SPEC-PROV-002 no agregó ninguno; SPEC-PROV-003 agregó `vinculos` y `marketplace`; SPEC-PROV-004, `publicaciones`; SPEC-PROV-005, `pedidos_b2b`; SPEC-PROV-007, `reparto`) junto con su pantalla. La tabla fija los nombres para no elegirlos de nuevo (los `_VER` pasan a `:page` y `:get`; `_EDITAR`, `_GESTIONAR`, `_PEDIR` y `_CREAR`, a `:set`):

| Módulo | Para | Lo agrega la spec |
|---|---|---|
| `marketplace` | Tienda | 6 (aceptar la invitación) ✅; desde la 7 también el catálogo y desde la 8 el carrito y "Mis pedidos" |
| `publicaciones` | Proveedor | 7 ✅ |
| `vinculos` | Proveedor | 6 ✅ |
| `pedidos_b2b` | Proveedor | 8 ✅ ("Pedidos": bandeja, aceptar, rechazar y pedido interno; la tienda usa `marketplace`) |
| `reparto` | Proveedor | 10 ✅ ("Reparto": zonas, configuración y vista previa; la fecha del carrito usa `marketplace:get`) |
| `entregas` | Proveedor | 11 |
| `devoluciones` | Proveedor | 13 |
| `comunicados` | Proveedor | 15 ✅ ("Comunicados" y "Seguidores"; la tienda usa `marketplace`) (también lo usan las promociones, spec 16) |

Los permisos del módulo de calle (`PREVENTA_*`, `REPARTO_OPERAR`) se definen en sus specs (18 a 20) y el de autoventa (`calle_autoventa`), en la spec 22: no viene en ningún rol predefinido. La guardia `src/app/api/tipo-comercio-rutas.test.ts` exige que toda ruta de `/api/portal-proveedor/*` pida `tipoComercio: "PROVEEDOR"` y toda de `/api/marketplace/*`, `"TIENDA"`.

## 6. Problemas comunes

| Síntoma | Causa probable |
|---|---|
| Un empleado no ve una pantalla aunque se le asignó el permiso | El menú usa los permisos del store: recargar o volver a iniciar sesión (`sync-permissions`) |
| La API responde 403 con el permiso asignado | Falta `modulo:get` o `modulo:set` (el `:page` solo habilita la pantalla) |
| Responde 403 "No tienes acceso a la sucursal solicitada" | El header `x-sucursal-id` es de una sucursal no asignada al empleado |

## 7. Tests

`src/lib/requirePermiso.test.ts`, `src/lib/auth/{permissions,updateUserPermissions}.test.ts`, `src/lib/permissions/routePermissions.test.ts`, `src/app/api/permisos/route.test.ts`, `src/app/api/permisos-rutas.test.ts`, `src/test/validation/roles-validation.test.ts`, `src/lib/constants/permissions.test.ts`, `src/lib/tenant/modulos.test.ts`, `src/app/api/tipo-comercio-rutas.test.ts`. E2E: Fase 10 (10.18: el editor de roles de una tienda no ofrece módulos de proveedor).
