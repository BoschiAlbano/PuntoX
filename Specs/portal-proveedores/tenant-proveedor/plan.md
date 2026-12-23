# SPEC-PROV-002 — Plan de implementación

> **Estado (14/12/2026):** ✅ **plan APROBADO por Albano el 14/12/2026** (con PD1 a PD5 y las correcciones de hecho a la spec, publicadas en la 1.1.5). [Tareas](task.md) aprobadas el 14/12/2026; 🟢 **implementada y cerrada el 14/12/2026** (spec 1.1.7; commit `f9d7dce` en master). Parte del código de `master` en `2820537` (CAJA-001, CAJA-002 y FISC-003 integradas), relevado el 14/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que PuntoX tenga dos tipos de comercio, **tienda** y **proveedor**, con un único lugar que dice qué pantallas, permisos y pasos de onboarding tiene cada tipo, el Plan Proveedor y el perfil comercial básico del proveedor. Para una tienda no cambia nada.

**Arquitectura:** el tipo vive en `Tenant.Tipo` y se lee en dos lugares nada más (R2): en el servidor, `getAuthContext` (en la misma consulta del tenant que ya hace para la suscripción, con su caché), y en el frontend, `src/lib/tenant/modulos.ts`, que reciben el menú, `ProtectRoute`, el onboarding y el editor de roles. Los permisos por tipo se declaran en `PERMISSION_DEFINITIONS` (`tipos`). El perfil del proveedor es una tabla 1:1 con el tenant que no repite los datos de `Configuracion`.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.1.4 (14 escenarios, D1 a D10, R1 a R8).

## Restricciones globales

- **R8 manda:** para un comercio `TIENDA` el menú, las pantallas, el onboarding, el editor de roles y la API quedan exactamente como hoy. Cada tarea que toque una pieza compartida suma un test de "la tienda sigue igual".
- **R2:** fuera de `modulos.ts` y `getAuthContext` nadie pregunta por el tipo. Las piezas compartidas reciben la respuesta de `modulos.ts` (por ejemplo "¿esta ruta es para este tipo?"), nunca comparan `tipo === "PROVEEDOR"`.
- **Sin permisos nuevos** (Q3): queda el mecanismo `tipos` y la tabla de nombres de §5.5; ningún módulo nuevo en esta spec.
- **Una migración** (`…_tenant_proveedor`), aditiva: `Tenant.Tipo` con default `TIENDA`, `PlanSaaS.TipoComercio` nulo y `PerfilProveedor`. Se aplica en la base de prueba solo con autorización de Albano.
- No se tocan los planes existentes en la base ("preguntar antes" de la spec). El Plan Proveedor lo carga el superadmin desde `/admin/planes` (D3); no va al seed.
- Nada contra producción.

## Punto de partida (código en `2820537`)

| Pieza | Cómo está hoy | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | `Tenant` (L14-79) y `PlanSaaS` (L174-182) sin tipo; no existe `TipoTenant`. Última migración: `20261211120000_fisc003_serie_fiscal`. | `enum TipoTenant`, `Tenant.Tipo`, `PlanSaaS.TipoComercio`, `PerfilProveedor` (§5.1 de la spec). |
| `registerTenant` (`src/app/actions/register-tenant.ts`) | Zod sin tipo; lee el plan solo para la fecha de vencimiento y no valida que exista; una `$transaction` crea tenant, Casa Central, usuario, perfil Administrador y configuración. | Recibe `tipo`; valida que el plan exista y sea de ese tipo o sin tipo (R4, 400); si es proveedor crea el `PerfilProveedor` con Casa Central como depósito, en la misma transacción (D2). |
| Alta `/admin/tenants/new` | Selector de plan con todos los planes. | Campo "Tipo de comercio" (Tienda por defecto) antes del plan; los planes se filtran por tipo. |
| Listado `/admin/tenants` y `GET /api/admin/tenants` | Buscador; filtros `q`, `status` y `plan` (este último se aplica después de paginar). Sin tipo. | Columna "Tipo" y filtro `?tipo=` aplicado **en el `where`** (antes de paginar). El bug del filtro `plan` queda anotado en el ROADMAP, fuera de alcance. |
| `PATCH /api/admin/tenants` (`action: "changePlan"`) | Valida que el plan exista; no valida tipo. Ningún endpoint cambia el tipo (no existe). | `changePlan` rechaza un plan de otro tipo con 400 (R4); el body nunca cambia el tipo (R1, con test). |
| Ficha `/admin/tenants/[id]` y `GET /api/admin/tenants/[id]` | La API solo tiene `GET`; el selector de plan muestra todos los planes. | El `GET` devuelve el tipo; la ficha lo muestra de solo lectura y filtra el selector de plan. |
| `/admin/planes` y `/api/admin/planes` | GenericCrud con `PlanForm`; Zod en `planSaas.schema.ts`. | Campo "Para" (Tiendas / Proveedores / Ambos) = `TipoComercio`; columna en la tabla. |
| `PERMISSION_DEFINITIONS` | 16 módulos, 45 claves; sin `tipos`. | Campo opcional `tipos`; helpers `modulosDeTipo(tipo)` y `clavesDeTipo(tipo)`. Los 16 de hoy, sin `tipos` (= los dos). |
| `RolForm.tsx` | Recorre `PERMISSION_MODULES` (todos). | Recorre los módulos de `modulosDeTipo(tipo)` vía `modulos.ts`. |
| `POST/PATCH /api/roles` | Descarta en silencio las claves que no existen. | Una clave **de otro tipo** → 400 y el rol no cambia (R5). Las claves inexistentes se siguen descartando como hoy (sin cambio de comportamiento para la tienda). |
| `getAuthContext` (`src/lib/auth/getAuthUser.ts`) | Opciones `req`, `permission`, `checkActiveSession`, `permitirSuscripcionBloqueada`; el tenant se lee en `getCachedEstadoSuscripcion` (caché de 30 s que guarda solo el estado); bypass del superadmin. | Opción `tipoComercio`; el contexto suma `tipoComercio`. La caché guarda `{ estado, tipo }` con la misma consulta (`select` suma `Tipo`). El chequeo de tipo **no comparte el bypass del superadmin** (D6) y se aplica también al contexto cacheado de la request. |
| Menú (`Sidebar.tsx`) | 8 secciones fijas filtradas por `canAccessRoute` y dos excepciones de CAJA-002. | Filtro adicional `modulos.rutaPermitida(tipo, href)`; sección **Proveedor** con "Perfil comercial" (solo administrador). |
| `ProtectRoute.tsx` | `canAccessRoute(pathname)` o vuelve a `/dashboard`. | También vuelve a `/dashboard` si `modulos.rutaPermitida(tipo, pathname)` es falso. |
| Onboarding (`onboarding/page.tsx`) | 5 pasos fijos. | Los pasos salen de `modulos.pasosOnboarding(tipo)`; el proveedor suma "Perfil comercial" después de "Perfil de Negocio" (D10). |
| `pertenencia.ts` | No valida sucursales. | `assertSucursalActivaDelTenant(tenantId, sucursalId)` (existe, del comercio, no eliminada y activa) para R6. |
| `useUserStore.tenant` | `any`, viene de `/api/auth/me` con todos los escalares del tenant. | Sin cambio de código: `Tipo` llega solo al agregarlo al schema (E6). Se tipa lo mínimo (`tenant.Tipo`). |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Al aprobar este plan se publica la spec **1.1.5** con estas correcciones del relevamiento del 14/12/2026:

1. §2 E2: los planes vigentes son los de [docs/modules/saas-planes.md](../../../docs/modules/saas-planes.md) (Básico, Intermedio, Pro e Ilimitado); `docs/saas/planes-saas.md` ya no existe. El seed crea Básico, Premium (hoy "Pro") e Ilimitado.
2. §2 E3: hay **16 módulos** de permisos (CAJA-002 sumó `caja_supervision` y FISC-003 `comprobantes`, `facturacion` y `facturacion_supervision`).
3. §5.2: el cambio de plan es `PATCH /api/admin/tenants` con `{ tenantId, action: "changePlan", planId }`; `/api/admin/tenants/[id]` solo tiene `GET`.
4. §2 E5: `getAuthContext` también tiene la opción `permitirSuscripcionBloqueada`.
5. §5.3 R6: el validador de sucursal no existe en `pertenencia.ts`; lo agrega esta spec.

## Decisiones de implementación

Ninguna requiere una decisión de negocio nueva; las dejo explícitas para que las apruebes con el plan.

- **PD1 — Contrato de `modulos.ts`:** funciones puras por tipo: `rutaPermitida(tipo, ruta)` (prefijos exclusivos: `/portal-proveedor` → proveedor; `/compras/marketplace` → tienda; el resto, los dos), `modulosDePermisos(tipo)` (lee `tipos` de `PERMISSION_DEFINITIONS`) y `pasosOnboarding(tipo)` (ids de pasos: los 5 de hoy y `perfil-comercial` para el proveedor, después de `perfil`). Con tipo desconocido o vacío se comporta como `TIENDA` (R8). El servidor usa las mismas reglas de rutas para la guardia.
- **PD2 — Solo administrador en el perfil:** `/portal-proveedor/perfil` y su API exigen administrador (o superadmin) del comercio, como dice D9; no se crea un permiso. En el menú se marca con la misma regla que ya usa `/caja/supervision` para "exclusivo" (sin tocar la lógica de CAJA-002).
- **PD3 — Tipo en el contexto aunque no se pida:** `getAuthContext` devuelve `tipoComercio` siempre (sin consulta extra: sale de la caché de suscripción). Así las rutas que lo necesiten no vuelven a leer el tenant.
- **PD4 — Superadmin y tipo:** el superadmin pasa los permisos, pero no el tipo (D6): si su sesión está en una tienda, `/api/portal-proveedor/*` le responde 403. Las rutas `/api/admin/*` no piden tipo.
- **PD5 — Guardia por archivos:** `src/app/api/tipo-comercio-rutas.test.ts` recorre con `fs` `src/app/api/portal-proveedor` y `src/app/api/marketplace` y falla si un `route.ts` no llama a `getAuthContext` con el `tipoComercio` que le corresponde. Hoy `marketplace` no existe: el test lo tolera y empieza a controlar cuando aparezca.

## Modelo de datos (T01, una migración)

Exactamente §5.1 de la spec: `enum TipoTenant { TIENDA PROVEEDOR }`, `Tenant.Tipo @default(TIENDA)`, `Tenant.PerfilProveedor?`, `PlanSaaS.TipoComercio TipoTenant?`, `PerfilProveedor { TenantId @id, Descripcion VarChar(1000)?, DepositoPedidosId BigInt, FechaActualizacion @updatedAt }` con relaciones a `Tenant` y `Sucursal` (relación inversa en `Sucursal`). Todos los comercios existentes quedan `TIENDA` por el default; ningún plan existente cambia (`TipoComercio` nulo = para los dos). Sin backfill.

## Contratos técnicos

- `getAuthContext({ ..., tipoComercio?: "TIENDA" | "PROVEEDOR" })` → `AuthContext & { tipoComercio }`. Si no coincide: `createError.forbidden("Esta función es solo para proveedores")` (o "…para tiendas").
- `src/lib/proveedor/perfil.ts`: `leerPerfilProveedor(tenantId)` (perfil + razón social, nombre de fantasía, CUIT, logo, dirección y contacto de `Configuracion` + sucursales activas para el selector) y `guardarPerfilProveedor(tenantId, { descripcion?, depositoPedidosId? })` (R6 con `assertSucursalActivaDelTenant`, R7 con el `tenantId` de la sesión).
- `src/lib/validations/perfilProveedor.schema.ts`: `descripcion` hasta 1.000 caracteres (recortada, vacía → `null`), `depositoPedidosId` entero positivo; `.strict()`.
- `GET/PATCH /api/portal-proveedor/perfil`: `getAuthContext({ req, tipoComercio: "PROVEEDOR" })` + administrador; 400 por R6; se suma a `permisos-rutas.test.ts` y a `docs/API.md`.
- `registerTenant`: campo `tipo` (default `TIENDA`); R4 con el mensaje "Ese plan es para proveedores" / "…para tiendas".

## UI

- Superadmin: "Tipo de comercio" en el alta, columna y filtro en el listado, tipo de solo lectura en la ficha, campo "Para" en los planes; los selectores de plan muestran solo los del tipo o sin tipo.
- Menú del proveedor: sección **Proveedor** con "Perfil comercial".
- `/portal-proveedor/perfil` (`src/app/(dashboard)/portal-proveedor/perfil/page.tsx` + componentes en `src/components/portal-proveedor/`): tarjeta de solo lectura con los datos de `Configuracion` y enlace "Editar en Configuración"; descripción con contador y selector "Depósito de pedidos"; "Guardar". Paleta de DESIGN.md.
- Onboarding del proveedor: paso "Perfil comercial", que reutiliza el formulario de la pantalla.
- Editor de roles: muestra solo los módulos del tipo (hoy, para los dos tipos, los 16 de siempre).

## Bloques de trabajo (borrador para el `task.md`)

1. **T01 Esquema y migración** (sin aplicar hasta autorización) + `prisma generate`.
2. **T02 `modulos.ts` y permisos por tipo** (`tipos`, `modulosDePermisos`, `clavesDeTipo`) + `permissions.test.ts` y `modulos.test.ts` (R8: la tienda conserva exactamente lo de hoy).
3. **T03 `getAuthContext` con `tipoComercio`** + caché `{ estado, tipo }` + tests (coincide, 403 con mensaje, superadmin, caché, contexto cacheado) + guardia `tipo-comercio-rutas.test.ts`.
4. **T04 Superadmin y planes:** `registerTenant`, alta, listado (`?tipo=`), ficha, `changePlan` (R4, R1), `/admin/planes` (`TipoComercio`) + tests.
5. **T05 Perfil del proveedor (servidor):** `assertSucursalActivaDelTenant`, `perfil.ts`, schema y `GET/PATCH /api/portal-proveedor/perfil` + tests (admin sí, empleado 403, tienda 403, R6, R7).
6. **T06 Roles:** `RolForm` filtrado y R5 en `POST/PATCH /api/roles` + tests.
7. **T07 Menú, pantallas y onboarding:** `Sidebar`, `ProtectRoute`, pantalla del perfil y paso de onboarding + tests de componente (con y sin sección Proveedor; tienda igual).
8. **T08 E2E y suite completa:** fases 2 (Onboarding) y 10 (Empleados y roles) sin cambios para la tienda; el alta del `global-setup` sigue creando una tienda (Tipo por defecto). Suite completa al cerrar.
9. **T09 Documentación y cierre:** módulo nuevo `docs/modules/portal-proveedor.md` (o la sección que corresponda), `saas-planes.md`, `permisos.md`, `API.md`, CHANGELOG, ROADMAP y los README de Specs.

Orden: T01 → T02 → (T03 ∥ T04 ∥ T05) → T06 → T07 → T08 → T09. T03, T04 y T05 tocan archivos distintos.

## Criterios y estrategia de pruebas

Los de §7 de la spec. Además: un test de que el contexto cacheado de la request respeta `tipoComercio`, y uno de que el filtro `?tipo=` cuenta bien el total (va en el `where`). Fases E2E afectadas: 2 y 10; suite completa al cierre (toca schema, auth y permisos).

## Riesgos y controles

| Riesgo | Control |
|---|---|
| Romper a las tiendas al tocar menú, rutas, roles u onboarding. | R8 con tests en cada tarea; tipo vacío o desconocido = `TIENDA`; E2E fases 2 y 10 y suite completa. |
| La caché de `getAuthContext` devuelve un contexto sin tipo o viejo. | El tipo es inmutable (R1): no hay invalidación que manejar; test del contexto cacheado. |
| Que el chequeo de tipo herede el bypass del superadmin. | PD4 con test explícito. |
| Una ruta nueva del proveedor se olvida el `tipoComercio`. | Guardia por archivos (PD5). |
| Planes con nombres hardcodeados ("Plan Ilimitado" en el alta y en `changePlan`). | No se tocan; quedan anotados para una limpieza aparte. |
