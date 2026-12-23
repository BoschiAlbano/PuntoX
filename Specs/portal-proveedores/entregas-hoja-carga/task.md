# Tareas — SPEC-PROV-008: entregas, hoja de carga y cobro de lo entregado

Fase 3 SDD. Spec: [spec.md](spec.md) v1.5.2 · Plan técnico: [plan.md](plan.md) aprobado por Albano el 17/12/2026 (PD1 a PD12; PQ1 a PQ5 = D19 a D23 de la spec).

**Estado:** 🟢 cerrada el 18/12/2026 (plan y tareas aprobados el 17/12/2026).
**Base:** `master` en `d7b39de` (hasta COMP-003 integrada).
**Migración:** una (T01). Se aplica en la base de prueba solo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.
**Concurrencia:** se suma un caso al test de pedidos (`PEDIDOS_DB_TESTS=1`); se corre al cerrar, con autorización.

**Fases E2E afectadas:** la 14 suma los pasos de PQ5. Caja, ventas (NC), clientes (cuenta corriente) y la bandeja de pedidos tienen que seguir en verde.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests. El Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `prisma/schema.prisma` y la migración → T01;
  - `pedidos/estado.ts` (+ test) y los textos de estado → T02;
  - `permissions.ts`, `modulos.ts`, `routePermissions.ts`, `Sidebar.tsx` (+ tests) → T03;
  - `src/lib/stock/bajas.ts` → T04;
  - `src/lib/entregas/carga.ts` y `hoja.ts` → T05;
  - `src/lib/entregas/parada.ts` (marcar, corregir y local) → T06;
  - `src/lib/entregas/pendientes.ts` y `anular.ts` → T07;
  - `src/app/api/portal-proveedor/entregas/**` → T08;
  - `PATCH /api/portal-proveedor/pedidos` (ANULAR), `pedidos/desde-factura`, `/api/caja/pendientes-entregas` → T09;
  - impresión (PDF A4 y ticket) → T10;
  - `src/app/(dashboard)/portal-proveedor/entregas/**` y `components/portal-proveedor/entregas/*` → T11;
  - detalle del pedido del proveedor, Mis pedidos y su detalle, Caja › Cobros "Pendientes de entregas", "Enviar a entregas" en el detalle del comprobante → T12;
  - `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` → los integra el Líder.
- **R1:** una parada, una transacción. **R2:** el estado solo con `transicionarPedido()`. **R9 y R12:** se marca una vez. **CAJA-3 y CAJA-6:** la caja del depósito o un pendiente.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod y una línea en `docs/API.md` (T14).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-008-T01 | Esquema y migración | — |
| PROV-008-T02 | Estados nuevos y transiciones T11 a T17 (+ T13b) | T01 |
| PROV-008-T03 | Módulo `entregas`: permisos, ruta y menú | — |
| PROV-008-T04 | `registrarBaja()` en el núcleo | T01 |
| PROV-008-T05 | Carga y hoja: armar, agregar, quitar, ordenar, salir, cerrar, total por artículo y monto a cobrar | T02 |
| PROV-008-T06 | Parada: marcar, cobro, NC o devolución, baja, vencimiento, corregir y entregar en el local | T02, T04 |
| PROV-008-T07 | Pendientes para la caja y anular | T06 |
| PROV-008-T08 | Rutas de entregas (lista, cargas, paradas y local) | T03, T05, T06 |
| PROV-008-T09 | Rutas: anular, desde factura y pendientes para la caja | T07 |
| PROV-008-T10 | Impresión de la hoja (A4 y ticket) | T05 |
| PROV-008-T11 | Pantallas de entregas y cargas | T08, T10 |
| PROV-008-T12 | Pedido, Mis pedidos, Caja › Cobros y "Enviar a entregas" | T09 |
| PROV-008-T13 | E2E: fase 14, concurrencia y suite completa | T11, T12 |
| PROV-008-T14 | Documentación y cierre | T13 |

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma` y `prisma/migrations/…_entregas/migration.sql`.
- **Qué:** PD1.
- **Aceptación:** `prisma generate` sin errores y la migración aditiva. El Líder la aplica con autorización y no queda drift.
- ✅ **Hecha 17/12/2026.** Esquema (enums, `Reparto`, `ParadaReparto`, `PendienteCaja`, campos de `PedidoB2B`, `DetallePedidoB2B`, `PerfilProveedor` y `BajaArticulo`) y migración `20261217180000_entregas` escritos y aditivos (solo `ADD VALUE`, `ADD COLUMN`, `CREATE`); `prisma generate` sin errores. Sin aplicar: la aplica el Líder.

### Tarea 2 — Estados y transiciones

✅ **Hecha 17/12/2026.** T11 a T17 (con T13b) en `TRANSICIONES`; `transicionarPedido()` acepta `hacia` para las acciones con dos destinos (T12, T16; sin él, 500). Textos y chips de los estados nuevos en `estado.ts`, la bandeja, Mis pedidos y los filtros Zod. `ESTADOS_PEDIDO_CERRADOS` suma `ENTREGADO`, `ENTREGADO_PARCIAL` y `ANULADO`. La caracterización de `resumenPedido()` y `textoEstado()` ya existía en `estado.test.ts`.

- **Archivos:** `src/lib/pedidos/estado.ts` (+ tests) y los textos de estado que use la bandeja y Mis pedidos.
- **Qué:** PD2. Antes, una caracterización de `resumenPedido()` y `textoEstado()`.
- **Aceptación:**
  - cada fila nueva acepta su origen y rechaza el resto con 409;
  - el test de escrituras sigue en verde;
  - las pantallas existentes muestran los textos nuevos.

### Tarea 3 — Módulo `entregas`

✅ **Hecha 17/12/2026.** Módulo `entregas` (page/get/set, solo PROVEEDOR) entre `pedidos_b2b` y `reparto`; ruta `/portal-proveedor/entregas` y "Entregas" en el menú (entre Pedidos y Reparto). Conteos: proveedor 21 módulos / 60 claves. `modulos.ts` no cambió: deriva de las definiciones.

- **Archivos:** `permissions.ts`, `modulos.ts`, `routePermissions.ts` y `Sidebar.tsx` (+ tests, `RolForm.test`).
- **Qué:** `entregas:page`, `entregas:get` y `entregas:set`, solo para proveedores; la ruta `/portal-proveedor/entregas`; "Entregas" en el menú.
- **Aceptación:** los conteos de módulos y claves actualizados en sus tests.

### Tarea 4 — `registrarBaja()`

✅ **Hecha 17/12/2026.** `src/lib/stock/bajas.ts` con `registrarBaja()` y los textos `MOTIVO_BAJA_ROTURA_REPARTO` y `MOTIVO_BAJA_VENCIDO_REPARTO`; motivo buscado sin distinguir mayúsculas o creado; el stock baja sin exigir disponible (puede quedar negativo); combos por componentes. 13 tests nuevos en `bajas.test.ts`.

- **Archivos:** `src/lib/stock/bajas.ts` (+ test).
- **Qué:** PD3.
- **Aceptación:**
  - motivo existente o nuevo;
  - stock de la sucursal;
  - un artículo que no descuenta;
  - un combo;
  - usuario y responsable;
  - multi-tenant.

### Tarea 5 — Carga y hoja

✅ **Hecha 17/12/2026.** `carga.ts` (lista de "Para entregar", armar, agregar, quitar, ordenar, "Salió", `cerrarCargaSiCorresponde()`, número y `montosACobrar()`) y `hoja.ts` (`datosHojaDeCarga()`), con 88 tests. Las operaciones reciben el `tx` del llamador (la ruta abre la transacción); carga bloqueada con `FOR UPDATE`; el estado anterior de quitar sale del evento `ARMAR_CARGA`.

- **Archivos:** `src/lib/entregas/carga.ts` y `hoja.ts` (+ tests).
- **Qué:** PD4 y PD5, y los datos de la hoja de PD11 (sin el PDF).
- **Aceptación:**
  - número correlativo;
  - orden inicial;
  - R7 y R13;
  - quitar devuelve al estado previo;
  - el cambio de fecha deja `FECHA_ENTREGA` y su aviso;
  - el total por artículo;
  - el monto a cobrar desde el estado de la cuenta corriente;
  - el cierre automático.

### Tarea 6 — Parada

✅ **Hecha 17/12/2026.** `src/lib/entregas/parada.ts` con `marcarParada()`, `corregirParada()`, `entregarEnLocal()` y `recepcionDeLaTienda()` (hoy "sin recepción"); una transacción por parada (R1), actualización condicional (R9) y NC o devolución dentro de la transacción con `acreditarComprobante(tx, …)` (sin tocar `acreditar.ts`). Sin la caja del depósito o con la factura sin CAE, la NC y el cobro quedan como `PendienteCaja`. 53 tests nuevos en `parada.test.ts`.

- **Archivos:** `src/lib/entregas/parada.ts` (+ tests).
- **Qué:** PD6 y PD7, y corregir (PQ3).
- **Aceptación:** los escenarios de §6, salvo los de la recepción de la tienda (PQ1):
  - entregado y cobrado (factura "Pagada" aunque haya deuda anterior);
  - pago parcial;
  - cobro mayor (dos recibos);
  - contra entrega no cobrado (vence ese día);
  - cuenta corriente no cobrada;
  - parcial por rotura (NC más baja);
  - parcial por faltante (sin baja);
  - parcial con presupuesto (devolución);
  - sin caja (pendientes);
  - factura sin CAE (esperando ARCA);
  - marcar dos veces (409);
  - R1 (si falla la NC, no queda nada);
  - entrega en el local (entregado, parcial, sin caja y R12).

### Tarea 7 — Pendientes y anular

✅ **Hecha 17/12/2026.** `pendientes.ts` (`listarPendientes()`, `resolverPendiente()` y los helpers de NC y cobro que comparte con anular) y `anular.ts` (`anularPedido()`), con 54 tests. Resolver emite la NC con su baja o el recibo aplicado a la factura en una transacción; sin la caja del depósito, 400; dos veces, 409; "Esperando ARCA" se calcula al leer. Se exportaron de `parada.ts` los helpers internos que usan (sin cambiar su lógica).

- **Archivos:** `src/lib/entregas/pendientes.ts` y `anular.ts` (+ tests).
- **Qué:** PD8 y PD9.
- **Aceptación:**
  - resolver emite la NC (con su baja) o el recibo aplicado a la factura;
  - sin la caja de esa sucursal, 400;
  - resolver dos veces, 409;
  - esperando ARCA;
  - anular desde `FACTURADO` y desde `NO_ENTREGADO`, con y sin caja.

### Tarea 8 — Rutas de entregas

✅ **Hecha 17/12/2026.** Rutas `entregas` (lista), `entregas/cargas` (GET, POST y PATCH), `entregas/paradas` (PATCH: marcar y `CORREGIR`) y `entregas/local` (POST), con `entregas.schema.ts` y 86 tests de ruta (con el de impresión de T10 en la misma carpeta). La NC emitida se envía a ARCA después del commit (`respuestaEntrega.ts`), con el bloque `fiscal` en la respuesta. Las rutas piden `entregas:get` o `entregas:set`; la NC y el cobro piden `ventas:set` dentro de `parada.ts` (si falta o no hay caja, quedan como pendientes de la caja, D15). Líneas sumadas a `docs/API.md`.

- **Archivos:** `src/app/api/portal-proveedor/entregas/route.ts`, `cargas/route.ts`, `paradas/route.ts` y `local/route.ts` (+ tests), y `src/lib/validations/entregas.schema.ts`.
- **Qué:** §5.2: la lista con filtros y `formaEntrega=RETIRO`; las cargas con `GET`, `POST` y `PATCH`; las paradas con `PATCH`, incluido `CORREGIR`; y el local.
- **Aceptación:**
  - permisos `entregas` (y `ventas:set` cuando hay NC o cobro);
  - solo comercios proveedor;
  - multi-tenant;
  - los errores del dominio con su status;
  - el Líder suma los casos a los tests de permisos y de tipo de comercio.

### Tarea 9 — Rutas: anular, desde factura y pendientes

- **Archivos:** `src/app/api/portal-proveedor/pedidos/route.ts` (`ANULAR`), `pedidos/desde-factura/route.ts` y `src/app/api/caja/pendientes-entregas/route.ts` (+ tests).
- **Qué:** PD8, PD9 y PD10.
- **Aceptación:**
  - permisos;
  - un pedido por factura;
  - solo facturas, presupuestos o remitos a un cliente identificado;
  - resolver con la caja de la sucursal activa.

✅ **Hecha 17/12/2026.** `PATCH /api/portal-proveedor/pedidos` con `ANULAR` (`pedidos_b2b:set` + `ventas:set`; la NC va a ARCA después del commit con el bloque `fiscal`), `POST …/pedidos/desde-factura` (`entregas:set`; suma la fila T4 `ENVIAR_A_ENTREGAS` en `estado.ts`) y `GET`/`PATCH /api/caja/pendientes-entregas` (`caja:get` / `ventas:set`, con la caja de la sucursal activa). Schemas en `entregas.schema.ts` y `pedido.schema.ts`; helper de ARCA en `src/lib/entregas/fiscalNc.ts`; tests de ruta y líneas en `docs/API.md`.

### Tarea 10 — Impresión de la hoja

- **Archivos:** `src/app/api/portal-proveedor/entregas/cargas/[id]/imprimir/route.ts` y el documento PDF y la vista ticket de la hoja (+ tests).
- **Qué:** PD11.
- **Aceptación:**
  - el PDF A4 con el total por artículo y las paradas, con "Cobrar $…";
  - el ticket de 80 mm;
  - permisos y multi-tenant.

✅ **Hecha 17/12/2026.** Ruta `GET …/cargas/[id]/imprimir?formato=a4|ticket&orden=rubro|ubicacion` (`entregas:get`, solo PROVEEDOR; 404 si la carga no es del comercio; 400 con formato u orden inválidos). A4: PDF con `@react-pdf/renderer` (`src/lib/entregas/pdf/HojaCargaA4.tsx`), `inline; filename="hoja-de-carga-N.pdf"`. Ticket de 80 mm: HTML de impresión (`htmlTicketHoja.ts`, `@page 80mm auto` y `window.print()`), como el ticket de comprobantes, porque un PDF de ancho fijo no se ajusta al alto de la tira (react-pdf la corta en varias páginas). "Cobrar $…" / "Anticipado" / "Pagado".

### Tarea 11 — Pantallas de entregas

✅ Hecha 17/12/2026.

- **Archivos:** `src/app/(dashboard)/portal-proveedor/entregas/**` y `src/components/portal-proveedor/entregas/*` (+ tests).
- **Qué:** PD12:
  - "Para entregar", con selección masiva y "Armar carga";
  - "Para retirar", con "Entregar en el local";
  - "Cargas";
  - el detalle de la carga (Carga y Paradas, subir y bajar, quitar, imprimir y "Salió");
  - "Cerrar carga", con totales por medio y cada fila confirmada por separado.
- **Aceptación:**
  - modales con `placement="center"`, `backdrop="opaque"` y `motionProps`;
  - el aviso del cobro mayor ("La factura debe $124.630: los $5.370 restantes van a cuenta").

### Tarea 12 — Pedido, Mis pedidos, Caja y POS

- **Archivos:**
  - el detalle del pedido del proveedor (`components/portal-proveedor/pedidos/*`);
  - Mis pedidos y su detalle (`components/marketplace/pedidos/*`);
  - Caja › Cobros (pestaña "Pendientes de entregas");
  - `ComprobanteDetalleScreen.tsx` ("Enviar a entregas").
- **Qué:** PD12: la carga, la parada, el estado de pago, "Anular pedido", "Entregar en el local", los pendientes, los estados nuevos en la tienda y "El proveedor va a emitir una NC por 2 cajas".
- **Aceptación:** tests de componente por pantalla; los estados de las specs 8 a 10 no cambian.

✅ **Hecha 17/12/2026.**

### Tarea 13 — E2E: fase 14, concurrencia y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts` y `src/lib/pedidos/pedidos.concurrent.test.ts` (la marca doble).
- **Criterios de aceptación:**
  - PQ5;
  - la fase 14 en verde dos veces;
  - la concurrencia en verde, con autorización;
  - la suite completa en verde.

✅ **Hecha 18/12/2026.**

- **Fase 14:** 14.27 a 14.33; 46/46 dos veces seguidas (21,8 y 22,2 min), antes de las correcciones de abajo.
- **Concurrencia:** 35/35 en 1314 s, con autorización de Albano (18/12/2026).
- **Correcciones que salieron de la validación:** bloqueo de la numeración antes de leer lo pendiente, control de estado al corregir una parada, cheque como medio y "Entregar en el local" en el detalle del pedido. Después, unitarios: 8961 pasaron, 133 salteados.
- **Suite completa, con las correcciones:** 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26.

### Tarea 14 — Documentación y cierre

- **Archivos:**
  - `docs/modules/entregas.md` (nuevo), `pedidos-b2b.md`, `caja.md`, `clientes.md` y `ventas.md`;
  - `docs/API.md`, `CHANGELOG`, `ROADMAP`, `ESTADO_ACTUAL` y `TESTING`;
  - `flujo-y-reglas.md` (T13b, si se aprueba PQ3);
  - `spec.md` cerrada, `plan.md` y `task.md` cerrados, y la fila 11 de `Specs/portal-proveedores/README.md`.
- **Aceptación:** solo Markdown; las rutas y los textos se verifican contra el código.

✅ **Hecha 18/12/2026.**
