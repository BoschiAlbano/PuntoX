# Tareas — SPEC-PROV-003: vínculos comerciales entre proveedor y tienda

Fase 3 SDD. Spec: [spec.md](spec.md) v1.2.2 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 15/12/2026 (PD1 a PD10; PQ1 a PQ5 = D13 a D17 de la spec).

**Estado:** ✅ aprobadas por Albano el 15/12/2026. 🟢 Implementada y ✅ **cerrada el 15/12/2026** (T01–T10; ver la verificación final al pie). Pendiente de commit, que se hace cuando Albano lo pida.
**Base:** `master` en `1d1660c` (PROV-002 y CTA-001 integradas).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento.

**Fases E2E afectadas:** ninguna existente cambia de comportamiento; se suma una fase nueva de vínculos (T09) con un segundo comercio de prueba, de tipo proveedor.
**Suite completa:** sí, al cierre (toca el schema, el login, el proxy y el alta de clientes).

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `permissions.ts`, `modulos.ts`, `Sidebar.tsx`, `proxy.ts`, `rateLimit.ts` y `CredentialsForm.tsx` los toca solo T03; `api/clientes/route.ts` y `pertenencia.ts`, solo T04; `ClienteForm.tsx` y `ClienteCRUD.tsx`, solo T07; `global-setup.ts`, solo T09.
- **R1/R2 en cada tarea:** toda consulta filtra por el tenant de la sesión de su lado; ninguna ruta escribe en las tablas propias del otro comercio (salvo las notificaciones de D11). Nunca un tenant del body.
- **D10/R9:** lo que un comercio ve del otro sale solo de `src/lib/vinculos/perfiles.ts`.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod en `vinculos.schema.ts`, caso en `permisos-rutas.test.ts` y línea en `docs/API.md` (T10).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-003-T01 | Esquema y migración | — |
| PROV-003-T02 | Núcleo puro: estados e invitación | — |
| PROV-003-T03 | Permisos, módulos, menú, proxy, límites y `callbackUrl` | — |
| PROV-003-T04 | Servicios: alta de cliente extraída, cliente desde la tienda, proveedor local, perfiles y pertenencia | T01 |
| PROV-003-T05 | API del proveedor: vínculos e invitaciones | T02, T03, T04 |
| PROV-003-T06 | API de la tienda y pública | T02, T03, T04 |
| PROV-003-T07 | Interfaz del proveedor | T05 |
| PROV-003-T08 | Interfaz de la tienda y página pública | T06 |
| PROV-003-T09 | E2E: comercio proveedor de prueba, fase nueva y suite completa | T07, T08 |
| PROV-003-T10 | Documentación y cierre | T09 |

Orden: (T01 ∥ T02 ∥ T03) → T04 → (T05 ∥ T06) → (T07 ∥ T08) → T09 → T10.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/<fecha>_vinculos_comerciales/migration.sql` (nueva).
- **Criterios de aceptación:** §5.1 de la spec con la 1.2.2: enums `EstadoVinculo`, `OrigenVinculo` y `CanalInvitacion { WHATSAPP EMAIL LINK }`; `VinculoComercial` (relaciones a `Tenant` como proveedor y como tienda, a `Persona_Cliente` con `PersonaClienteId @unique`, a `Sucursal` de entrega; `@@unique([ProveedorTenantId, TiendaTenantId])` y los dos índices); `InvitacionVinculo` (con `Canal`, `Token @unique VarChar(32)`, relación a `Tenant` y a `Persona_Cliente`, índice `[ProveedorTenantId, PersonaClienteId]`); `Proveedor.ProveedorTenantId BigInt?` con relación a `Tenant` y `@@unique([TenantId, ProveedorTenantId])`. Borrados `RESTRICT`. Aditiva, sin datos. `prisma generate` sin errores; `migrate diff` vacío. Probada desde cero en un PostgreSQL embebido; **no** se aplica en la base de prueba sin autorización.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`; `pnpm test`.
- ✅ **Escrita y aplicada 15/12/2026** (base Supabase de prueba, autorizada por Albano; `migrate deploy`; después: 0 vínculos, 0 invitaciones, 0 de 26 proveedores asociados). Migración `20261215120000_vinculos_comerciales`: 3 enums, columna `Proveedor.ProveedorTenantId`, tablas `VinculoComercial` e `InvitacionVinculo`, 4 únicos, 7 FK `RESTRICT`; más índices de FK (`SucursalEntregaId`, `InvitacionVinculo.PersonaClienteId`, `Proveedor.ProveedorTenantId`). `InvitacionVinculo.TiendaTenantId` y `VinculoId` quedan sin FK, como §5.1. Probada desde cero en PostgreSQL embebido (32 migraciones, `migrate diff` vacío, FK comprobadas). `prisma validate`/`generate` y tsc limpios.

### Tarea 2 — Núcleo puro: estados e invitación

- **Archivos:** `src/lib/vinculos/estados.ts`, `invitacion.ts`, `index.ts` y sus tests (nuevos); la generación del token se extrae de `src/lib/comprobantes/enlaces.ts` a una función compartida (`src/lib/utils/tokenPublico.ts`), sin cambiar `enlaces.ts` por fuera.
- **Criterios de aceptación:**
  - `transicion(estadoActual | null, accion, lado)` con las acciones `SOLICITAR`, `ACEPTAR_INVITACION` (con o sin CUIT coincidente), `APROBAR`, `RECHAZAR`, `SUSPENDER`, `BLOQUEAR`, `REACTIVAR`, `CANCELAR`, `CAMBIAR_SUCURSAL`: devuelve el estado nuevo o un error 409 con el estado actual (D2, R7, D16). El lado (`PROVEEDOR` o `TIENDA`) limita qué acciones puede hacer cada uno; `BLOQUEADO` solo lo levanta el proveedor.
  - `puedePedir(estado)` → `SI | REVISION | NO` (R11; sin consumidores todavía, PD9).
  - `invitacion.ts`: `generarTokenInvitacion()`, `venceEn(ahora)` (+30 días), `estadoInvitacion({ UsadaEn, Revocada, VenceEn }, ahora)` → `VIGENTE | USADA | VENCIDA | REVOCADA`, `esValida(...)`; `normalizarCuit` (solo dígitos, R6), `cuitValido` (11 dígitos y dígito verificador, con `esCuitValido`; el placeholder `00000000000` no vale, D14) y `mismoCuit(a, b)` (falso si alguno no es válido).
- **Pruebas:** `estados.test.ts` con la tabla completa de transiciones válidas e inválidas por lado; `invitacion.test.ts` (token de 22 caracteres base64url, borde de los 30 días, usada/revocada, CUIT con guiones, placeholder).
- ✅ **Hecha 15/12/2026.** `src/lib/vinculos/{estados,invitacion,index}.ts` + tests; `src/lib/utils/tokenPublico.ts` (`generarTokenPublico`), que ahora usa `enlaces.ts` sin cambiar su API. Todo error de transición es 409 con el estado actual y `details { estadoActual, accion }`; la acción del lado equivocado también es 409. La invitación vence cuando `ahora >= VenceEn`. **Ojo:** `esCuitValido("00000000000")` da verdadero (suma 0), por eso `cuitValido` rechaza aparte los CUIT de solo ceros: las tareas siguientes usan `cuitValido` de `src/lib/vinculos`, nunca `esCuitValido` directo. 545 tests verdes en las carpetas tocadas; tsc y ESLint limpios.

### Tarea 3 — Permisos, módulos, menú, proxy, límites y `callbackUrl`

- **Archivos:** `src/lib/constants/permissions.ts` (+ test), `src/lib/tenant/modulos.ts` (+ test), `src/components/dashboard/Sidebar.tsx`, `src/proxy.ts`, `src/lib/rateLimit.ts` (+ test), `src/components/auth/CredentialsForm.tsx` (la validación del destino se extrae a una función pura con test, p. ej. `src/lib/auth/destinoSeguro.ts`).
- **Criterios de aceptación:**
  - Módulos `vinculos` (`tipos: ["PROVEEDOR"]`) y `marketplace` (`tipos: ["TIENDA"]`) con `page/get/set`; `clavesDeTipo` y `modulosDePermisos` los muestran solo al tipo correspondiente (D12).
  - Menú: "Tiendas vinculadas" (`/portal-proveedor/vinculos`) en la sección Proveedor y "Mis proveedores" (`/compras/marketplace/proveedores`) bajo Compras, cada uno con su permiso de página (PD10). Una tienda no ve el primero ni un proveedor el segundo.
  - Proxy: `/invitacion/` es pública.
  - `LIMITES_PUBLICO.invitacion` (30/min por IP) y `LIMITES_API.busquedaCuit` (20/min por usuario) (PD7).
  - `callbackUrl`: solo rutas que empiezan con una sola `/`, sin `\` ni caracteres de control; si no, `/dashboard` (D17).
- ✅ **Hecha 15/12/2026.** Módulos `VINCULOS` y `MARKETPLACE` con `tipos` (tienda y proveedor ven 17 módulos y 48 claves cada uno, sin el del otro); además `src/lib/permissions/routePermissions.ts` (fuera de la lista, necesario: `/compras/marketplace` → `marketplace:page`, `/portal-proveedor/vinculos` → `vinculos:page`). "Mis proveedores" quedó en la sección del menú donde vive hoy "Compras" (Artículos), justo después. Proxy: `/invitacion/` público; el límite por IP lo aplican la página y la API pública (como `/c/`). `destinoSeguro()` en `src/lib/auth/` usado por `CredentialsForm`. Las claves nuevas se crean en la tabla `Permiso` al guardar un rol o con `scripts/sync-permisos.ts`. tsc y ESLint limpios.
- **Pruebas:** tests de permisos y módulos por tipo; `destinoSeguro` con `/compras/marketplace/vincular/abc`, `//evil.com`, `/\evil.com`, `https://evil.com`, `/%0a`; los tests existentes del proxy y del Sidebar siguen verdes.

### Tarea 4 — Servicios

- **Archivos:** `src/lib/clientes/crearCliente.ts` (nuevo, extraído de `src/app/api/clientes/route.ts` POST, que pasa a llamarlo); `src/lib/vinculos/clienteDesdeTienda.ts`, `proveedorLocal.ts`, `perfiles.ts` (nuevos) y sus tests; `src/lib/tenant/pertenencia.ts` (helpers `assertClienteDelTenant` y `assertProveedorDelTenant`).
- **Criterios de aceptación:**
  - `crearCliente(tx, tenantId, datos)` hace exactamente lo que hoy hace el POST (validaciones, mail único, reglas de plazo de CTA-001, lista de precios del tenant); los tests existentes de `api/clientes` pasan sin cambios (R10).
  - `clienteDesdeTienda` arma los datos del cliente desde la `Configuracion` de la tienda (razón social, CUIT, dirección, localidad, condición IVA, teléfono y email) más lo que complete el proveedor (D8, D13) y las condiciones (lista, cuenta corriente, límite, plazo); mail repetido → 409 con el texto de D13.
  - `proveedorLocal.resolver(tx, tiendaTenantId, proveedorTenantId, eleccion)`: si la tienda ya tiene un `Proveedor` asociado a ese comercio lo reutiliza; `{ proveedorId }` valida que sea de la tienda y no esté asociado a otro comercio y lo asocia; `{ crear }` crea el `Proveedor` con los datos de la `Configuracion` del proveedor y lo que falte (localidad, condición IVA, mail; 400 si sigue faltando) (D7, D13, PD5). `sugeridos(...)`: los `Proveedor` de la tienda con el mismo CUIT normalizado.
  - `perfiles.ts`: `perfilPublicoProveedor(db, tenantId)` → exactamente `{ tenantId, razonSocial, nombreFantasia, logo, localidad, descripcion }` (última `Configuracion` no eliminada + `PerfilProveedor`); `datosTienda(db, tenantId, sucursalId)` → datos fiscales y de contacto + `{ sucursalEntrega: { nombre, direccion } }`; `nombrePublico(...)` para la página pública (nombre y logo). Nada más (D10, R9).
- **Pruebas:** unitarios con la base simulada; test que fija las claves exactas de cada lector; regresión de `api/clientes`.
- ✅ **Hecha 15/12/2026.** `crearCliente(db, tenantId, datos)` acepta `prisma` o un `tx` y lanza `ClienteInvalidoError` (la ruta la traduce al `{ error }` 400 de siempre; los tests de `api/clientes` pasan sin tocarlos). `crearClienteDesdeTienda` (errores con `createError`; `Nombre` = razón social, `Apellido` = `"-"` porque es obligatorio, `Dni` = CUIT válido). `resolverProveedorLocal` → `{ proveedorId, origen: EXISTENTE | ASOCIADO | CREADO }`, con asociación condicional (`ProveedorTenantId: null`) y reactivación si ya estaba asociado y dado de baja; `sugerirProveedoresLocales`. `perfiles.ts`: `perfilPublicoProveedor`, `datosTienda`, `nombrePublicoProveedor` y `buscarProveedorPorCuit` (devuelve el `tenantId`; candidatos por los 8 dígitos del medio y confirmación con `mismoCuit`). `pertenencia.ts`: `assertClienteDelTenant` y `assertProveedorDelTenant` (400). Las rutas importan de cada archivo (no del `index.ts`). Suite completa: 324 archivos, 5731 verdes; tsc y ESLint limpios.

### Tarea 5 — API del proveedor

- **Archivos:** `src/app/api/portal-proveedor/vinculos/route.ts`, `src/app/api/portal-proveedor/invitaciones/route.ts` (nuevos) y sus tests; `src/lib/validations/vinculos.schema.ts` (parte del proveedor); `src/lib/vinculos/emailInvitacion.ts` (nuevo); `src/app/api/permisos-rutas.test.ts`.
- **Criterios de aceptación:**
  - `GET vinculos` paginado con `?estado=&q=` (`ProveedorTenantId` = sesión); `?Id=` con `datosTienda` y los clientes sugeridos por CUIT; vínculo de otro comercio → 404.
  - `PATCH vinculos` (`vinculos:set`): `APROBAR` asociando (`personaClienteId` del proveedor, sin otro vínculo: 409 R3) o creando (`clienteDesdeTienda`), con condiciones; `RECHAZAR`/`SUSPENDER`/`BLOQUEAR` con motivo (obligatorio en suspender y bloquear, opcional en rechazar); `REACTIVAR`. Cambio condicional por estado (PD1); aviso a la tienda (D11).
  - `GET invitaciones` (estado calculado); `POST { personaClienteId, canal }`: cliente del proveedor con CUIT válido (400 si no) y sin vínculo aprobado, suspendido o bloqueado (409); revoca las vigentes del cliente; devuelve `{ url, token, venceEn }` y, si `canal = EMAIL`, manda el mail (400 si el cliente no tiene mail; límite `emailsComercio`). `DELETE ?Id=` revoca (solo vigentes).
  - Todas con `tipoComercio: "PROVEEDOR"`.
- **Pruebas:** cada camino de §6 del lado proveedor; multi-tenant; 403 para una tienda; 409 de R3 y R7; email simulado.
- ✅ **Hecha 15/12/2026.** Las dos rutas, `vinculos.schema.ts`, `emailInvitacion.ts`, `urlInvitacion.ts` (origen del pedido; sin él, `NEXT_PUBLIC_SITE_URL` o `https://www.puntox.com.ar`, el dominio del sitio) y `nombreCliente.ts` (fuera de la lista: muestra solo la razón social cuando el apellido es `"-"`). El listado de vínculos busca `q` en la `Configuracion` de las tiendas vinculadas, con límite de 50 por página; `?Id=` devuelve `datosTienda` y `clientesSugeridos`. `cliente: { crear: true }` también se acepta (la §5.2 lo escribe así). Avisos con `SUCCESS`, `WARNING` y `ERROR`. Las rutas de T05 y T06 están en `permisos-rutas.test.ts` (las de `[token]` con sus params). 411 tests verdes en las carpetas tocadas; tsc y ESLint limpios.

### Tarea 6 — API de la tienda y pública

- **Archivos:** `src/app/api/marketplace/proveedores/buscar/route.ts`, `src/app/api/marketplace/vinculos/route.ts`, `src/app/api/marketplace/invitaciones/[token]/route.ts`, `src/app/api/publico/invitaciones/[token]/route.ts` (nuevos) y sus tests; `vinculos.schema.ts` (parte de la tienda); `permisos-rutas.test.ts`.
- **Criterios de aceptación:**
  - `buscar?cuit=` (`marketplace:get`, límite `busquedaCuit`): solo comercios `PROVEEDOR` activos con ese CUIT válido en su última `Configuracion`; devuelve `perfilPublicoProveedor` y el vínculo propio si hay; otra tienda o CUIT inválido → `{ proveedor: null }` (D6, D14).
  - `GET vinculos` (mis vínculos con perfil del proveedor, estado y motivo). `POST` solicita: tienda con CUIT válido (D14), sucursal propia activa (R8), proveedor local resuelto (D7), fila nueva o reutilizada desde `RECHAZADO`/`CANCELADO`, 409 si está `PENDIENTE`, `APROBADO`, `SUSPENDIDO` o `BLOQUEADO`; aviso al proveedor. `PATCH`: `CANCELAR` (con motivo opcional; aviso al proveedor) y `CAMBIAR_SUCURSAL`.
  - `GET invitaciones/[token]`: perfil del proveedor y validez (texto de R5 si no vale). `POST`: aceptación con PD2 (transacción, `updateMany` condicional de la invitación), D4 (CUIT coincidente → `APROBADO` con el cliente; si no → `PENDIENTE`, origen `INVITACION`), D16, D14, proveedor local, aviso al proveedor ("{tienda} aceptó tu invitación" o "pide vincularse").
  - Pública: sin sesión, límite por IP, devuelve solo `{ proveedor: { nombre, logo }, vigente }` (R9); token inexistente → `vigente: false` sin distinguir.
  - Tienda: `tipoComercio: "TIENDA"`; un proveedor recibe 403 "Esta función es solo para tiendas" (R4).
- **Pruebas:** cada camino de §6 del lado tienda; concurrencia de dos aceptaciones (un solo vínculo); multi-tenant; la pública no devuelve datos del cliente (test de claves).
- ✅ **Hecha 15/12/2026.** Las cuatro rutas, `src/lib/validations/marketplace.schema.ts` (el schema de la tienda va en archivo propio para no pisar T05) y `src/lib/vinculos/cuitTienda.ts` (`assertTiendaConCuit`, `nombreDeComercio`). `GET marketplace/invitaciones/[token]` responde 200 `{ valida: false, mensaje }` si no vale (la UI lo muestra sin tratarlo como error). La pública responde siempre 200 `{ proveedor: { nombre, logo } | null, vigente }`, con `no-store` y `noindex`. Avisos con los tipos existentes (`INFO`, `SUCCESS`, `WARNING`). 320 tests verdes en las carpetas tocadas; tsc y ESLint limpios.

### Tarea 7 — Interfaz del proveedor

- **Archivos:** `src/app/(dashboard)/portal-proveedor/vinculos/page.tsx` y `src/components/portal-proveedor/vinculos/*` (nuevos), hooks; `src/components/clientes/ClienteForm.tsx` (sección "PuntoX", solo proveedores y solo al editar); `src/components/clientes/ClienteCRUD.tsx` (indicador "En PuntoX", solo proveedores); `GET /api/clientes` suma el estado del vínculo del cliente **solo si el comercio es proveedor** (sin cambios para tiendas).
- **Criterios de aceptación:** §5.4 lado proveedor: tres pestañas (Solicitudes, Tiendas vinculadas, Invitaciones) con `GenericTable`; modal de aprobación (cliente sugerido o "Crear cliente nuevo", datos faltantes, condiciones); rechazar, suspender y bloquear con motivo; reactivar; en Invitaciones: reenviar, copiar y revocar. Ficha: estado del vínculo o "Invitar a PuntoX" con WhatsApp (`wa.me` con el texto armado), email y copiar; sin CUIT válido: "Cargá el CUIT del cliente para invitarlo". Modales con `placement="center"`, `backdrop="opaque"` y los `motionProps` del proyecto.
- **Pruebas:** componentes (pestañas, modal de aprobación, sección PuntoX con y sin CUIT, indicador); la ficha de una tienda no muestra la sección.
- ✅ **Hecha 15/12/2026.** Pantalla `/portal-proveedor/vinculos` (`CrudPageTabs` con tres `GenericCrud`), modales de aprobación (sugerido o crear, condiciones, faltantes `mail`/`localidadId`/`condicionIvaId`, 409 de D13 dentro del modal) y de motivo; `SeccionPuntoX.tsx` en la ficha (solo proveedores, solo al editar); chip "En PuntoX" en el listado. `GET /api/clientes` suma `VinculoPuntoX` solo para proveedores (una consulta por lote); también se tocó `cliente.schema.ts` (tipo). Revocar usa el `ConfirmModal` común. **Ajustes del Líder:** la regla del CUIT pasó a `src/lib/vinculos/cuit.ts` (sin `crypto`, la usan servidor y navegador; `invitacion.ts` la reexporta) en lugar de una copia en el componente; `GET invitaciones` suma `?q=` por nombre del cliente (el buscador de la pestaña no filtraba). Suite completa: 354 archivos, 6126 verdes; tsc y ESLint limpios.

### Tarea 8 — Interfaz de la tienda y página pública

- **Archivos:** `src/app/(dashboard)/compras/marketplace/proveedores/page.tsx`, `src/app/(dashboard)/compras/marketplace/vincular/[token]/page.tsx`, `src/app/invitacion/[token]/page.tsx` y `src/components/marketplace/*` (nuevos), hooks.
- **Criterios de aceptación:** §5.4 lado tienda: "Mis proveedores" con estado y motivo ("Suspendido: Deuda vencida"), "Buscar proveedor por CUIT" con el perfil y "Solicitar ser cliente" (sucursal, mensaje, proveedor local con los datos que falten), cancelar y cambiar la sucursal; aviso de D14 si la tienda no tiene CUIT. Aceptar invitación: proveedor, sucursal, proveedor local (sugerido o crear), "Aceptar"; textos de R5 y D16. Página pública: "{Proveedor} te invita a comprarle por PuntoX", "Ya uso PuntoX: entrar" (al login con `callbackUrl=/compras/marketplace/vincular/{token}`) y "Todavía no uso PuntoX" (D15); vencida: "La invitación venció. Pedile una nueva a tu proveedor."
- **Pruebas:** componentes (búsqueda con y sin resultado, solicitud, aceptación, pública vigente y vencida, D15 sin variables).
- ✅ **Hecha 15/12/2026.** Páginas `/compras/marketplace/proveedores`, `/compras/marketplace/vincular/[token]` e `/invitacion/[token]` (server component con el límite por IP, como `/c/[token]`); `src/hooks/useMarketplace.ts` y `src/components/marketplace/*`. "Ya uso PuntoX: entrar" va a `/signin?callbackUrl=…`. Filtro y búsqueda de "Mis proveedores" en el cliente (hasta 100 vínculos). **Ajustes del Líder:** (1) `ProtectRoute` deja pasar `/compras/marketplace/vincular/*` sin redirigir, para que el proveedor que abre el link vea "Esta función es solo para tiendas" de la API (escenario de §6; la seguridad sigue en la API, R3 de la spec 2); (2) ruta nueva `GET /api/marketplace/sucursales` (`marketplace:get`, solo activas) para que elegir la sucursal no exija el permiso de Sucursales. 259 tests verdes en lo tocado; tsc y ESLint limpios.

### Tarea 9 — E2E y suite completa

- **Archivos:** `e2e/global-setup.ts` (segundo comercio "Proveedor E2E PuntoX", tipo PROVEEDOR, por la misma UI de superadmin, idempotente), `e2e/fixtures/e2e-tenant.ts`, una fase nueva en `e2e/journey/` con su README.
- **Criterios de aceptación:** la tienda E2E carga un CUIT válido; el proveedor E2E crea un cliente con ese CUIT, lo invita y copia el link; la tienda abre el link sin sesión (página pública), entra, elige sucursal y proveedor local, y acepta → el proveedor la ve "Vinculada" y la tienda ve al proveedor en "Mis proveedores"; el proveedor la suspende con motivo y la tienda lo ve; reactivación. Una búsqueda por CUIT de otra tienda no encuentra nada. Después, la suite completa.
- **Pruebas:** la fase nueva y la suite completa (Chromium, un worker, rutas precompiladas).
- ✅ **Hecha 15/12/2026.** Fase 14 (`e2e/journey/13-portal-proveedores.spec.ts`, 14 tests: 4 de preparación y 14.1 a 14.10) con el comercio "Proveedor E2E PuntoX" (`admin_prov_e2e`); el `global-setup` crea los dos comercios con `asegurarComercio()` si no existen. El `SA_PASSWORD` de `.env.e2e` no era el real: Albano creó el comercio proveedor a mano. CUIT de prueba: tienda `30-71500001-2`, proveedor `30-71500002-0`. Dos corridas seguidas 14/14. Suite completa: 196 pasaron, 1 salteado, 2 fallaron (10.18 por el módulo "Marketplace", esperado; 12.5c por un GET repetido sin `x-sucursal-id`, fragilidad del test) y 9 no corrieron; corregidos los dos tests, fases 10 y 12: 27/27. Hallazgos al ROADMAP: bug preexistente de `/configuracion` sin mail; menú "Invitar a PuntoX" a probar a mano.

### Tarea 10 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/modules/clientes.md`, `docs/modules/proveedores.md`, `docs/modules/permisos.md`, un documento de módulo para vínculos si corresponde, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`, los README de E2E y de specs, y esta spec, el plan y las tareas cerrados.
- **Criterios de aceptación:** cada ruta nueva en `docs/API.md` con su permiso; variable `NEXT_PUBLIC_WHATSAPP_COMERCIAL` documentada; el registro público de comercios (Q1) en el ROADMAP; verificación final al pie de este archivo.
- ✅ **Hecha 15/12/2026.** `docs/modules/vinculos-comerciales.md` (nuevo), `clientes.md`, `proveedores.md`, `permisos.md`, `portal-proveedor.md`, índice de módulos, `API.md` (7 rutas; conteo recontado: 118 rutas y 197 operaciones), CHANGELOG, ROADMAP (retoques de la spec), ESTADO_ACTUAL, TESTING, `docs/README.md`, README de E2E y de specs.

## Verificación final (15/12/2026)

- `npx vitest run`: **354 archivos, 6126 verdes** (98 salteados).
- `npx tsc --noEmit` y `npx eslint src --quiet`: sin errores.
- Migración `20261215120000_vinculos_comerciales` aplicada en la base de prueba (autorizada por Albano).
- E2E: fase 14 en verde dos veces; suite completa 196 pasaron + 1 salteado, con 2 tests corregidos y las fases 10 y 12 repetidas 27/27.
- El `pnpm dev` que levantó el Líder se detuvo y el puerto 3000 quedó libre.
