# Tareas — SPEC-PROV-002: el proveedor como tipo de comercio

Fase 3 SDD. Spec: [spec.md](spec.md) v1.1.7 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 14/12/2026 (PD1 a PD5).

**Estado:** ✅ **APROBADA por Albano el 14/12/2026.** 🟢 Implementada y ✅ **cerrada el 14/12/2026** (T01–T09; ver la verificación final al pie). Pendiente de commit, que se hace cuando Albano lo pida.
**Base:** `master` en `2820537` (CAJA-001, CAJA-002 y FISC-003 integradas).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento.

**Fases E2E afectadas:** 2 Onboarding (`01-onboarding.spec.ts`) y 10 Empleados y Roles (`09-empleados-roles.spec.ts`); el alta del `global-setup` (fase 0) pasa por el formulario de `/admin/tenants/new`, que cambia.
**Suite completa:** sí, al cierre (toca schema, auth y permisos): setup 0 y fases 1–13, Chromium, un worker, con las rutas precompiladas.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet); Tests (Sonnet) escribe pruebas sin tocar producción; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `src/lib/constants/permissions.ts` lo toca solo T02; `getAuthUser.ts`, solo T03; `Sidebar.tsx`, `ProtectRoute.tsx` y `onboarding/page.tsx`, solo T07.
- **R8 en cada tarea:** toda pieza compartida que se toque suma un test de que una tienda se comporta exactamente como antes.
- **R2:** fuera de `src/lib/tenant/modulos.ts` y `getAuthContext` no se pregunta por el tipo.
- Sin permisos nuevos (Q3). No se tocan los planes existentes en la base.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-002-T01 | Esquema y migración | — |
| PROV-002-T02 | `modulos.ts` y permisos por tipo | T01 |
| PROV-002-T03 | `getAuthContext` con `tipoComercio` y guardia de rutas | T01 |
| PROV-002-T04 | Superadmin: alta, listado, ficha, cambio de plan y planes por tipo | T01 |
| PROV-002-T05 | Perfil del proveedor: servicio y API | T03 |
| PROV-002-T06 | Roles filtrados por tipo (R5) | T02 |
| PROV-002-T07 | Menú, protección de pantallas, pantalla del perfil y onboarding | T02, T05 |
| PROV-002-T08 | E2E focales y suite completa | T04, T06, T07 |
| PROV-002-T09 | Documentación y cierre | T08 |

Orden: T01 → (T02 ∥ T03 ∥ T04) → (T05 ∥ T06) → T07 → T08 → T09. T02, T03 y T04 tocan archivos distintos; T05 espera a T03 porque usa `tipoComercio`.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/<fecha>_tenant_proveedor/migration.sql` (nueva).
- **Criterios de aceptación:** §5.1 de la spec tal cual: `enum TipoTenant`, `Tenant.Tipo @default(TIENDA)`, `Tenant.PerfilProveedor?`, `PlanSaaS.TipoComercio TipoTenant?`, `PerfilProveedor` con relación a `Tenant` y a `Sucursal` (inversa en `Sucursal`). Migración aditiva, sin backfill: los comercios existentes quedan `TIENDA` por el default y los planes con `TipoComercio` nulo. `prisma generate` sin errores; `migrate diff` vacío contra el schema. Probada en un PostgreSQL desechable; **no** se aplica en la base de prueba sin autorización.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`; `pnpm test`.

- ✅ **Escrita y aplicada 14/12/2026** (base Supabase de prueba, autorizada por Albano; `migrate deploy`; después: 7 comercios `TIENDA`, los 4 planes con `TipoComercio` nulo, 0 perfiles). Migración `20261214120000_tenant_proveedor`: `TipoTenant`, `Tenant.Tipo` (default `TIENDA`), `PlanSaaS.TipoComercio` nulo, `PerfilProveedor` (FK a `Tenant` y `Sucursal`, `RESTRICT`). Probada desde cero en un PostgreSQL embebido desechable (todas las migraciones; `migrate diff` vacío; default y FK comprobados). Sin índice en `DepositoPedidosId` (se consulta por `TenantId`, la PK). `pnpm test` 5017 verde, tsc y eslint limpios.

### Tarea 2 — `modulos.ts` y permisos por tipo

- **Archivos:** `src/lib/tenant/modulos.ts` + `modulos.test.ts` (nuevos); `src/lib/constants/permissions.ts` + `src/lib/constants/permissions.test.ts` (nuevo).
- **Criterios de aceptación:** PD1. `tipos` opcional en `PERMISSION_DEFINITIONS` (los 16 de hoy sin `tipos`); `modulosDePermisos(tipo)` y `clavesDeTipo(tipo)`; `rutaPermitida(tipo, ruta)` con `/portal-proveedor` solo proveedor y `/compras/marketplace` solo tienda; `pasosOnboarding(tipo)` (los 5 de hoy; el proveedor suma `perfil-comercial` después de `perfil`). Tipo vacío o desconocido = `TIENDA`. Funciones puras, importables desde el cliente (sin Prisma).
- **Pruebas:** `npx vitest run src/lib/tenant src/lib/constants` (R8: la tienda obtiene exactamente los módulos, rutas y pasos de hoy).

- ✅ **Implementada 14/12/2026.** `permissions.ts`: tipo `TipoComercio`, `DefinicionPermiso.tipos?` (ninguno de los 16 lo lleva), `modulosDePermisos`, `clavesDeTipo`, `moduloDeClave` (con definiciones inyectables para tests). `modulos.ts` (puro): `tipoComercioDe` (todo lo que no sea `PROVEEDOR` → `TIENDA`), `rutaPermitida` (por segmento), `PREFIJOS_EXCLUSIVOS`, `pasosOnboarding`. R8 probado contra todas las `page.tsx` del dashboard, los 16 módulos y las 45 claves. 65 tests verdes; tsc y eslint limpios.

### Tarea 3 — `getAuthContext` con `tipoComercio` y guardia de rutas

- **Archivos:** `src/lib/auth/getAuthUser.ts` + `getAuthUser.test.ts`; `src/app/api/tipo-comercio-rutas.test.ts` (nuevo).
- **Criterios de aceptación:** D6, PD3, PD4, PD5. Opción `tipoComercio`; el contexto devuelve `tipoComercio` siempre, leído en la misma consulta que la suscripción (`select` suma `Tipo`; la caché guarda `{ estado, tipo }`), sin consultas extra. Si no coincide: 403 "Esta función es solo para proveedores" / "…para tiendas", también para el superadmin y también con el contexto cacheado de la request. Sin `tipoComercio`, el comportamiento es el de hoy. La guardia recorre `src/app/api/portal-proveedor` y `src/app/api/marketplace` (si existe) y falla si un `route.ts` no pide el tipo que le corresponde.
- **Pruebas:** `npx vitest run src/lib/auth src/app/api/tipo-comercio-rutas.test.ts`; `pnpm test` completo (todas las rutas usan `getAuthContext`).

- ✅ **Implementada 14/12/2026.** `getAuthContext` devuelve `tipoComercio` siempre (una sola consulta del tenant, `getCachedInfoTenant`, caché de 30 s con `{ estado, tipo }`; nulo o desconocido → `TIENDA`); opción `tipoComercio` con 403 "Esta función es solo para proveedores/tiendas", también para el superadmin (PD4) y con el contexto cacheado de la request; el bloqueo de suscripción y `permitirSuscripcionBloqueada` siguen igual. Guardia `tipo-comercio-rutas.test.ts` (recorre `portal-proveedor` y `marketplace`; hoy no existen). El líder sacó el respaldo de T06 que leía el tipo de la base: la API de roles usa `ctx.tipoComercio`. `pnpm test` 5100 verde, tsc y eslint limpios.

### Tarea 4 — Superadmin: alta, listado, ficha, cambio de plan y planes por tipo

- **Archivos:** `src/app/actions/register-tenant.ts` + test; `src/app/(superAdmin)/admin/tenants/new/page.tsx`, `admin/tenants/page.tsx`, `admin/tenants/[id]/page.tsx`; `src/app/api/admin/tenants/route.ts` + test; `src/app/api/admin/tenants/[id]/route.ts` + test (nuevo); `src/app/(superAdmin)/admin/planes/page.tsx`, `src/components/admin/PlanForm.tsx` + test; `src/app/api/admin/planes/route.ts` + test; `src/lib/validations/planSaas.schema.ts`.
- **Criterios de aceptación:** D2, D3, R1, R4. `registerTenant` recibe `tipo` (default `TIENDA`), valida que el plan exista y sea del tipo o sin tipo (400 "Ese plan es para proveedores" / "…para tiendas") y, si es proveedor, crea el `PerfilProveedor` con Casa Central como depósito en la misma transacción. Alta con "Tipo de comercio" antes del plan y planes filtrados. Listado con columna "Tipo" y `?tipo=` en el `where` (el total cuenta bien). `GET [id]` devuelve el tipo; la ficha lo muestra de solo lectura y filtra el selector de plan. `changePlan` rechaza un plan de otro tipo y nunca cambia el tipo (test con un body que trae `tipo`). Planes con campo "Para" (Tiendas / Proveedores / Ambos). La tienda se da de alta igual que antes.
- **Pruebas:** `npx vitest run src/app/actions src/app/api/admin src/components/admin`.

- ✅ **Implementada 14/12/2026.** `registerTenant` con `tipo` (default `TIENDA`), plan validado antes de crear la cuenta de Auth y de nuevo dentro de la transacción (R4), `PerfilProveedor` con Casa Central para el proveedor. Alta con "Tipo de comercio" como `RadioGroup` (así el `global-setup` E2E sigue tomando el primer desplegable como plan) y planes filtrados por `/api/admin/planes?tipo=`. Listado con columna y filtro `?tipo=` en el `where` (400 si es inválido); `changePlan` rechaza un plan de otro tipo y nunca escribe `Tipo` (R1); `GET [id]` y la ficha muestran el tipo de solo lectura. Planes con "Para" (Tiendas / Proveedores / Ambos). Mensajes de R4 en `mensajePlanIncompatible`. 96 tests verdes; tsc y eslint limpios. Después, por decisión de Albano (spec 1.1.6): `PATCH /api/admin/planes` responde 409 si se marca el plan solo para un tipo mientras lo usan comercios del otro (`tenant.count` por `PlanId` y el otro `Tipo`), sin escribir; a "para los dos" no consulta. 17 tests de planes verdes.

### Tarea 5 — Perfil del proveedor: servicio y API

- **Archivos:** `src/lib/tenant/pertenencia.ts` + test (`assertSucursalActivaDelTenant`); `src/lib/proveedor/perfil.ts` + test (nuevo); `src/lib/validations/perfilProveedor.schema.ts` (nuevo); `src/app/api/portal-proveedor/perfil/route.ts` + test (nueva); `src/app/api/permisos-rutas.test.ts`; `docs/API.md` (fila nueva).
- **Criterios de aceptación:** D8, D9, R6, R7, PD2. `GET` devuelve el perfil, los datos de `Configuracion` que muestra la pantalla y las sucursales activas; `PATCH { descripcion?, depositoPedidosId? }` con Zod `.strict()`. Solo administrador o superadmin del comercio (empleado 403); tienda 403 "Esta función es solo para proveedores". Depósito de otro comercio, desactivado, eliminado o inexistente: 400 y el perfil no cambia. `tenantId` siempre de la sesión.
- **Pruebas:** `npx vitest run src/lib/tenant src/lib/proveedor src/app/api/portal-proveedor src/app/api/permisos-rutas.test.ts src/app/api/tipo-comercio-rutas.test.ts`.
- ✅ **Implementada 14/12/2026.** `assertSucursalActivaDelTenant` (400 genérico "La sucursal elegida no existe o no está activa en este comercio", para no revelar si el id existe en otro comercio); `leerPerfilProveedor` / `guardarPerfilProveedor` (transacción, R6 antes de escribir, update parcial; si un proveedor no tiene perfil lo crea con el depósito pedido o la sucursal principal activa); `GET/PATCH /api/portal-proveedor/perfil` con `tipoComercio: "PROVEEDOR"` y solo administrador o superadmin. Agregados de lectura aceptados por el líder: `depositoPedidosNombre` (muestra el depósito aunque después se desactive) y `descripcion: null` para borrarla. 129 tests verdes; tsc y eslint limpios.

### Tarea 6 — Roles filtrados por tipo (R5)

- **Archivos:** `src/components/empleados/RolForm.tsx` + test; `src/app/api/roles/route.ts` + test.
- **Criterios de aceptación:** D7, R5. El editor muestra solo los módulos de `modulosDePermisos(tipo)` del comercio de la sesión (hoy, los 16 para los dos tipos). `POST/PATCH /api/roles` responden 400 si llega una clave de un módulo de otro tipo, y el rol no cambia; las claves inexistentes se siguen descartando como hoy. Test con un módulo ficticio marcado solo para proveedores (mock de las definiciones).
- **Pruebas:** `npx vitest run src/components/empleados src/app/api/roles`.

- ✅ **Implementada 14/12/2026.** `RolForm` recorre `modulosDePermisos(tipoComercioDe(tenant.Tipo))` (tienda: los mismos 16 módulos en el mismo orden). `POST/PATCH /api/roles`: una clave de un módulo de otro tipo → 400 antes de cualquier escritura; las inexistentes se siguen descartando. El tipo sale de `ctx.tipoComercio` (el respaldo que leía el tenant se sacó al integrar T03). 57 tests verdes; tsc y eslint limpios.

### Tarea 7 — Menú, protección de pantallas, pantalla del perfil y onboarding

- **Archivos:** `src/components/dashboard/Sidebar.tsx` + test; `src/components/auth/ProtectRoute.tsx` + test; `src/app/(dashboard)/portal-proveedor/perfil/page.tsx` (nueva); `src/components/portal-proveedor/*` (nuevos, formulario del perfil) + tests; `src/app/(dashboard)/onboarding/page.tsx` + test; `src/store/useUserStore.ts` (tipar `tenant.Tipo`, si hace falta).
- **Criterios de aceptación:** D5, D9, D10, PD2. El menú filtra además con `rutaPermitida(tipo, href)` y suma la sección **Proveedor** con "Perfil comercial" (solo administrador/superadmin); `ProtectRoute` vuelve a `/dashboard` en una pantalla de otro tipo. Pantalla del perfil según §5.4 (datos de `Configuracion` de solo lectura con enlace a `/configuracion`, descripción con contador, selector de depósito, "Guardar", paleta de DESIGN.md). El onboarding arma sus pasos con `pasosOnboarding(tipo)`; el proveedor ve "Perfil comercial" después de "Perfil de Negocio" y reutiliza el formulario de la pantalla. Para una tienda, el menú, las pantallas y los 5 pasos del onboarding quedan iguales (R8).
- **Pruebas:** `npx vitest run src/components src/app`.
- ✅ **Implementada 14/12/2026.** Menú: sección **Proveedor** con "Perfil comercial" (solo proveedor y administrador/superadmin) y filtro `rutaPermitida`; `ProtectRoute` vuelve a `/dashboard` en una pantalla de otro tipo o, en `/portal-proveedor/perfil`, para un empleado (`rutasSoloAdministrador.ts`, porque la ruta no tiene permiso de módulo). Pantalla y `PerfilComercialForm` según §5.4 (botón azul de "Guardar" como Configuración; el naranja queda para cierres de transacción); depósito ya inactivo se muestra con su nombre y deshabilitado. Onboarding desde `pasosOnboarding`: tienda con los mismos 5 pasos; proveedor con "Perfil comercial" segundo. `Tipo` llega al store por `/api/auth/me` sin cambios. El líder ajustó el test R8 de `modulos.test.ts` (recorre las páginas y ahora excluye las exclusivas del proveedor, que para la tienda deben dar `false`). Suite unitaria 5186 verde; tsc y eslint limpios.

### Tarea 8 — E2E focales y suite completa

- **Archivos:** `e2e/journey/01-onboarding.spec.ts`, `09-empleados-roles.spec.ts`, `e2e/global-setup.ts` y sus `README-fase-XX.md`, según haga falta.
- **Criterios de aceptación:** el comercio E2E sigue siendo una tienda (el alta elige Tienda por defecto); la fase 2 sigue viendo 5 pasos; la fase 10 no ve módulos de proveedor; un chequeo mínimo de que una tienda no ve la sección "Proveedor" y que `/portal-proveedor/perfil` la devuelve a `/dashboard`. Fases afectadas y después la suite completa, un worker, con las rutas precompiladas.
- **Pruebas:** comandos de [Specs/README.md](../../README.md#e2e-fases-afectadas-o-suite-completa).

- ✅ **Hecha 14/12/2026.** Nuevos: 2.16 (el menú de la tienda no muestra la sección "Proveedor" ni "Perfil comercial"), 2.17 (`/portal-proveedor/perfil` devuelve a la tienda a `/dashboard`) y 10.18 (el editor de roles de la tienda ofrece los 16 módulos de siempre y ninguno de proveedor); el 2.2 ahora comprueba que el onboarding de la tienda no muestra "Perfil comercial". `global-setup`: marca "Tienda" de forma explícita y se corrigió que no elegía "Definir contraseña ahora" antes de cargar la contraseña (solo afectaba si hubiera que recrear el comercio E2E). Fases 2 y 10: **30/30**. **Suite completa final: 187 pasaron, 1 salteado (41,6 min)**. READMEs de las fases 0, 2 y 10 y el índice de `e2e/journey/` actualizados.

### Tarea 9 — Documentación y cierre

- **Archivos:** `docs/modules/` (documento del proveedor como tipo de comercio, o sección en el que corresponda), `docs/modules/saas-planes.md`, `docs/modules/permisos.md`, `docs/API.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/TESTING.md`, `Specs/README.md`, `Specs/portal-proveedores/README.md`, `spec.md` y este `task.md`.
- **Criterios de aceptación:** rutas y cambios verificados contra los handlers; cómo dar de alta un proveedor y cargar el Plan Proveedor; `tipos` en permisos y la tabla de nombres de §5.5; el bug del filtro `plan` del listado y los nombres de plan hardcodeados anotados en el ROADMAP; `git diff --check` limpio.

- ✅ **Hecha 14/12/2026.** Documento nuevo [docs/modules/portal-proveedor.md](../../../docs/modules/portal-proveedor.md) (reglas, alta de un proveedor, datos, API, `modulos.ts`, pantallas, limitaciones y tests), sumado a `docs/modules/README.md` y a `docs/README.md`; `saas-planes.md` (sección 8: planes por tipo y cómo cargar el Plan Proveedor), `saas.md`, `permisos.md` (sección 5: `tipos`, helpers, R5 y la tabla de nombres de §5.5), `empleados-roles.md`; `API.md` verificado contra los handlers (409 de planes y 400 de roles agregados); CHANGELOG, ROADMAP (retoques de PROV-002: bug del filtro `plan`, "Plan Ilimitado" escrito en el código, textos del onboarding y ESLint de `e2e/fixtures/auth.ts`), ESTADO_ACTUAL, TESTING (última corrida y 173 tests de journey), `Specs/README.md` y los README del portal y de las fases E2E. Spec 1.1.7: cierre y correcciones de hecho (§9).

**Verificación final (14/12/2026):** `pnpm test` 5186 verdes (más los salteados); `npx tsc --noEmit` y `npx eslint src --quiet` limpios; migración `20261214120000_tenant_proveedor` aplicada solo en la base de prueba (7 comercios `TIENDA`, 4 planes con `TipoComercio` nulo, 0 perfiles); E2E fases 2 y 10 30/30 y suite completa 187 pasaron, 1 salteado.
