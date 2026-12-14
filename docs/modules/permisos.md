# Módulo: Permisos y roles

**Actualizado:** 2 de diciembre de 2026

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
| `ventas`, `caja`, `productos`, `proveedores`, `compras`, `empleados`, `clientes`, `configuracion`, `sucursales` | ✅ | ✅ | ✅ |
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

El permiso de cada una de las 168 operaciones está en [API.md](../API.md).

## 5. Problemas comunes

| Síntoma | Causa probable |
|---|---|
| Un empleado no ve una pantalla aunque se le asignó el permiso | El menú usa los permisos del store: recargar o volver a iniciar sesión (`sync-permissions`) |
| La API responde 403 con el permiso asignado | Falta `modulo:get` o `modulo:set` (el `:page` solo habilita la pantalla) |
| Responde 403 "No tienes acceso a la sucursal solicitada" | El header `x-sucursal-id` es de una sucursal no asignada al empleado |

## 6. Tests

`src/lib/requirePermiso.test.ts`, `src/lib/auth/{permissions,updateUserPermissions}.test.ts`, `src/lib/permissions/routePermissions.test.ts`, `src/app/api/permisos/route.test.ts`, `src/app/api/permisos-rutas.test.ts`, `src/test/validation/roles-validation.test.ts`. E2E: Fase 10.
