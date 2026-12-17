# 🏢 Sucursales (multi-sucursal) — PuntoX

**Actualizado:** 17 de diciembre de 2026 (localidad opcional de la sucursal, por SPEC-PROV-007; el depósito de pedidos no se desactiva, por SPEC-PROV-005)

Un comercio puede tener varios locales. El catálogo, los clientes y los proveedores son del comercio; el **stock, la caja, los comprobantes y el punto de venta de ARCA son de cada sucursal**. La historia de la implementación inicial está en [archivo/](../archivo/README.md).

---

## 1. Qué es de la sucursal y qué es del comercio

| De cada sucursal (`SucursalId`) | Del comercio (sin `SucursalId`) |
|---|---|
| `ArticuloStock` (stock por artículo) | `Articulo`, combos, marcas, rubros, unidades, listas de precios |
| `Caja`, `Movimiento`, `Gasto` | `Persona` / `Persona_Cliente` (clientes) |
| `Comprobante`, `FacturaElectronica`, `Contador` (numeración) | `Proveedor` |
| `Cheque`, `DepositoCheques`, `BajaArticulo` | `Configuracion`, roles y permisos |
| `AuditoriaEmpleado` (opcional) | `Usuario` (se asigna a sucursales con `UsuarioSucursal`) |

## 2. Modelos

- **`Sucursal`**: nombre, dirección, teléfono, `EsPrincipal` (una por comercio), `EstaActiva`, `PuntoVentaAfip` (1–9998), `DomicilioFiscal` y, desde [SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) (migración `20261216200000_zonas_reparto`), `LocalidadId` **opcional** (→ `Localidad`, `RESTRICT`).
- **`UsuarioSucursal`**: qué sucursales puede usar cada usuario y cuál es la suya por defecto (`EsDefault`).

## 3. Sucursal activa

1. Al iniciar sesión, el usuario trabaja en su sucursal por defecto. Un empleado **sin sucursales asignadas** va a `/not-branches`.
2. El selector del header (`components/sucursal/SucursalSelector.tsx`) cambia la sucursal activa con `POST /api/sucursales/cambiar`, que verifica el acceso y la guarda como `EsDefault`.
3. El cliente agrega el header **`x-sucursal-id`** a cada `fetch` (`components/auth/sessionProvider.tsx`).
4. `getAuthContext` valida el header y devuelve `sucursalId`:
   - **Administrador y superadmin**: cualquier sucursal de **su** comercio (antes no se verificaba el comercio).
   - **Empleado**: solo las asignadas (`verifyUserBranchAccess`, `src/lib/sucursal/verifyUserBranch.ts`).
   - Si no corresponde: 403 "No tienes acceso a la sucursal solicitada".
5. Las rutas filtran por ese `sucursalId` lo que es de la sucursal (stock, caja, comprobantes, dashboard).

## 4. Administración de sucursales (`/sucursales`)

- Tabla con **Ver** (perfil con el equipo asignado), **Editar** y **Activar / Desactivar**; "Mostrar inactivos" permite reactivarlas. Formulario: `components/sucursales/SucursalForm.tsx`.
- **No se puede desactivar** la sucursal principal ni una con la caja abierta.
- **Depósito de pedidos** (comercio proveedor, [SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) D16): la sucursal que es el depósito de pedidos del perfil comercial no se desactiva ni se da de baja, haya o no pedidos: 400 "Es el depósito de pedidos: cambialo antes en el perfil" (en `DELETE /api/sucursales`, `PATCH` que desactiva y `DELETE` de `/api/sucursales/[id]`). Ver [pedidos-b2b.md](pedidos-b2b.md) y [portal-proveedor.md](portal-proveedor.md).
- **Localidad** (opcional, [SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) D3): el formulario suma "Localidad" con el buscador de localidades, la ayuda "Tus proveedores la usan para calcular cuándo te entregan" y "Quitar localidad"; la tabla la muestra bajo la dirección. Si la sucursal es la de entrega de un vínculo, el proveedor calcula la fecha de entrega con esa localidad; sin ella, con la del cliente en el proveedor. Ver [reparto.md](reparto.md).
- **Nombre repetido**: avisa si coincide con otra activa, inactiva o eliminada (`src/lib/sucursal/nombreDuplicado.ts`).
- **Límite del plan**: crear una sucursal o reactivar una inactiva controla el máximo del plan; las inactivas no cuentan.
- **Punto de venta de ARCA** por sucursal en Configuración › Fiscal.

## 5. Analíticas por sucursal

El Dashboard muestra siempre la sucursal activa. Analíticas tiene un selector "Sucursal" con "Todas las sucursales" (ver [modules/analiticas.md](analiticas.md)).

## 6. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/sucursales` | GET · POST · DELETE | `sucursales:get` / `sucursales:set` | Listar (`?q=`, `?incluirInactivos=true`, `?incluirEliminadas=true`), crear, dar de baja (`?Id=`; no el depósito de pedidos, D16). Desde SPEC-PROV-007 el alta acepta `localidadId` (opcional; tiene que existir en el catálogo, si no 400 "La localidad no existe") y las respuestas suman `localidadId` y `localidad: { id, nombre, departamento, provincia }` |
| `/api/sucursales/[id]` | GET · PATCH · DELETE | `sucursales:get` / `sucursales:set` | Ver con su equipo, editar, activar/desactivar (no el depósito de pedidos, D16). PATCH acepta `localidadId` (número = la cambia, `null` = la quita, ausente = no la toca) |
| `/api/sucursales/cambiar` | POST | Sesión | Cambiar la sucursal activa |

## 7. Problemas comunes

| Síntoma | Qué revisar |
|---|---|
| El empleado entra y va a `/not-branches` | No tiene filas en `UsuarioSucursal`: asignarle una sucursal desde Empleados |
| 403 "No tienes acceso a la sucursal solicitada" | El header `x-sucursal-id` apunta a una sucursal no asignada (o de otro comercio) |
| No aparece stock de un artículo | No tiene registro en `ArticuloStock` para esa sucursal (se crea con la primera compra o al cargar stock) |

## 8. Tests

`src/app/api/sucursales/**/route.test.ts`, `src/lib/sucursal/{verifyUserBranch,nombreDuplicado}.test.ts` (y la localidad de SPEC-PROV-007 en los tests de ruta, `SucursalForm.test.tsx` y la página), `src/lib/auth/getAuthContext.sucursal.test.ts`, `src/lib/analiticas/filtroSucursal.test.ts`, `src/components/sucursal/SucursalSelector.test.tsx`, `src/components/sucursales/SucursalForm.test.tsx`, `src/app/(dashboard)/sucursales/page.test.tsx` (mensaje de D16), hook `useSucursales`. E2E: Fase 11 — `e2e/journey/10-sucursales.spec.ts`.
