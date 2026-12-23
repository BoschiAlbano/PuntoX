# SPEC-CAJA-001 — Caracterización del código actual (T01 y T02)

**Fecha:** 10/12/2026 · Rama `Boschi-features-v1` · Sin cambios de producción.

Lo que hacen hoy el código de caja y los que escriben en ella, fijado con tests de caracterización. Los tests que fijan algo que la spec va a cambiar llevan el comentario `// Caracterización CAJA-001 T01|T02: comportamiento actual`. Cada tarea que cambie ese comportamiento actualiza esos tests con el visto bueno del líder.

**Tests:** +127 en T01 (`lock`, `buscarCajaAbierta`, `api/caja`, `crearVenta`, `crearCompra`) y +73 en T02 (`gastos`, `CtaCteCliente`, `proveedores/cta-cte`, `cobros/[id]`, `comprobantes`). Suite: 235 archivos, 2749 tests en verde; `tsc` y ESLint sin errores.

## 1. Locks y transacciones

- `bloquearClave()` (`src/lib/db/lock.ts`) usa `pg_advisory_xact_lock`: dura hasta el commit o el rollback y exige `tx`.
- Hoy lo llaman solo dos lugares:
  - la apertura de caja (`src/app/api/caja/route.ts:749` toma `caja:{tenant}:{sucursal|0}` y `:777` toma `caja-usuario:{tenant}:{usuario}`, en ese orden y antes de validar el body);
  - el contador (`src/lib/services/contadores.ts:32`, `contador:{tenant}:{tipo}`, sin sucursal).
- Todos los writers financieros escriben dentro de una transacción. **Ninguno** resuelve la caja adentro: `buscarCajaAbierta()` corre con el prisma global antes de la transacción, sin lock y sin volver a mirar si la caja sigue abierta.
- La venta confirma la base antes de llamar a ARCA (`crearVenta.ts:303` es la transacción; ARCA va en `:493-513`). Si ARCA rechaza, la venta queda confirmada.

## 2. Writers financieros

| Writer | Resuelve la caja (fuera) | Transacción | Lock hoy | Movimiento con `SucursalId` |
|---|---|---|---|---|
| Venta `crearVenta.ts` → `services/comprobantes.ts` | `:279` | `:303` | `contador:` | No (`services/comprobantes.ts:447`) |
| Venta diferida | — | `:303` | `contador:` | Sin Movimiento; **crea FormaPago si vienen en el payload** |
| Compra `crearCompra.ts` | `:69` | `:112` (30 s) | `contador:` | Sí |
| Nota de crédito | `nota-credito/route.ts:117` | `:127` | `FOR UPDATE` de la factura + `contador:` | No |
| Nota de débito | `nota-debito/route.ts:107` | `:114` | `contador:` | No |
| Cobro diferido `cobros/[id]` | `:78` | `:218` | ninguno (reclamo condicional de `Estado`) | Sí |
| Pago de cliente `CtaCteCliente` | `:276` | `:326` | `contador:` | No (`services/comprobantes.ts:997`) |
| Pago a proveedor `proveedores/cta-cte` | `:183` | `:213` | `contador:` (con sucursal `null`) | No (`:312`) |
| Gasto POST/PUT/DELETE `gastos` | `:231` / lee `Gasto.Caja` | `:268` / `:510` / `:388` | ninguno | Sin Movimiento |
| Cierre `PATCH /api/caja` | `:949` | `:997` (solo `updateMany`) | ninguno | — |

## 3. Endpoints que quitan permisos o accesos

Ninguno toma un lock advisory.

| Qué cambia | Endpoint | Transacción |
|---|---|---|
| Bloqueo/desbloqueo de usuario | `PATCH /api/empleados` (`empleados/route.ts:1370`) · `PATCH /api/admin/tenants/[id]/usuarios` (`:118`) · bloqueo por intentos (`lib/auth/intentosFallidos.ts:102`) | No |
| Baja de usuario | `DELETE /api/empleados` (`:1475`) | Sí |
| Rol del usuario | `PUT /api/empleados` (`:876`) · `POST /api/empleados` (`:406`) | Sí |
| Permisos del rol | `PATCH /api/roles` (`:261`); el JWT se refresca después y sin esperar (`:536`) | Sí |
| Baja de rol | `DELETE /api/roles` (`:554`); el control de usuarios asignados queda fuera de la transacción | Sí |
| Acceso a sucursal | `PUT /api/empleados` (`:1245`) · `POST /api/empleados` (`:795`) · `register-tenant.ts:254` | Sí |
| Comercio activo/vencido | `PATCH /api/admin/tenants` (`:226`) | No |
| Estado/baja de sucursal | `PATCH` y `DELETE /api/sucursales/[id]` (control de caja abierta con 400 y sin `TenantId` en el `count`) · `DELETE /api/sucursales` (`route.ts:202`, **sin control de caja abierta**) | No |

Latencia de la revocación: usuario, sucursal y suscripción se cachean 30 s y el JWT 60 s (`getAuthUser.ts:37,60,318-380`). Los permisos salen del JWT y la base solo se consulta si falta el permiso (`:208-240`).

## 4. Hallazgos para las tareas siguientes

| # | Hallazgo | Dónde | Lo resuelve |
|---|---|---|---|
| 1 | La venta diferida guarda las FormaPago que vengan en el payload y quedan huérfanas; después el cobro crea otras. | `services/comprobantes.ts:373-409` | T07 (rechazar antes de escribir) |
| 2 | El control de pendientes del cierre cuenta las de todo el comercio, sin sucursal. | `caja/route.ts:966-981` | T12 |
| 3 | El cierre sin sucursal o sin acceso busca `SucursalId` null, sin 403; cierra cajas abiertas por otro usuario. | `caja/route.ts:949` | T12/T14 |
| 4 | `DELETE /api/sucursales` da de baja con caja abierta; `[id]` responde 400 (la spec pide 409). | `sucursales/route.ts:202`, `[id]/route.ts:173,277` | T05B |
| 5 | Caja leída fuera de la transacción y escrituras solo por `Id`: se puede escribir en una caja cerrada entre medio. | todos los writers | T06–T11 |
| 6 | `tipoPago` fuera de 1..5 aceptado en compra (`compra.schema.ts:27`) y gastos (`z.number()`); con 0 o 99 crea FormaPago y DetalleCaja sin sumar a ningún acumulador. | compra, gastos | T08/T11 |
| 7 | Gasto a cuenta corriente sin acreedor; PUT/DELETE de gasto sin sucursal, sin autor ni lock. | `gastos/route.ts` | T11 (CAJA-PAY-01) |
| 8 | Cuenta corriente sumada como entrada/salida de caja (`TotalEntradaCtaCte`, DetalleCaja, `totalCaja` del resumen, cobranza del dashboard). | writers, `caja/route.ts`, `dashboard/page.tsx:83-89` | T13 (el agregado la separa) |
| 9 | `Movimiento.SucursalId` falta en venta, notas, recibo y pago a proveedor. | ver tabla 2 | T07–T09 |
| 10 | Pago de cliente y a proveedor piden `clientes:set` / `proveedores:set`, no `caja:set`. El plan aprobado pide `caja:set` + permiso de dominio. | `CtaCteCliente`, `proveedores/cta-cte` | T09 |
| 11 | Recibo tipo 7: `POST /api/comprobantes` crea `FormaPago_CtaCte` para el medio 4; `POST /api/CtaCteCliente` no. | `services/comprobantes.ts:395` vs `:963` | Coordinar con CTA (CTA-PAY-02) |
| 12 | El cobro diferido que cambia de cliente deja el crédito al nuevo y la factura al viejo; el reclamo no filtra tenant ni sucursal. | `cobros/[id]/route.ts:191-242` | T10B |
| 13 | `Caja.Ganancia` siempre vale 0 (solo se escribe al abrir) y llega al mail de cierre y a Analíticas. `calcularGananciaVentasCaja` es ganancia bruta (incluye remitos y ventas a crédito). | `caja/route.ts:816`, `emailCierre.ts`, `analiticas/complementarios` | T17 (no mostrar 0 como ganancia); Analytics decide |
| 14 | `resumenDia` usa la hora del servidor (UTC) e ignora la sucursal; su único consumidor (`CajaActual.tsx:104`) no lee el dato. No existe `useResumenDiaQuery`. | `caja/route.ts:458-620`, `useCaja.ts:188` | T13/T16 (retirar o corregir) |
| 15 | Movimientos, gastos y DetalleCaja de la caja se devuelven truncados a 50 sin avisar. | `GET /api/caja` | T13 |
| 16 | Duda sin verificar: la segunda búsqueda de `buscarCajaAbierta` usa `SucursalId: { not: x }`, que en SQL excluye las cajas con sucursal null. | `buscarCajaAbierta.ts` | T06 / T18 |

## 5. Pendientes y estado fiscal

- El control de pendientes del cierre usa solo `Comprobante_Factura.Estado = PENDIENTE` (facturas A/B/C, no eliminadas). `FacturaElectronica.Estado` no participa en el cierre ni en el cobro.
- La cuenta corriente se distingue del diferido solo por cómo se construye:
  - **diferido:** `PENDIENTE`, sin caja ni Movimiento;
  - **cuenta corriente:** FormaPago tipo 4 con `FormaPago_CtaCte` y la factura `CONFIRMADO`.

  No hay un clasificador explícito; lo arma T12/T13.
