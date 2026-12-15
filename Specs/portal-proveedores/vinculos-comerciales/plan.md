# SPEC-PROV-003 — Plan de implementación

> **Estado (15/12/2026):** ✅ **plan APROBADO por Albano el 15/12/2026**, con PQ1 a PQ5 como se propusieron. Las correcciones de hecho y las decisiones se publican en la spec 1.2.2. [Tareas](task.md) aprobadas el 15/12/2026; 🟢 **implementada y ✅ cerrada el 15/12/2026** (spec 1.2.3; pendiente de commit, que se hace cuando Albano lo pida). Parte del código de `master` en `1d1660c` (PROV-002 y CTA-001 integradas), relevado el 15/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que un comercio `PROVEEDOR` y uno `TIENDA` queden vinculados (invitación del proveedor o solicitud de la tienda), cada uno con su cliente o su proveedor local, con los estados de D2 y los avisos de D11. Sobre esto se apoyan las specs 7, 8 y 18.

**Arquitectura:** la lógica vive en `src/lib/vinculos/`: transiciones puras (`estados.ts`), token y validez de la invitación (`invitacion.ts`), resolución del proveedor local de la tienda (`proveedorLocal.ts`) y alta del cliente desde la tienda (`clienteDesdeTienda.ts`). Las rutas de `/api/portal-proveedor/*` solo escriben en el comercio proveedor y en `VinculoComercial`; las de `/api/marketplace/*` solo en la tienda y en `VinculoComercial` (R2). Lo que un lado ve del otro sale de un único lector de "perfil público" y "datos de la tienda" (D10), para que nadie exponga un campo de más.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.2.1 (19 escenarios, D1 a D12, R1 a R11).

## Restricciones globales

- Cada ruta filtra por el tenant de su lado (R1); nunca un tenant del body. Toda ruta con `getAuthContext({ permission, tipoComercio })` y `handleError`; Zod en `src/lib/validations/vinculos.schema.ts`.
- Ninguna sesión escribe en las tablas propias del otro comercio (R2). Excepción explícita de la spec (D11): las notificaciones in-app del otro lado.
- El token nunca es un Id; la página pública no devuelve nada del cliente invitado (R9).
- Migración solo con autorización explícita de Albano, en la base de prueba.
- Un solo commit al cerrar la spec, cuando Albano lo pida. E2E completa al cerrar (toca el schema).

## Punto de partida (código en `1d1660c`)

| Tema | Hoy |
|---|---|
| Modelo | `Tenant.Tipo` (`schema.prisma:96`), `PerfilProveedor` sin logo (`:20-28`; el logo es `Configuracion.Foto`, `:704`). `Persona` tiene `Dni`, `Telefono` y `Mail` (`:1110-1114`); `Persona_Cliente` lista, cuenta corriente y `DiasPlazoPago` (`:1129-1153`). `Proveedor` con `Mail`, `LocalidadId` y `CondicionIvaId` **obligatorios** (`:1205-1227`). `Configuracion` no es única por tenant (se lee la última no eliminada); `Email`, `LocalidadId` y `CondicionIvaId` opcionales. Última migración: `20261214130000_plazo_pago`. |
| Alta de comercio | `register-tenant.ts` (solo superadmin) deja `Cuit "00000000000"` y `Direccion "Sin dirección"` (`:386,389`) hasta que el comercio los cargue. |
| Permisos | **No existen** `vinculos` ni `marketplace` en `permissions.ts` (la spec 2 solo reservó los nombres; E9 de esta spec dice mal que ya existen). Ningún módulo declara `tipos` todavía. El Administrador pasa todos los permisos (`getAuthUser.ts:143-147`). |
| Tipo de comercio | `getAuthContext({ tipoComercio })` responde 403 "Esta función es solo para proveedores/tiendas" (`getAuthUser.ts:104-116`). `modulos.ts:29-35` ya reserva `/portal-proveedor` (PROVEEDOR) y `/compras/marketplace` (TIENDA). `tipo-comercio-rutas.test.ts` exige `tipoComercio` en toda ruta de `api/portal-proveedor` y `api/marketplace` (sin tocar el test). |
| Clientes | La ficha es página (`/clientes/new`, `/clientes/[id]`, `ClienteForm.tsx`); el alta vive **inline** en `POST /api/clientes` (`route.ts:170-318`): mail obligatorio y único por comercio, localidad y condición IVA obligatorias, CUIT no único. |
| Proveedores | `POST /api/proveedores` inline (`route.ts:177-`), `cuitSchema` con dígito verificador, mail único por comercio, CUIT no único. |
| Pertenencia | `assertSucursalActivaDelTenant` (`pertenencia.ts:97-115`) sirve para la sucursal de entrega; no hay helper para cliente ni proveedor. |
| Links públicos | `EnlaceComprobante`: `randomBytes(16).toString("base64url")` (`enlaces.ts:44-46`); lo público va en `/api/publico/...` (`rateLimit.ts:156`); `/api` ya pasa el proxy, `/invitacion/` no. |
| Límites | `LIMITES_PUBLICO` solo tiene `comprobante`; los GET con sesión no se limitan (`rateLimit.ts:165-168`); `LIMITES_API.emailsComercio` (20/h) para emails. |
| Avisos y email | `notificarAdministradores(tenantId, datos)` (`notificar.ts:62`), `sendEmail` + `renderEmailLayout` (`email/send.ts:23`, `layout.ts:60`). WhatsApp: `normalizarTelefonoWhatsapp` (`utils/whatsapp.ts:17`). No hay número comercial de PuntoX: solo `NEXT_PUBLIC_WHATSAPP_RENOVACION`. |
| Pantallas | Solo `/portal-proveedor/perfil`. No existen `/api/marketplace`, `/compras/marketplace/*` ni `/invitacion`. |
| E2E | 12 archivos de journey sobre "Tienda E2E PuntoX" (creada por la UI de superadmin en `global-setup.ts`); **no hay comercio PROVEEDOR de prueba**. |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Se publican como 1.2.2 al aprobar el plan:

1. **E9:** `vinculos` y `marketplace` no existen; los crea esta spec, con `tipos: ["PROVEEDOR"]` y `tipos: ["TIENDA"]` para que no aparezcan en el editor de roles del otro tipo.
2. **E3 / D6:** el logo es `Configuracion.Foto`; `PerfilProveedor` solo aporta la descripción.
3. **§5.1 `InvitacionVinculo`:** falta `Canal` (la pestaña Invitaciones lo muestra): enum `CanalInvitacion { WHATSAPP EMAIL LINK }`. Y `Proveedor.ProveedorTenantId` lleva su relación a `Tenant`.
4. **§5.2 ruta pública:** `/api/publico/invitaciones/[token]` (convención del repo para lo público y su límite por IP), en vez de `/api/invitaciones/[token]`.
5. **§9 Estructura:** faltan `src/lib/rateLimit.ts` (regla pública y regla de búsqueda por usuario), `src/lib/tenant/pertenencia.ts` (cliente y proveedor del comercio), la extracción del alta de cliente a `src/lib/clientes/crearCliente.ts` (la usan `POST /api/clientes` y la aprobación) y `e2e/global-setup.ts` (comercio proveedor de prueba).

## Decisiones de Albano (15/12/2026)

- **PQ1 — Mail obligatorio.** D7 y D8 dicen que si faltan localidad o condición IVA se completan en el paso, pero el **mail** también es obligatorio en `Proveedor` y en el cliente (y único por comercio), y `Configuracion.Email` es opcional. **Propuesta:** tratarlo igual que localidad y condición IVA: si falta, quien hace la acción lo completa en el mismo paso (la tienda al aceptar o solicitar; el proveedor en el modal de aprobación). Si al crear el cliente el mail ya lo usa otro cliente del proveedor, 409 "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente". ✅ **Aprobada como se propuso.**
- **PQ2 — CUIT sin cargar.** Los comercios nuevos tienen `Cuit "00000000000"` hasta que lo cargan. **Propuesta:** un CUIT que no pasa el dígito verificador cuenta como **sin CUIT**: (a) la búsqueda nunca encuentra a ese proveedor; (b) la tienda sin CUIT válido **no puede solicitar ni aceptar** (400 "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores"), porque el proveedor necesita saber a quién le vende y D4 compara por CUIT. Alternativa: dejarla aceptar y que quede siempre `PENDIENTE`. ✅ **Aprobada como se propuso.**
- **PQ3 — Número comercial de PuntoX (D5, "Todavía no uso PuntoX").** No existe. **Propuesta:** variable nueva `NEXT_PUBLIC_WHATSAPP_COMERCIAL` (el número lo cargás vos en Vercel); si no está, se usa `NEXT_PUBLIC_WHATSAPP_RENOVACION`; si tampoco, el botón se reemplaza por el texto "Pedile a tu proveedor que te ayude a darte de alta en PuntoX". ✅ **Aprobada como se propuso.**
- **PQ4 — La invitación cae sobre un vínculo que ya existe con otro cliente.** D3 impide invitar a un cliente ya vinculado, pero la tienda puede tener vínculo con ese proveedor por **otro** cliente. **Propuesta:** si el par ya está `APROBADO`, `SUSPENDIDO` o `BLOQUEADO`, aceptar responde 409 "Ya estás vinculado con este proveedor" y la invitación no se usa; si está `PENDIENTE` (una solicitud), la invitación la resuelve como D4 (aprobado si coincide el CUIT, si no sigue pendiente con origen `INVITACION`); si está `RECHAZADO` o `CANCELADO`, reutiliza la fila (D2). ✅ **Aprobada como se propuso.**
- **PQ5 — `callbackUrl` del login.** Este flujo depende de volver del login al link (E5). El formulario acepta cualquier ruta que empiece con `/` y no con `//`, pero no rechaza `/\` (los navegadores lo leen como otro dominio: redirección abierta). **Propuesta:** corregirlo en esta spec (rechazar `\` y caracteres de control), con su test. Es un cambio de una línea fuera del módulo; si preferís, va aparte al ROADMAP. ✅ **Aprobada como se propuso.**

## Decisiones de implementación

- **PD1 — Transiciones puras.** `transicion(estadoActual, accion, lado)` en `estados.ts` devuelve el estado nuevo o un error 409 con el estado actual (R7). Las rutas solo la llaman; la actualización es condicional (`updateMany where { Id, Estado: actual }`) para que dos cambios simultáneos no pisen: si no actualiza, 409.
- **PD2 — Aceptación sin carrera (R5).** En una transacción: `updateMany` de la invitación `where { Token, UsadaEn: null, Revocada: false, VenceEn > ahora }` → si `count = 0`, 400 con el texto de R5; después el vínculo (crear o reutilizar la fila del par) y el proveedor local. El `@@unique` del par cubre el resto.
- **PD3 — Invitación.** Token con el mismo generador que `EnlaceComprobante` (se extrae a una función compartida). `VenceEn = ahora + 30 días`. Generar una nueva revoca las vigentes del mismo cliente en la misma transacción. "Reenviar" = generar una nueva (Q5). Email: `sendEmail` + `renderEmailLayout` al mail del cliente, con el límite `emailsComercio`; WhatsApp y copiar se arman en el cliente (`wa.me` con `normalizarTelefonoWhatsapp`). Estado mostrado (vigente, usada, vencida, revocada) calculado, no guardado.
- **PD4 — Lo que ve cada lado (D10, R9).** Dos lectores únicos en `src/lib/vinculos/perfiles.ts`: `perfilPublicoProveedor(tenantId)` (razón social, fantasía, logo, localidad, descripción) y `datosTienda(tenantId, sucursalId)` (datos fiscales y de contacto de `Configuracion` y la sucursal de entrega). La pública usa un subconjunto (nombre y logo). Tests que fijan las claves exactas que devuelven.
- **PD5 — Proveedor local (D7).** La tienda elige `{ proveedorId }` (un `Proveedor` propio no asociado a otro comercio; se sugieren los de mismo CUIT) o `{ crear: { mail?, localidadId?, condicionIvaId? } }` con los datos de la `Configuracion` del proveedor y lo que falte. Si la tienda ya tiene un `Proveedor` asociado a ese comercio, se reutiliza sin preguntar. Al cancelar, la asociación queda (es historial). Se valida con un helper nuevo en `pertenencia.ts`.
- **PD6 — Cliente desde la tienda (D8).** `crearCliente()` extraída de `POST /api/clientes` sin cambiar su comportamiento (los tests de la ruta siguen pasando); `clienteDesdeTienda.ts` arma su entrada con los datos de la tienda y las condiciones. Las condiciones usan las reglas de CTA-001 (plazo solo con cuenta corriente). Asociar un cliente que ya tiene vínculo: 409 (R3, por el `@unique`).
- **PD7 — Límites.** `LIMITES_PUBLICO.invitacion` (30/min por IP, como `comprobante`) y `LIMITES_API.busquedaCuit` (20/min por usuario), con `assertDentroDelLimite`.
- **PD8 — Avisos.** `notificarAdministradores(otroTenantId, …)` con `accionUrl` a la pantalla del otro lado (`/portal-proveedor/vinculos` o `/compras/marketplace/proveedores`). Nunca frenan la operación.
- **PD9 — R11 (`VINC-3`).** Esta spec no tiene pedidos ni facturas B2B: deja `puedePedir(estado)` → `SI | REVISION | NO` en `estados.ts` para que la usen las specs 8 y 12, sin consumidores todavía. Los escenarios de §6 con pedidos se prueban en esas specs.
- **PD10 — Menú.** Proveedor: "Tiendas vinculadas" en la sección Proveedor (`/portal-proveedor/vinculos`, permiso `vinculos:page`). Tienda: "Mis proveedores" bajo Compras (`/compras/marketplace/proveedores`, `marketplace:page`). `/compras/marketplace/vincular/[token]` no va al menú.

## Modelo de datos (una migración, `…_vinculos_comerciales`)

Enums `EstadoVinculo`, `OrigenVinculo` y `CanalInvitacion`; `VinculoComercial` e `InvitacionVinculo` como §5.1 (más `Canal`), con relaciones a `Tenant` (dos), `Persona_Cliente` y `Sucursal`; `Proveedor.ProveedorTenantId BigInt?` con relación a `Tenant` y `@@unique([TenantId, ProveedorTenantId])`. Aditiva, sin datos. Se prueba desde cero en un PostgreSQL embebido antes de pedir autorización para la base de prueba.

## Contratos técnicos

- Rutas de §5.2 (con la corrección 4). `PATCH /api/portal-proveedor/vinculos { id, accion, motivo?, cliente?: { personaClienteId } | { crear: { mail?, localidadId?, condicionIvaId? } }, condiciones?: { listaPrecioId?, activarCtaCte?, tieneLimiteCompra?, montoMaximoCtaCte?, diasPlazoPago? } }`.
- `POST /api/marketplace/vinculos { proveedorTenantId, sucursalEntregaId, mensaje?, proveedorLocal }` y `POST /api/marketplace/invitaciones/[token] { sucursalEntregaId, proveedorLocal }`, con `proveedorLocal = { proveedorId } | { crear: {…} }`.
- `GET /api/marketplace/proveedores/buscar?cuit=` → `{ proveedor: perfilPublico, vinculo: { id, estado, motivo } | null }` o `{ proveedor: null }`.
- Errores: 400 (validación, invitación inválida, PQ2), 403 (tipo de comercio o permiso), 404 (vínculo de otro comercio: no se distingue de inexistente), 409 (R3, R7, PQ4, carrera).

## UI

Según §5.4: `/portal-proveedor/vinculos` con tres pestañas (`GenericTable`) y el modal de aprobación; sección "PuntoX" en `ClienteForm.tsx` (solo proveedores, solo al editar) con estado o "Invitar a PuntoX" (WhatsApp, email, copiar; sin CUIT válido: "Cargá el CUIT del cliente para invitarlo"); indicador "En PuntoX" en `ClienteCRUD.tsx` (solo proveedores); `/compras/marketplace/proveedores` con lista, búsqueda por CUIT y solicitud; `/compras/marketplace/vincular/[token]`; `/invitacion/[token]` pública. Modales con `placement="center"`, `backdrop="opaque"` y los `motionProps` del proyecto.

## Bloques de trabajo (borrador para el `task.md`)

| # | Bloque | Depende de |
|---|---|---|
| T01 | Schema y migración (probada en PostgreSQL embebido; se aplica con autorización) | — |
| T02 | Núcleo puro: `estados.ts` (D2, R7, `puedePedir`), `invitacion.ts` (token, validez, CUIT normalizado y válido) + tests | — |
| T03 | Permisos y módulos: `vinculos` y `marketplace` con `tipos`, `modulos.ts`, Sidebar, proxy (`/invitacion/`), límites nuevos, PQ5 | — |
| T04 | Servicios: `crearCliente()` extraída (sin cambio de comportamiento), `clienteDesdeTienda.ts`, `proveedorLocal.ts`, `perfiles.ts`, helpers de `pertenencia.ts` + tests | T01 |
| T05 | API proveedor: `portal-proveedor/vinculos` (GET, PATCH) e `invitaciones` (GET, POST con email, DELETE) + tests | T02, T03, T04 |
| T06 | API tienda y pública: `marketplace/proveedores/buscar`, `marketplace/vinculos`, `marketplace/invitaciones/[token]`, `publico/invitaciones/[token]` + tests (incluida la concurrencia) | T02, T03, T04 |
| T07 | UI proveedor: pantalla de vínculos con el modal, sección "PuntoX" de la ficha e indicador del listado + tests de componente | T05 |
| T08 | UI tienda y pública: Mis proveedores, aceptar invitación, página pública + tests de componente | T06 |
| T09 | E2E: comercio "Proveedor E2E PuntoX" en `global-setup.ts`, CUIT real en la tienda E2E, fase nueva con invitar → aceptar (y solicitar → aprobar); suite completa | T07, T08 |
| T10 | Documentación y cierre | T09 |

Orden: T01 ∥ T02 ∥ T03 → T04 → (T05 ∥ T06) → (T07 ∥ T08) → T09 → T10.

## Criterios y estrategia de pruebas

Los de la spec §6 y §7, salvo los dos escenarios con pedidos (PD9), que quedan para las specs 8 y 12. Además: test de las claves exactas de los lectores de D10 (R9); test de regresión de `POST /api/clientes` tras extraer `crearCliente()` (R10); concurrencia de aceptación y de cambio de estado con la base simulada; las rutas nuevas en `permisos-rutas.test.ts`. E2E: fase nueva, después la suite completa.

## Riesgos y controles

| Riesgo | Control |
|---|---|
| Fuga de datos entre comercios. | PD4 (lectores únicos con claves fijas), R1 en cada consulta, tests multi-tenant por ruta, 404 para vínculos ajenos. |
| Dos vínculos por una invitación. | PD2 (actualización condicional) + `@@unique` del par + test de concurrencia. |
| Romper el alta de clientes al extraerla. | Los tests existentes de `api/clientes` sin cambios. |
| El editor de roles muestra módulos del otro tipo. | `tipos` en la definición; test de `clavesDeTipo`. |
| El E2E nuevo depende de un segundo comercio. | Se crea en `global-setup` con la misma UI de superadmin; idempotente como el actual. |
