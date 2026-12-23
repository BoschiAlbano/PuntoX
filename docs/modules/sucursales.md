# 🏢 Sucursales (multi-sucursal) — PuntoX

**Actualizado:** 23 de diciembre de 2026 (transferencias de stock, por SPEC-STOCK-001; antes, localidad opcional de la sucursal, por SPEC-PROV-007; el depósito de pedidos no se desactiva, por SPEC-PROV-005)

Un comercio puede tener varios locales. El catálogo, los clientes y los proveedores son del comercio; el **stock, la caja, los comprobantes y el punto de venta de ARCA son de cada sucursal**. La historia de la implementación inicial está en [archivo/](../archivo/README.md).

---

## 1. Qué es de la sucursal y qué es del comercio

| De cada sucursal (`SucursalId`) | Del comercio (sin `SucursalId`) |
|---|---|
| `ArticuloStock` (stock por artículo) | `Articulo`, combos, marcas, rubros, unidades, listas de precios |
| `Caja`, `Movimiento`, `Gasto` | `Persona` / `Persona_Cliente` (clientes) |
| `Comprobante`, `FacturaElectronica`, `Contador` (numeración) | `Proveedor` |
| `Cheque`, `DepositoCheques`, `BajaArticulo`, `TransferenciaStock` (origen y destino) | `Configuracion`, roles y permisos |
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
- **No se puede desactivar** la sucursal principal, una con la caja abierta ni una con transferencias en camino (ver §5).
- **Depósito de pedidos** (comercio proveedor, [SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) D16): la sucursal que es el depósito de pedidos del perfil comercial no se desactiva ni se da de baja, haya o no pedidos: 400 "Es el depósito de pedidos: cambialo antes en el perfil" (en `DELETE /api/sucursales`, `PATCH` que desactiva y `DELETE` de `/api/sucursales/[id]`). Ver [pedidos-b2b.md](pedidos-b2b.md) y [portal-proveedor.md](portal-proveedor.md).
- **Localidad** (opcional, [SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) D3): el formulario suma "Localidad" con el buscador de localidades, la ayuda "Tus proveedores la usan para calcular cuándo te entregan" y "Quitar localidad"; la tabla la muestra bajo la dirección. Si la sucursal es la de entrega de un vínculo, el proveedor calcula la fecha de entrega con esa localidad; sin ella, con la del cliente en el proveedor. Ver [reparto.md](reparto.md).
- **Nombre repetido**: avisa si coincide con otra activa, inactiva o eliminada (`src/lib/sucursal/nombreDuplicado.ts`).
- **Límite del plan**: crear una sucursal o reactivar una inactiva controla el máximo del plan; las inactivas no cuentan.
- **Punto de venta de ARCA** por sucursal en Configuración › Fiscal.

## 5. Transferencias de stock (`/sucursales/transferencias`)

[SPEC-STOCK-001](../../Specs/portal-proveedores/transferencias-stock/spec.md). Mueve mercadería entre dos sucursales del comercio, en dos pasos: el stock **baja en el origen al enviar** y **sube en el destino al recibir**. En el medio está "en camino" y no se vende en ninguna.

| Paso | Desde qué sucursal | Qué hace |
|---|---|---|
| Borrador | Origen | Se arma y se edita. No toca el stock |
| Enviar | Origen | Descuenta todos los renglones o ninguno. Si no alcanza, 400 "Yerba: hay 5 disponibles" y sigue en borrador |
| Recibir | Destino | Suma lo que llegó, entre 0 y lo enviado. Se recibe una sola vez |
| Anular | Origen | Un borrador, sin efecto; una enviada devuelve todo al origen. Una recibida no se anula: se hace otra en sentido contrario |

- **Qué se transfiere:** artículos que descuentan stock y no son combos, hasta 300 por transferencia y con hasta 3 decimales.
- **Disponible:** stock menos lo reservado y lo que está en la calle, con `descontarDisponible()` de `src/lib/stock/disponible.ts`. Nunca deja stock negativo, aunque el artículo lo permita.
- **Diferencias:** lo que no llegó no vuelve a ningún stock. Queda en la transferencia, con la marca "Con diferencias" y su filtro. Si la mercadería aparece, se corrige editando el stock.
- **"Completar con lo que le falta al destino":** agrega los artículos en el mínimo o por debajo. Cantidad = mínimo − stock del destino − lo que ya está en camino, con tope en el disponible del origen. Lo que el origen no tiene se informa. No pisa lo ya cargado.
- **Quién ve qué:** cada sucursal ve lo que salió de ella y lo que le enviaron, no los borradores ajenos. El administrador puede ver las de todas.
- **Avisos:** al enviar y al anular, a los usuarios del destino con `transferencias:set` y a los administradores; al recibir con diferencias, a quien envió. Una enviada hace más de 2 días se marca "Pendiente hace 3 días".
- **Hoja A4** para quien lleva la mercadería, con una columna en blanco para lo recibido y firmas.
- **Sucursales:** no se desactiva ni se da de baja una con transferencias en camino: 400 "Tiene transferencias en camino: recibilas o anulalas antes".
- **Una sola sucursal activa:** la pantalla lo avisa y no deja crear.
- **Permiso propio:** módulo `transferencias` (`page`, `get`, `set`). Los roles que no son administrador hay que habilitarlos.

**Por dentro:** la lógica está en `src/lib/stock/transferencias.ts` y se puede usar dentro de otra transacción (`{ tx }`). El estado cambia primero, con una actualización condicional, así que una segunda llamada responde 409 y no toca el stock. Enviar toma los locks `transferencias:{comercio}:{sucursal}` compartidos; desactivar una sucursal toma el exclusivo. Consultas en `transferenciasConsultas.ts`, avisos en `transferenciasAvisos.ts` y PDF en `src/lib/stock/pdf/`. Pantallas en `src/components/sucursales/transferencias/`.

## 6. Analíticas por sucursal

El Dashboard muestra siempre la sucursal activa. Analíticas tiene un selector "Sucursal" con "Todas las sucursales" (ver [modules/analiticas.md](analiticas.md)).

## 7. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/sucursales` | GET · POST · DELETE | `sucursales:get` / `sucursales:set` | Listar (`?q=`, `?incluirInactivos=true`, `?incluirEliminadas=true`), crear, dar de baja (`?Id=`; no el depósito de pedidos, D16). Desde SPEC-PROV-007 el alta acepta `localidadId` (opcional; tiene que existir en el catálogo, si no 400 "La localidad no existe") y las respuestas suman `localidadId` y `localidad: { id, nombre, departamento, provincia }` |
| `/api/sucursales/[id]` | GET · PATCH · DELETE | `sucursales:get` / `sucursales:set` | Ver con su equipo, editar, activar/desactivar (no el depósito de pedidos, D16). PATCH acepta `localidadId` (número = la cambia, `null` = la quita, ausente = no la toca) |
| `/api/sucursales/cambiar` | POST | Sesión | Cambiar la sucursal activa |
| `/api/sucursales/transferencias/**` | GET · POST · PATCH | `transferencias:get` / `transferencias:set` | Transferencias de stock (§5). Detalle en [API.md](../API.md) |

## 8. Problemas comunes

| Síntoma | Qué revisar |
|---|---|
| El empleado entra y va a `/not-branches` | No tiene filas en `UsuarioSucursal`: asignarle una sucursal desde Empleados |
| 403 "No tienes acceso a la sucursal solicitada" | El header `x-sucursal-id` apunta a una sucursal no asignada (o de otro comercio) |
| No aparece stock de un artículo | No tiene registro en `ArticuloStock` para esa sucursal (se crea con la primera compra, al cargar stock o al recibir una transferencia) |
| No aparece "Recibir" en una transferencia | La sucursal activa no es el destino, o el rol no tiene `transferencias:set` |
| "Tiene transferencias en camino…" al desactivar | Recibirla desde el destino o anularla desde el origen |

## 9. Tests

`src/app/api/sucursales/**/route.test.ts`, `src/lib/sucursal/{verifyUserBranch,nombreDuplicado}.test.ts` (y la localidad de SPEC-PROV-007 en los tests de ruta, `SucursalForm.test.tsx` y la página), `src/lib/auth/getAuthContext.sucursal.test.ts`, `src/lib/analiticas/filtroSucursal.test.ts`, `src/components/sucursal/SucursalSelector.test.tsx`, `src/components/sucursales/SucursalForm.test.tsx`, `src/app/(dashboard)/sucursales/page.test.tsx` (mensaje de D16), hook `useSucursales`. Transferencias: `src/lib/stock/transferencias*.test.ts`, `src/lib/validations/transferenciaStock.schema.test.ts`, `src/app/api/sucursales/transferencias/**/route.test.ts`, `src/components/sucursales/transferencias/transferencias.test.tsx` y, contra PostgreSQL, `src/lib/stock/transferencias.concurrent.test.ts` (salteado sin `STOCK_DB_TESTS=1`). E2E: Fase 11 — `e2e/journey/10-sucursales.spec.ts`.
