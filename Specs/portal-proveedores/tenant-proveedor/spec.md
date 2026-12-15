# 🏢 Especificación Técnica (SDD): El proveedor como tipo de comercio

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-002` |
| **Versión** | `1.1.7` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 14/12/2026. 🟢 **Implementada y ✅ cerrada el 14/12/2026** (migración aplicada solo en la base de prueba; E2E completa en verde; commit `f9d7dce` en master). Documentada en [docs/modules/portal-proveedor.md](../../../docs/modules/portal-proveedor.md) |
| **Fecha de actualización** | 2026-12-14 |
| **Módulos relacionados** | SaaS (tenants y planes), Superadmin, Permisos y roles, Menú, Onboarding, Configuración |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 2, etapa 0 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §1.4, §1.5, §2.3–2.5, §2.6.2, §7.1, §8.1, §8.2 (`PerfilProveedor`), §10.1 · `PROV-D1`, `PROV-D2`, `PROV-D9`, `PROV-D20` (solo el plan) |
| **Depende de** | — |
| **Habilita** | Todas las specs del proveedor y del Marketplace: dan por hecho que el comercio tiene un tipo, que el menú, las rutas y la API se filtran por él, y que el proveedor tiene un perfil comercial |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.1.7 | 2026-12-14 | **Cierre de la spec, sin cambiar decisiones.** Queda 🟢 implementada. Correcciones de hecho a la estructura (§9): `routePermissions.ts` no se tocó (no hacía falta); la pantalla del perfil, que no tiene permiso de módulo, usa `src/components/portal-proveedor/rutasSoloAdministrador.ts` en el menú y en `ProtectRoute`. Desvíos aceptados de §5.2 y R6: el `GET` del perfil devuelve además `depositoPedidosNombre` (muestra el depósito aunque después se desactive); el `PATCH` acepta `descripcion: null` para borrarla; el mensaje de R6 es genérico ("La sucursal elegida no existe o no está activa en este comercio") para no revelar si el id existe en otro comercio; el botón Guardar es azul, como el de Configuración (el naranja queda para cierres de transacción). Pendientes menores (banner "Guardar cambios" del onboarding, bug del filtro `plan` del listado y nombres de plan escritos en el código) en el [ROADMAP](../../../docs/ROADMAP.md). |
| 1.1.6 | 2026-12-14 | **Decisión de Albano (14/12/2026):** R4 se extiende a la edición del plan: marcar un plan solo para un tipo mientras lo usan comercios del otro tipo responde 409 "Este plan lo usan tiendas: no se puede marcar solo para proveedores" (o "…lo usan proveedores…para tiendas"). Pasar a "para los dos" siempre se permite. |
| 1.1.5 | 2026-12-14 | Correcciones de hecho del relevamiento del 14/12/2026, aprobadas con el [plan](plan.md); **sin cambiar decisiones**: los planes vigentes son los de `docs/modules/saas-planes.md` (E2); hay 16 módulos de permisos (E3); `getAuthContext` tiene además `permitirSuscripcionBloqueada` (E5); el cambio de plan es `PATCH /api/admin/tenants` con `action: "changePlan"` y `/api/admin/tenants/[id]` solo tiene `GET` (§5.2); el validador de sucursal activa de R6 lo agrega esta spec en `pertenencia.ts`. |
| 1.1.4 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-03 | Borrador: relevamiento del código, decisiones D1 a D10 propuestas y preguntas abiertas Q1 a Q4. |
| 1.1.0 | 2026-12-03 | Spec aprobada por el usuario: D1 a D10 confirmadas y Q1 a Q4 resueltas con la propuesta. |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.1.2 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. La R6 deja de remitir "a la spec 8" sin regla: el depósito de pedidos **no se puede cambiar ni desactivar** mientras tenga pedidos sin facturar o sin entregar, o cargas de preventista abiertas (`STOCK-12`, dueña la spec 8). Esta spec guarda y valida el depósito; el bloqueo lo suma la spec 8, que es la que crea los pedidos. Sin cambios de decisiones. |
| 1.1.3 | 2026-12-06 | Se actualiza una referencia, sin cambiar decisiones: la autoventa volvió (spec 22) y define su permiso `calle_autoventa`. |

---

## 1. Objetivo

Que PuntoX tenga **dos tipos de comercio**: la **tienda** (lo que existe hoy) y el **proveedor** (distribuidora, mayorista o fabricante). El proveedor usa la misma aplicación que una tienda, con todos sus módulos, y suma los suyos.

Esta spec arma la base, sin funciones de negocio nuevas:
- el tipo del comercio, que se elige al darlo de alta y no cambia;
- el **Plan Proveedor**;
- **un único lugar** que dice qué módulos tiene cada tipo, usado por el menú, la protección de pantallas, la API y el editor de roles;
- el **perfil comercial** básico del proveedor, con su depósito de pedidos.

**Para quién:**
- El **superadmin**, que da de alta proveedores y les asigna el plan.
- El **administrador del proveedor**, que completa su perfil comercial.
- Las specs siguientes, que agregan pantallas y permisos del proveedor y de la tienda sin tocar el núcleo.

**Éxito:** el superadmin da de alta "Distribuidora Norte" como proveedor con el Plan Proveedor. Su administrador entra, completa el paso "Perfil comercial" del onboarding y ve en el menú todo lo de una tienda más la sección **Proveedor**. Una tienda no ve esa sección, no entra a `/portal-proveedor` y su API le responde 403. Las tiendas existentes siguen funcionando igual.

---

## 2. Estado actual del código

Relevado el 03/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `Tenant` no tiene tipo. El comercio **solo lo da de alta el superadmin**, con la acción `registerTenant` desde `/admin/tenants/new`: crea el tenant, la sucursal "Casa Central", la configuración, los roles y el usuario dueño. **No hay registro público.** | `prisma/schema.prisma` (`model Tenant`), `src/app/actions/register-tenant.ts` |
| E2 | `PlanSaaS` tiene nombre, descripción, costo y `Caracteristicas` (JSON con `maxSucursales`, `maxUsuarios`, `maxArticulos` e `incluyeAFIP`). Los planes vigentes son Básico, Intermedio, Pro e Ilimitado ([saas-planes.md](../../../docs/modules/saas-planes.md); el seed crea Básico, Premium —hoy Pro— e Ilimitado; corregido en 1.1.5). Un plan no sabe para qué tipo de comercio es. El superadmin cambia el plan desde la ficha del tenant. | `src/lib/planes/features.ts`, `docs/modules/saas-planes.md`, `admin/tenants/[id]/page.tsx` |
| E3 | Hay 16 módulos de permisos en `PERMISSION_DEFINITIONS` (12 al relevar; CAJA-002 y FISC-003 sumaron 4). El editor de roles **muestra todos** y la API de roles **acepta todos**. El catálogo `Permiso` se carga en el seed y se completa al guardar un rol. | `src/lib/constants/permissions.ts`, `RolForm.tsx:97`, `api/roles/route.ts:15,203,449`, `prisma/seed.ts:427` |
| E4 | El menú es una lista fija de secciones filtrada por `canAccessRoute(href)`. La protección de pantallas mapea cada ruta (por prefijo) a su permiso `modulo:page`, y `ProtectRoute` redirige. | `Sidebar.tsx:23-610, 661-679`, `src/lib/permissions/routePermissions.ts` |
| E5 | `getAuthContext` ya lee el tenant, con una caché de 30 segundos, para el bloqueo de la suscripción. El contexto que devuelve no tiene el tipo. | `src/lib/auth/getAuthUser.ts:66-74, 393-402` |
| E6 | `GET /api/auth/me` devuelve el tenant completo con su plan, y el frontend lo guarda en `useUserStore.tenant`. | `src/app/api/auth/me/route.ts`, `src/store/useUserStore.ts:52` |
| E7 | `Configuracion` (una por comercio) **ya tiene** razón social, nombre de fantasía, CUIT, dirección, teléfono, celular, email y logo (`Foto`). El `PerfilProveedor` del borrador repetía razón social, CUIT y logo. | `prisma/schema.prisma` (`model Configuracion`) |
| E8 | El onboarding tiene 5 pasos fijos y el layout redirige a `/onboarding` mientras `OnboardingCompleto` sea falso. | `onboarding/page.tsx:20-26`, `(dashboard)/layout.tsx:61` |
| E9 | El reset de una tienda conserva la configuración y las sucursales. | `src/lib/tenant/reset.ts:1-16` |

---

## 3. Alcance

**Incluye:**
- `Tenant.Tipo` (`TIENDA` | `PROVEEDOR`); los comercios existentes quedan como `TIENDA`.
- El tipo en el alta desde el superadmin, y en el listado y la ficha del tenant (solo lectura).
- Planes por tipo de comercio y el Plan Proveedor (Q2).
- `src/lib/tenant/modulos.ts`: qué pantallas, módulos de permisos y pasos de onboarding tiene cada tipo.
- El filtro por tipo en el menú, la protección de pantallas, `getAuthContext` y el editor y la API de roles.
- `PerfilProveedor` básico: descripción y depósito de pedidos. Se crea en el alta.
- La pantalla `/portal-proveedor/perfil`, su API y el paso "Perfil comercial" del onboarding del proveedor.

**No incluye:**
- Los módulos de permisos del proveedor y de la tienda: los agrega cada spec junto con su pantalla (Q3). Acá queda la tabla de nombres (§5.5).
- Los demás datos del perfil comercial (monto mínimo, vigencia de la reserva, condiciones de pago, horario de corte, verificación, preventa): los agrega la spec que los usa.
- La verificación del proveedor y el directorio (spec 14).
- Las tarjetas del dashboard del proveedor (§6 del borrador): las suma cada spec con su dato.
- Un registro público de comercios.
- Cambiar el tipo de un comercio existente (`PROV-D1`).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Tipo de comercio | `enum TipoTenant { TIENDA PROVEEDOR }` y `Tenant.Tipo` con valor por defecto `TIENDA`. Se elige en el alta y **no se cambia**: ningún endpoint lo modifica (`PROV-D1`). | ✅ Confirmada (03/12/2026) |
| D2 | Alta | Solo el superadmin da de alta comercios (E1). El formulario de `/admin/tenants/new` suma "Tipo de comercio" (por defecto Tienda). Si es proveedor, `registerTenant` crea también el `PerfilProveedor`, con "Casa Central" como depósito de pedidos, en la misma transacción. | ✅ Confirmada (03/12/2026) |
| D3 | Planes por tipo | `PlanSaaS.TipoComercio TipoTenant?`: vacío significa que sirve para los dos tipos (por ejemplo, el Plan Ilimitado de uso interno). En el alta y al cambiar el plan, el superadmin solo puede elegir planes del tipo del comercio o sin tipo. El **Plan Proveedor** lo carga el superadmin desde `/admin/planes` como un plan más, con tipo Proveedor, los límites del Plan Pro (sin límites) y ARCA incluido. El precio lo define el negocio, no esta spec (`PROV-D2`). | ✅ Confirmada (03/12/2026) |
| D4 | Un solo lugar para los módulos | `src/lib/tenant/modulos.ts` define, por tipo de comercio: qué **prefijos de pantalla** puede usar (`/portal-proveedor` solo proveedor; `/compras/marketplace` solo tienda, `PROV-D9`), qué **módulos de permisos** ve y qué **pasos de onboarding** suma. Es el **único lugar del frontend** que pregunta por el tipo (regla 3 de §2.5 del borrador). | ✅ Confirmada (03/12/2026) |
| D5 | Menú y pantallas | El menú y `ProtectRoute` consultan `modulos.ts` además de los permisos: una entrada o una pantalla de otro tipo de comercio no se muestra y redirige a `/dashboard`. El menú suma una sección **Proveedor**, que en esta spec tiene solo "Perfil comercial"; cada spec agrega su entrada. | ✅ Confirmada (03/12/2026) |
| D6 | API | `getAuthContext` suma la opción `tipoComercio` y devuelve el tipo en el contexto. Si el comercio de la sesión no es del tipo pedido, responde **403** "Esta función es solo para proveedores" (o "…para tiendas"). El tipo se lee en la misma consulta del tenant que ya se hace para la suscripción, con su caché. Vale también para el superadmin: no es un permiso, es lo que el comercio es. Todo endpoint de `/api/portal-proveedor/*` pide `PROVEEDOR` y todo endpoint de `/api/marketplace/*` pide `TIENDA`, y un test lo controla (§7). | ✅ Confirmada (03/12/2026) |
| D7 | Permisos por tipo | Cada módulo de `PERMISSION_DEFINITIONS` puede decir para qué tipos es (`tipos`); si no lo dice, es para los dos, como los 12 de hoy. El editor de roles muestra solo los módulos del tipo del comercio y la API de roles rechaza las claves de otro tipo. | ✅ Confirmada (03/12/2026) |
| D8 | Perfil comercial básico | `PerfilProveedor` 1:1 con el tenant, con `Descripcion` y `DepositoPedidosId`. **No repite** lo que ya está en `Configuracion` (razón social, CUIT, logo, dirección y contacto): lo lee de ahí (E7). Cada spec siguiente le agrega sus campos. | ✅ Confirmada (03/12/2026) |
| D9 | Pantalla del perfil | `/portal-proveedor/perfil`, solo para el **administrador** (como dice §10.1 del borrador). Muestra de solo lectura los datos de `Configuracion`, con un enlace para editarlos en `/configuracion`, y permite editar la descripción y el depósito de pedidos, que tiene que ser una sucursal activa del comercio. | ✅ Confirmada (03/12/2026) |
| D10 | Onboarding | El onboarding del proveedor suma el paso **"Perfil comercial"** (descripción y depósito) después de "Perfil de Negocio". Los pasos salen de `modulos.ts`; el asistente no pregunta por el tipo (regla 8 de §2.5 del borrador). | ✅ Confirmada (03/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum TipoTenant {
  TIENDA
  PROVEEDOR
}

model Tenant {
  // ...campos actuales
  /// Se elige al alta y no cambia (SPEC-PROV-002 D1)
  Tipo            TipoTenant       @default(TIENDA)
  PerfilProveedor PerfilProveedor?
}

model PlanSaaS {
  // ...campos actuales
  /// Para qué tipo de comercio es el plan. Vacío: para los dos (D3)
  TipoComercio TipoTenant?
}

/// Perfil comercial del proveedor (SPEC-PROV-002). Razón social, CUIT, logo,
/// dirección y contacto están en Configuracion: no se repiten acá.
model PerfilProveedor {
  TenantId           BigInt    @id
  Descripcion        String?   @db.VarChar(1000)
  /// Sucursal desde la que se reservan y facturan los pedidos B2B
  DepositoPedidosId  BigInt
  FechaActualizacion DateTime  @updatedAt
  Tenant             Tenant    @relation(fields: [TenantId], references: [Id])
  DepositoPedidos    Sucursal  @relation(fields: [DepositoPedidosId], references: [Id])
}
```

Migración: `Tenant.Tipo` arranca en `TIENDA` para todos los comercios existentes; `PlanSaaS.TipoComercio` arranca vacío.

### 5.2 Rutas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/perfil` | GET · PATCH | Administrador, comercio `PROVEEDOR` | `GET`: el perfil más los datos de `Configuracion` que muestra la pantalla. `PATCH { descripcion?, depositoPedidosId? }`. |
| `/api/admin/tenants` (existente) | GET · POST | Superadmin | Suma `tipo` al listado y el filtro `?tipo=`. |
| `/api/admin/tenants/[id]` (existente) | GET | Superadmin | `GET` devuelve el tipo. |
| `/api/admin/tenants` `PATCH` (existente, `action: "changePlan"`) | PATCH | Superadmin | No cambia el tipo y rechaza un plan de otro tipo. |
| `/api/admin/planes` (existente) | GET · POST · PATCH | Superadmin | Suma `tipoComercio` (el campo de la API se llama `TipoComercio`); `GET ?tipo=` filtra por tipo o sin tipo; `PATCH` responde 409 si el plan queda solo para un tipo y lo usan comercios del otro (R4, 1.1.6). |
| `registerTenant` (acción existente) | — | Superadmin | Recibe `tipo` y valida que el plan sea de ese tipo o sin tipo. |
| `/api/auth/me` (existente) | GET | Sesión | Sin cambios de código: ya devuelve el tenant completo, que ahora incluye `Tipo`. |

### 5.3 Reglas

1. **R1 — Tipo inmutable:** ningún endpoint, acción ni pantalla cambia `Tenant.Tipo` después del alta.
2. **R2 — Un solo lugar:** fuera de `src/lib/tenant/modulos.ts` y de `getAuthContext`, el código no pregunta por el tipo de comercio. Las pantallas y servicios del núcleo no tienen `if (tipo === "PROVEEDOR")` (regla 1 de §2.5 del borrador).
3. **R3 — La seguridad está en la API:** el menú y `ProtectRoute` solo ocultan; quien decide es `getAuthContext` con `tipoComercio`.
4. **R4 — Plan coherente:** un comercio solo puede tener un plan de su tipo o sin tipo, en el alta y en cada cambio de plan. Si el plan es de otro tipo, responde 400 "Ese plan es para proveedores" (o "…para tiendas"). Tampoco se puede marcar un plan solo para un tipo mientras lo usan comercios del otro: responde 409 "Este plan lo usan tiendas: no se puede marcar solo para proveedores" (o "Este plan lo usan proveedores: no se puede marcar solo para tiendas"); pasarlo a "para los dos" siempre se puede (1.1.6).
5. **R5 — Permisos coherentes:** el rol de un comercio solo puede tener claves de los módulos de su tipo. Un administrador de tienda no puede guardar un rol con `publicaciones:set`.
6. **R6 — Depósito de pedidos:** tiene que ser una sucursal **activa** del mismo comercio, validada con `src/lib/tenant/pertenencia.ts`. Cuando existan pedidos (spec 8), el depósito **no se puede cambiar ni desactivar** mientras tenga pedidos sin facturar o sin entregar, o cargas de preventista abiertas ([`STOCK-12`](../flujo-y-reglas.md#52-stock)): esa validación la suma la spec 8 en esta misma pantalla y en la de sucursales.
7. **R7 — Multi-tenant:** el perfil se lee y se guarda con el `tenantId` de la sesión, nunca del body.
8. **R8 — Sin cambios para las tiendas:** para un comercio `TIENDA`, el menú, las pantallas, el onboarding, el editor de roles y la API se comportan igual que antes.

### 5.4 Interfaz

- **Superadmin, alta (`/admin/tenants/new`):** campo "Tipo de comercio" (Tienda / Proveedor) antes del plan; la lista de planes se filtra por el tipo elegido.
- **Superadmin, listado (`/admin/tenants`):** columna "Tipo" y filtro por tipo.
- **Superadmin, ficha (`/admin/tenants/[id]`):** el tipo de solo lectura; el selector de plan muestra solo los planes de ese tipo o sin tipo.
- **Superadmin, planes (`/admin/planes`):** campo "Para" (Tiendas / Proveedores / Ambos).
- **Menú del proveedor:** sección **Proveedor** con "Perfil comercial" (`/portal-proveedor/perfil`). El resto del menú, igual que una tienda.
- **`/portal-proveedor/perfil`:** tarjeta de solo lectura con razón social, CUIT, logo, dirección y contacto (enlace "Editar en Configuración"); descripción (hasta 1.000 caracteres) y selector "Depósito de pedidos" con las sucursales activas. Botón "Guardar". Con la paleta de [DESIGN.md](../../../DESIGN.md).
- **Onboarding del proveedor:** paso "Perfil comercial" con la descripción y el depósito.
- **Editor de roles:** en un proveedor, los módulos de proveedor aparecen a medida que las specs los agregan; en una tienda, nunca.

### 5.5 Módulos de permisos que vienen (referencia)

Los permisos del borrador (§7.1) se implementan como módulos de tres niveles (`modulo:page`, `modulo:get`, `modulo:set`). **Esta spec no agrega ninguno** (Q3): cada spec agrega el suyo con su pantalla. La tabla fija los nombres para que no se elijan de nuevo en cada spec:

| Borrador | Módulo | Tipo | Spec que lo agrega |
|---|---|---|---|
| `MARKETPLACE_VER` / `MARKETPLACE_PEDIR` | `marketplace` | Tienda | 6 (aceptar la invitación) |
| `VINCULOS_GESTIONAR` | `vinculos` | Proveedor | 6 |
| `PUBLICACIONES_VER` / `PUBLICACIONES_EDITAR` | `publicaciones` | Proveedor | 7 |
| `PEDIDOS_B2B_VER` / `PEDIDOS_B2B_GESTIONAR` | `pedidos_b2b` | Proveedor | 8 |
| `REPARTO_CONFIGURAR` | `reparto` | Proveedor | 10 |
| `ENTREGAS_GESTIONAR` | `entregas` | Proveedor | 11 |
| `DEVOLUCIONES_GESTIONAR` | `devoluciones` | Proveedor | 13 |
| `COMUNICADOS_CREAR` | `comunicados` | Proveedor | 15 (también lo usan las promociones, spec 16) |

`_VER` pasa a `:page` y `:get`, y `_EDITAR`, `_GESTIONAR`, `_PEDIR` y `_CREAR` pasan a `:set`. Los permisos del módulo de calle (`PREVENTA_*`, `REPARTO_OPERAR`) se definen en sus specs (18 a 20). El de autoventa (`calle_autoventa`) lo define la spec 22.

---

## 6. Criterios de aceptación

```gherkin
Feature: El proveedor como tipo de comercio

  Scenario: Alta de un proveedor
    Given el superadmin en /admin/tenants/new
    When da de alta "Distribuidora Norte" con tipo Proveedor y el Plan Proveedor
    Then el comercio queda con Tipo PROVEEDOR
    And tiene un perfil comercial con "Casa Central" como depósito de pedidos

  Scenario: Las tiendas existentes no cambian
    Given un comercio dado de alta antes de esta spec
    Then su tipo es TIENDA
    And su menú, sus pantallas, su onboarding y sus roles son los de antes

  Scenario: El plan tiene que ser del tipo del comercio
    When el superadmin le asigna el Plan Proveedor a una tienda
    Then responde 400 "Ese plan es para proveedores"
    And el plan de la tienda no cambia

  Scenario: Un plan sin tipo sirve para los dos
    When el superadmin le asigna el Plan Ilimitado a un proveedor
    Then el cambio se guarda

  Scenario: El tipo no se cambia
    When el superadmin edita la ficha de un proveedor
    Then el tipo se ve pero no se puede editar
    And un PATCH con otro tipo no lo modifica

  Scenario: Menú del proveedor
    Given el administrador de un proveedor
    Then ve el menú de una tienda más la sección "Proveedor" con "Perfil comercial"

  Scenario: Una tienda no entra al portal del proveedor
    Given el administrador de una tienda
    Then no ve la sección "Proveedor"
    And si abre /portal-proveedor/perfil vuelve a /dashboard
    And GET /api/portal-proveedor/perfil responde 403 "Esta función es solo para proveedores"

  Scenario: Un proveedor no entra al Marketplace de compras
    Given una ruta de /api/marketplace que pide tipo TIENDA
    When la llama el usuario de un proveedor
    Then responde 403 "Esta función es solo para tiendas"

  Scenario: Completar el perfil comercial
    Given el administrador de un proveedor con las sucursales activas "Casa Central" y "Depósito Sur"
    When escribe la descripción y elige "Depósito Sur" como depósito de pedidos
    Then el perfil se guarda
    And la pantalla muestra la razón social y el CUIT de la configuración

  Scenario: Depósito que no corresponde
    When guarda como depósito una sucursal desactivada o de otro comercio
    Then responde 400 y el perfil no cambia

  Scenario: Solo el administrador edita el perfil
    Given un empleado de un proveedor
    When pide GET /api/portal-proveedor/perfil
    Then responde 403

  Scenario: Onboarding del proveedor
    Given un proveedor recién dado de alta
    When entra por primera vez
    Then el onboarding incluye el paso "Perfil comercial"
    And el de una tienda no lo incluye

  Scenario: Una tienda no guarda permisos de proveedor
    Given un módulo de permisos marcado solo para proveedores
    When el administrador de una tienda guarda un rol con una de sus claves
    Then responde 400 y el rol no cambia
    And el editor de roles de la tienda no muestra ese módulo
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`modulos.test.ts`) | Prefijos de pantalla, módulos de permisos y pasos de onboarding por tipo; una tienda conserva exactamente lo de hoy (R8). |
| Unitario (`getAuthUser.test.ts`, se amplía) | `tipoComercio`: pasa si coincide; 403 con el mensaje si no; también para el superadmin; el tipo sale de la consulta con caché. |
| Unitario (`src/lib/constants/permissions.test.ts`, nuevo) | Módulos con y sin `tipos`; claves permitidas por tipo. |
| API (`portal-proveedor/perfil/route.test.ts`) | Administrador sí, empleado no; tienda 403; R6 (sucursal desactivada, de otro comercio, inexistente); multi-tenant. Se suma a `permisos-rutas.test.ts`. |
| API (`roles`, `admin/tenants`, `admin/planes`, se amplían) | R4 y R5; el `PATCH` del tenant no cambia el tipo; el filtro `?tipo=`. |
| Acción (`register-tenant`) | Alta de proveedor con perfil y depósito; plan de otro tipo rechazado; alta de tienda igual que antes. |
| Guardia (`tipo-comercio-rutas.test.ts`, nuevo) | Recorre los archivos de `src/app/api/portal-proveedor` y `src/app/api/marketplace` y falla si alguno no llama a `getAuthContext` con el `tipoComercio` que le corresponde (D6). |
| Componente | El menú con y sin la sección Proveedor; el paso del onboarding; el editor de roles filtrado. |
| E2E | Fases 2 Onboarding y 10 Empleados y roles, sin cambios para la tienda. La fase propia del proveedor empieza en la spec 9. Toca schema, auth y permisos: corresponde la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/tenant src/lib/auth src/lib/constants src/app/api/portal-proveedor src/app/api/roles src/app/api/admin
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # Tenant.Tipo, PlanSaaS.TipoComercio y PerfilProveedor (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_tenant_proveedor` | `TipoTenant`, `Tenant.Tipo`, `PlanSaaS.TipoComercio`, `PerfilProveedor`. |
| `src/lib/tenant/modulos.ts` (nuevo) | D4: pantallas, módulos de permisos y pasos de onboarding por tipo. |
| `src/lib/auth/getAuthUser.ts` | Opción `tipoComercio` y tipo en el contexto (D6). |
| `src/lib/constants/permissions.ts` | `tipos` en las definiciones y claves por tipo (D7). |
| `src/lib/proveedor/perfil.ts` (nuevo) | Leer y guardar el perfil (R6, R7). |
| `src/lib/validations/perfilProveedor.schema.ts` (nuevo) | Zod del `PATCH`. |
| `src/app/api/portal-proveedor/perfil/route.ts` (nuevo) | GET y PATCH. |
| `src/app/(dashboard)/portal-proveedor/perfil/page.tsx` (nuevo) | La pantalla. |
| `src/app/actions/register-tenant.ts`, `admin/tenants/new`, `admin/tenants/[id]`, `admin/tenants` (página y API), `admin/planes` (página y API) | Tipo en el alta, el listado y la ficha; planes por tipo. |
| `Sidebar.tsx`, `ProtectRoute.tsx`, `onboarding/page.tsx`, `RolForm.tsx`, `api/roles/route.ts` | Consultan `modulos.ts` (en `api/roles/route.ts`, el tipo sale de `getAuthContext`). `routePermissions.ts` no se tocó. |
| `src/components/portal-proveedor/` (`PerfilComercialForm.tsx`, `usePerfilProveedor.ts`, `rutasSoloAdministrador.ts`) | Formulario del perfil (lo usan la pantalla y el onboarding), su hook y la lista de pantallas que ve solo el administrador (1.1.7). |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md): `getAuthContext` y `handleError` en las rutas, `createError.*` para lanzar, Zod en `src/lib/validations/`, ids `BigInt`, pertenencia de ids del body con `pertenencia.ts`, modales con `placement="center"` y `backdrop="opaque"`. Las pantallas del proveedor van en `src/app/(dashboard)/portal-proveedor/*` y sus componentes en `src/components/portal-proveedor/*` (regla 2 de §2.5 del borrador).

---

## 11. Límites

- **Siempre:** tests de que una tienda sigue igual (R8); test de guardia de las rutas por tipo; la suite completa de E2E al cerrar (toca schema, auth y permisos).
- **Preguntar antes:** agregar campos al perfil que no estén en D8; cambiar el comportamiento de `getAuthContext` fuera de la opción nueva; tocar los planes existentes en la base.
- **Nunca:** preguntar por el tipo fuera de `modulos.ts` y `getAuthContext` (R2); copiar pantallas de la tienda dentro de `portal-proveedor/`; repetir en el perfil datos de `Configuracion`; permitir cambiar el tipo de un comercio.

---

## 12. Preguntas resueltas (03/12/2026)

El usuario aprobó las cuatro propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | El borrador dice que el tipo se elige "al registrarse o desde el superadmin", pero hoy no hay registro público (E1). ¿El alta de proveedores la hace solo el superadmin? | **Sí, solo el superadmin**, como las tiendas hoy. Un registro público sería una spec aparte y serviría para los dos tipos. |
| Q2 | ¿Cómo evitamos que una tienda quede con el Plan Proveedor (o al revés)? El borrador dice "sin cambios de esquema". | **Una columna `PlanSaaS.TipoComercio`** (vacía = para los dos) y validarla en el alta y en cada cambio de plan (D3, R4). La otra opción es guardar el tipo dentro del JSON `Caracteristicas`, sin migración pero con menos control. |
| Q3 | ¿Agregamos ahora todos los permisos nuevos de §7.1 o cada spec agrega los suyos? | **Cada spec los suyos**, junto con su pantalla. Si se agregan ahora, el editor de roles del proveedor mostraría permisos que todavía no habilitan nada. Esta spec deja el mecanismo y fija los nombres (§5.5). |
| Q4 | El `PerfilProveedor` del borrador repite razón social, CUIT y logo, que ya están en `Configuracion` (E7). ¿Los sacamos del perfil? | **Sí:** el perfil los lee de `Configuracion` y la pantalla los muestra de solo lectura (D8, D9). Así no hay dos razones sociales que se puedan separar. Que el CUIT de un proveedor no se repita (para buscarlo por CUIT) lo decide la spec 6. |
