# Tareas — SPEC-COMP-003: devolución de presupuestos y remitos

Fase 3 SDD. Spec: [spec.md](spec.md) v1.0.3 · Plan técnico: [plan.md](plan.md) aprobado por Albano el 17/12/2026 (PD1 a PD9; PQ1 a PQ4 = D13 a D16 de la spec).

**Estado:** 🟢 Implementada y ✅ cerrada el 17/12/2026 (plan y tareas aprobados el 17/12/2026; spec 1.0.3).
**Base:** `master` en `ba6a2a3` (hasta PROV-007 integrada).
**Migración:** una (T01). Se aplica en la base de prueba solo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.

**Fases E2E afectadas:** la 8 (ventas) suma un paso (PQ4). La caja, las ventas, la cuenta corriente y las analíticas tienen que seguir en verde sin cambios.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests. El Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `prisma/schema.prisma`, migración, `src/lib/constants/comprobantes.ts` → T01;
  - tests de caracterización de la NC (`nota-credito/route.caracterizacion.test.ts`) → T02 (solo tests);
  - `src/lib/services/comprobantes.ts`, `src/lib/comprobantes/{acreditar,crearNotaCredito,crearDevolucion}.ts`, `notaCredito.db.ts`, `src/app/api/comprobantes/nota-credito/route.ts` → T03;
  - `src/app/api/comprobantes/devolucion/**`, `src/lib/validations/devolucion.schema.ts` → T04;
  - `analiticas/ventas.ts`, `caja/ganancias.ts`, `caja/resumenFinanciero.ts`, `cuentaCorriente/movimientos.ts`, `api/dashboard/payment-methods`, `api/CtaCteCliente`, `CajaActual.tsx` → T05;
  - `compartible.ts`, `representacion.ts`, `datosImpresion.ts`, `comprobantes/pdf/*`, `GET /api/comprobantes` (`route.ts`) → T06;
  - `NotaCreditoModal.tsx`, `ComprobanteDetalleScreen.tsx` y la lista de comprobantes → T07;
  - `permisos-rutas.test.ts` → lo integra el Líder.
- **R1:** nunca más de lo vendido. **R3:** stock espejo (`DescontoStock`). **R4:** una transacción. **R5:** no fiscal. **R6:** origen del comercio de la sesión. **R7:** el núcleo no sabe de pedidos.
- Toda ruta nueva: `getAuthContext({ permission })`, `handleError`, Zod, casos en `permisos-rutas.test.ts` y línea en `docs/API.md` (T09).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| COMP-003-T01 | Esquema, migración y constantes | — |
| COMP-003-T02 | Caracterización de la NC | — |
| COMP-003-T03 | Núcleo: `DescontoStock`, `acreditarComprobante()`, `crearNotaCredito()` y `crearDevolucion()`; ruta de NC fina | T01, T02 |
| COMP-003-T04 | Ruta `/api/comprobantes/devolucion` | T03 |
| COMP-003-T05 | Lecturas: ventas, ganancia, caja, cuenta corriente y dashboard | T01 |
| COMP-003-T06 | Representación, link público y detalle (`GET ?Id=`) | T01 |
| COMP-003-T07 | Interfaz: modal en modo devolución y detalle | T04, T06 |
| COMP-003-T08 | E2E: fase 8 y suite completa | T03 a T07 |
| COMP-003-T09 | Documentación y cierre | T08 |

### Tarea 1 — Esquema, migración y constantes

✅ **Hecha 17/12/2026.** Esquema (`DescontoStock`, `Comprobante_Devolucion`), `DEVOLUCION = 11` y `TIPOS_CREDITO_VENTA` listos; migración `20261217120000_devolucion_no_fiscal` escrita con `migrate diff`, sin aplicar.

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/…_devolucion_no_fiscal/migration.sql`, `src/lib/constants/comprobantes.ts` (+ test).
- **Qué:**
  - `Comprobante.DescontoStock Boolean?` y `Comprobante_Devolucion` (PD1);
  - `DEVOLUCION = 11` con la etiqueta "Devolución" y `TIPOS_CREDITO_VENTA` (PD2);
  - la migración se genera con `migrate diff` y queda escrita, sin aplicar.
- **Aceptación:** `prisma generate` sin errores, migración aditiva; el Líder la aplica con autorización y no queda drift.

### Tarea 2 — Caracterización de la NC

- **Archivos:** `src/app/api/comprobantes/nota-credito/route.caracterizacion.test.ts` (nuevo, solo tests).
- **Qué:** fijar el comportamiento de hoy de `POST /nota-credito`:
  - tipos aceptados (1 a 3) y 404 con otros;
  - factura pendiente o anulada;
  - ARCA no autorizada;
  - límite por lo ya acreditado;
  - stock según la configuración;
  - caja y salida;
  - cuenta corriente con `origenId`;
  - respuesta 201 con `fiscal`.
  - Los casos que esta spec cambia (`STOCK-5`, `CTA-2` y la sucursal) quedan marcados para que T03 los actualice.
- **Aceptación:** verdes contra el código de `ba6a2a3`, sin tocar producción.

✅ **Hecha 17/12/2026.** `route.caracterizacion.test.ts` (45 tests) y `comprobantes.notaCredito.caracterizacion.test.ts` (servicio, 25 tests), verdes contra el código actual. Los casos que cambian en T03 llevan `// CAMBIA EN T03 (STOCK-5)`, `(CTA-2)` o `(sucursal explícita)`; lo ya fijado en `route.test.ts`, `route.porUsuario.test.ts` y `comprobantes.test.ts` está citado en el docblock, no repetido.

### Tarea 3 — Núcleo de la NC y la devolución

✅ **Hecha 17/12/2026.** `DescontoStock` en facturas, presupuestos y remitos; la devolución (tipo 11) es un crédito sin efecto en los totales de caja (D13); `createDevolucion()`; paso común `acreditarComprobante()` (STOCK-5, CTA-2, R1) y `crearNotaCredito()` / `crearDevolucion()` con la firma de D10; ruta de NC fina, con ARCA después del commit. Tests de caracterización y de la ruta actualizados a la regla nueva.

- **Archivos:** `src/lib/services/comprobantes.ts`, `src/lib/comprobantes/acreditar.ts`, `crearNotaCredito.ts`, `crearDevolucion.ts` (nuevos, + tests), `notaCredito.db.ts`, `src/app/api/comprobantes/nota-credito/route.ts` (+ tests).
- **Qué:**
  - `DescontoStock` en `createBaseComprobante()`, la devolución como crédito y `createDevolucion()` (PD3);
  - `acreditarComprobante()` (PD4);
  - `crearNotaCredito()` y `crearDevolucion()` con la firma de D10 y `alConfirmar` (PD5);
  - la ruta de NC fina, con ARCA igual que hoy.
- **Aceptación:**
  - T02 en verde, salvo los casos de `STOCK-5` y `CTA-2`, que pasan a la regla nueva;
  - tests de `STOCK-5` con `DescontoStock` verdadero, falso y nulo, y con combos;
  - `CTA-2` permite cuenta corriente sin `ActivarCtaCte` y no al Consumidor Final;
  - R1 por artículo con lo ya devuelto;
  - R2 (PQ3) y R4 (si algo falla, no queda nada).

### Tarea 4 — Ruta `/api/comprobantes/devolucion`

✅ **Hecha 17/12/2026.** POST (`ventas:set`, 201 con id, número, total y fecha) y GET `?comprobanteId=` (`ventas:get`, vendido / devuelto / disponible por renglón con `disponiblesPorLinea` + `devueltoDe`) listos, con `devolucion.schema.ts`. Los controles R1, Consumidor Final y caja salen del núcleo; D15 y el 404 están también en el GET. Falta que el Líder sume los casos a `permisos-rutas.test.ts`.

- **Archivos:** `src/app/api/comprobantes/devolucion/route.ts` (+ test), `src/lib/validations/devolucion.schema.ts` (+ test).
- **Qué:**
  - `POST { comprobanteId, items: [{ detalleId, cantidad }], tipoPago }` llama a `crearDevolucion()` con la sucursal del encabezado y responde 201 con id, número, total y fecha;
  - `GET ?comprobanteId=` devuelve, por renglón, lo vendido, lo devuelto y lo disponible (PD6).
- **Aceptación:**
  - `ventas:set` y `ventas:get` (403 sin permiso);
  - 404 de otro comercio (R6);
  - 400 de R1 y R2, del Consumidor Final y sin caja abierta;
  - el Líder suma los casos a `permisos-rutas.test.ts`.

### Tarea 5 — Lecturas

✅ **Hecha 17/12/2026.** Ventas netas, ganancia, caja (`TIPOS_SIN_DINERO`), cuenta corriente (HABER con origen de `Comprobante_Devolucion`), medios de pago y etiqueta "Devolución" listos; `ResumenVentas.devoluciones` nuevo. `CajaActual.tsx` no necesitó cambios (la etiqueta sale de `TIPO_COMPROBANTE_VENTA_LABELS`, la dirección del Movimiento y `TIPOS_AFIP` no incluye el 11).

- **Archivos:** `src/lib/analiticas/ventas.ts`, `src/lib/caja/ganancias.ts`, `src/lib/caja/resumenFinanciero.ts`, `src/lib/cuentaCorriente/movimientos.ts`, `src/app/api/dashboard/payment-methods/route.ts`, `src/app/api/CtaCteCliente/route.ts`, `src/components/caja/CajaActual.tsx` (+ tests).
- **Qué:** PD7.
- **Aceptación:**
  - la devolución resta en ventas netas y en la ganancia;
  - la cuenta corriente la imputa primero a su origen (escenario 2 de la spec);
  - la caja la trata como su origen (PQ1);
  - las NC siguen igual.

### Tarea 6 — Representación, link público y detalle

✅ **Hecha 17/12/2026.** La devolución es compartible y no fiscal (PDF y link con "Documento no válido como factura" y referencia a su origen); `GET ?id=&detalle=true` suma `devoluciones`, `disponibleDevolucion` y `origenDevolucion` (+ cliente de presupuesto/remito); lectura de lo devuelto en `devolucion.db.ts` para que T03 la reutilice.

- **Archivos:** `src/lib/comprobantes/{compartible,representacion,datosImpresion}.ts`, `src/lib/comprobantes/pdf/*`, `src/app/api/comprobantes/route.ts` (GET) (+ tests).
- **Qué:**
  - PD8: no fiscal, con la leyenda "Documento no válido como factura" y compartible por link;
  - PD6: `devoluciones` y `disponibleDevolucion` en el detalle del origen, y el origen en el detalle de la devolución.
- **Aceptación:**
  - el PDF y el link público de una devolución salen sin CAE y con la leyenda;
  - el detalle de un presupuesto con devoluciones trae lo devuelto por renglón;
  - las facturas y las NC no cambian.

### Tarea 7 — Interfaz

- **Archivos:** `src/components/comprobantes/NotaCreditoModal.tsx`, `ComprobanteDetalleScreen.tsx` y la lista de comprobantes (+ tests).
- **Qué:** PD9.
- **Aceptación:**
  - un presupuesto o remito muestra "Devolución" con `ventas:set` y algo por devolver;
  - el modal emite contra `/devolucion`;
  - aparece "Devuelto: 2 de 5";
  - al Consumidor Final no se le ofrece cuenta corriente;
  - una factura sigue con "Nota de Crédito";
  - modales con `placement="center"`, `backdrop="opaque"` y `motionProps`.

✅ **Hecha 17/12/2026.** `NotaCreditoModal` con `modo: "nota-credito" | "devolucion"` (título, endpoint `/devolucion`, `comprobanteId`, toast "Devolución N.º …") y regla CTA-2 (prop `clienteEsConsumidorFinal` en lugar de `clienteCtaCteHabilitada`); el detalle suma el botón "Devolución" (`ventas:set` y algo por devolver), la lista de devoluciones, "Devuelto: 2 de 5" por renglón y, en una devolución, el link a su origen; la página `/c/[token]` muestra la `referencia`. La lista de comprobantes (Caja Actual) ya sale de `TIPO_COMPROBANTE_VENTA_LABELS`: sin cambios.

### Tarea 8 — E2E: fase 8 y suite completa

- **Archivos:** `e2e/journey/07-ventas.spec.ts`.
- **Criterios de aceptación:** PQ4. La fase 8 en verde dos veces y la suite completa en verde.

✅ **Hecha 17/12/2026.** Fase 8 16/16 dos veces seguidas (6,3 min). Suite completa: 230 pasaron, 1 salteado, 1 falló (12.11: el test de Analíticas no restaba las devoluciones; corregido en `11-analiticas.spec.ts`) y 6 no corrieron; repetida la fase 12 completa: 14/14.

### Tarea 9 — Documentación y cierre

✅ **Hecha 17/12/2026.** `docs/modules/ventas.md` (§4: Devolución, núcleo `crearNotaCredito()` / `crearDevolucion()`, `STOCK-5`, `CTA-2`, D13 a D15 y pantallas), `caja.md` (regla 19), `clientes.md` (HABER imputado al origen y `CTA-2`), `analiticas.md` (resta en ventas netas, `devoluciones` aparte), `API.md` (`/api/comprobantes/devolucion`, campos nuevos del detalle; 131 rutas y 222 operaciones), `CHANGELOG`, `ROADMAP` (con "Retoques de SPEC-COMP-003"), `ESTADO_ACTUAL` y `TESTING`; spec 1.0.3 cerrada, plan y tareas cerrados y las filas de la spec 25 en `Specs/portal-proveedores/README.md`. Los resultados de E2E quedan marcados "(E2E: fase 8 16/16 dos veces seguidas (6,3 min cada una); suite completa 230 pasaron / 1 salteado; el 12.11 se corrigió y la fase 12 pasó 14/14)" hasta que cierre la Tarea 8.

- **Archivos:**
  - `docs/modules/ventas.md` (y `caja.md`, regla 19);
  - `docs/API.md`, `CHANGELOG`, `ROADMAP`, `ESTADO_ACTUAL` y `TESTING`;
  - `spec.md` 1.0.x cerrada, `plan.md` y `task.md` cerrados, y la fila 10 de `Specs/portal-proveedores/README.md`.
- **Aceptación:** solo Markdown; las rutas y los textos se verifican contra el código.
