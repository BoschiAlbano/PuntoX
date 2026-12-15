# Tareas — SPEC-CTA-001: plazo de pago y deuda vencida

Fase 3 SDD. Spec: [spec.md](spec.md) v1.3.3 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 14/12/2026 (PD1 a PD8, PQ1 y PQ2).

**Estado:** ✅ **APROBADA por Albano el 14/12/2026.** 🟢 Implementada y ✅ **cerrada el 14/12/2026** (T01–T10; ver la verificación final al pie). Pendiente de commit, que se hace cuando Albano lo pida.
**Base:** `master` en `f9d7dce` (VENT-001, CAJA-001, CAJA-002, FISC-003 y PROV-002 integradas).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento.

**Fases E2E afectadas:** 5 Clientes (`04-clientes.spec.ts`) y 8 Ventas (`07-ventas.spec.ts`); hoy ninguna verifica saldos con números, así que los tests son nuevos.
**Suite completa:** sí, al cierre (toca schema, la venta y la cuenta corriente): setup 0 y fases 1–13, Chromium, un worker, con las rutas precompiladas.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `rangoFechas.ts` lo toca solo T02; `crearVenta.ts`, `api/cobros/[id]` y `createBaseComprobante`/`createNotaDebito`, solo T04; `registrarPagoCuentaCorriente` (mismo archivo `services/comprobantes.ts`), solo T06, que empieza cuando T04 terminó.
- **R1 en cada tarea:** ninguna ruta suma `FormaPago` de cuenta corriente por su cuenta; todo saldo sale de `src/lib/cuentaCorriente/`.
- **Sin cambios para quien no usa plazo:** sin `DiasPlazoPago` ni factura elegida, el POS vende igual y la pantalla de cuentas corrientes muestra el mismo saldo que hoy (test de caracterización).
- Fechas en hora Argentina; los `@db.Date` se leen con los helpers de PD3, nunca con `fechaArgentina()`.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| CTA-001-T01 | Esquema y migración | — |
| CTA-001-T02 | Cálculo puro y helpers de fecha | — |
| CTA-001-T03 | Lectura única y servicios del núcleo | T01, T02 |
| CTA-001-T04 | Escritura del vencimiento y control de cuenta corriente activa | T01, T02 |
| CTA-001-T05 | Clientes: plazo y listado con el cálculo único | T03, T04 |
| CTA-001-T06 | Cuenta corriente: resumen, estados y cobro aplicado a una factura | T03, T04 |
| CTA-001-T07 | POS y resumen diario con el cálculo único | T03, T04 |
| CTA-001-T08 | Interfaz | T05, T06, T07 |
| CTA-001-T09 | E2E focales y suite completa | T08 |
| CTA-001-T10 | Documentación y cierre | T09 |

Orden: (T01 ∥ T02) → (T03 ∥ T04) → (T05 ∥ T06 ∥ T07) → T08 → T09 → T10.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/<fecha>_plazo_pago/migration.sql` (nueva).
- **Criterios de aceptación:** §5.1 de la spec: `Persona_Cliente.DiasPlazoPago Int?`, `Comprobante.FechaVencimientoPago DateTime? @db.Date`, `Comprobante_CuentaCorriente.FacturaImputadaId BigInt?` (índice y FK a `Comprobante`, `RESTRICT`, con su relación inversa) y `EsperaFactura Boolean @default(false)`. Aditiva, sin datos. `prisma generate` sin errores; `migrate diff` vacío. Probada desde cero en un PostgreSQL embebido; **no** se aplica en la base de prueba sin autorización.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`; `pnpm test`.
- ✅ **Escrita y aplicada 14/12/2026** (base Supabase de prueba, autorizada por Albano; `migrate deploy`; después: 0 clientes con plazo, 0 comprobantes con vencimiento, 0 de los 6 cobros con factura o en espera). Migración `20261214130000_plazo_pago`: 3 `ALTER TABLE` con 4 columnas (`FechaVencimientoPago DATE`, `DiasPlazoPago INTEGER`, `EsperaFactura BOOLEAN NOT NULL DEFAULT false`, `FacturaImputadaId BIGINT`), índice y FK `RESTRICT` a `Comprobante` (relación `CtaCte_FacturaImputada`). Probada desde cero en PostgreSQL embebido (31 migraciones, `migrate diff` vacío, default y FK comprobados; en Windows `initdb` necesita `--encoding=UTF8`). `npx vitest run` 5245 verdes, tsc limpio.

### Tarea 2 — Cálculo puro y helpers de fecha

- **Archivos:** `src/lib/cuentaCorriente/estado.ts` + `estado.test.ts` (nuevos); `src/lib/utils/rangoFechas.ts` + test.
- **Criterios de aceptación:** `estadoCuentaCorriente(movimientos, hoy)` según §5.2 y D4 en el orden (1) cobros con factura, (2) NC/devoluciones a su origen, (3) cobros en espera fuera de la imputación, (4) el resto del más viejo al más nuevo; `saldo`, `vencido` (R3 estricto), `diasAtraso`, `pendientes`, `estadosPago` (PAGADA / PARCIAL / PENDIENTE) y `enEspera`. Saldo a favor sin vencido. Redondeo a centavos. Todos los casos de §7 para `estado.test.ts` (R2, R3, R9 a R12, caracterización de 1.1.0, orden entre (1) y (2), cambio de mes y año) y los escenarios numéricos de §6. En `rangoFechas.ts`: exportar `sumarDias` y sumar `fechaDbAString(Date)` y `fechaStringADb("AAAA-MM-DD")` (PD3), con tests de borde.
- **Pruebas:** `npx vitest run src/lib/cuentaCorriente src/lib/utils`.
- ✅ **Implementada 14/12/2026.** `estadoCuentaCorriente` pura en centavos enteros: (1) cobros a su factura, (2) haberes a su origen, (3) cobros en espera solo en saldo y `enEspera`, (4) el resto del más viejo al más nuevo (fecha y `comprobanteId`); factura u origen ajenos van a (4); si llegan espera y factura juntas gana la espera (T06 las rechaza). `rangoFechas.ts`: `sumarDias` exportada, `fechaDbAString` y `fechaStringADb` (rechaza formato y días inexistentes). 36 tests de estado (escenarios §6, R2, R3, R9 contra una implementación de referencia, R10–R12, orden (1)/(2), bordes de fecha) y 12 de fechas; 88 verdes, tsc y eslint limpios. **Para T03:** el cálculo indexa un DEBE por comprobante, así que la lectura tiene que sumar en un solo movimiento las varias formas de pago a cuenta corriente de un mismo comprobante.

### Tarea 3 — Lectura única y servicios del núcleo

- **Archivos:** `src/lib/cuentaCorriente/movimientos.ts`, `vencimiento.ts`, `cobrosEnEspera.ts`, `index.ts` + tests (nuevos).
- **Criterios de aceptación:** `leerMovimientosCtaCte(db, tenantId, clienteIds)` con la regla de D3 (debe: parte en cuenta corriente de facturas A/B/C, presupuestos, remitos y ND; haber: cobros tipo 7 —con `FacturaImputadaId` y `EsperaFactura`— y la parte en cuenta corriente de las NC con su origen), por lotes (PD2), filtrado por comercio y sin mirar `ActivarCtaCte` (R14); `estadoDeClientes(db, tenantId, clienteIds, hoy)`. `fijarVencimientoPago` (D9, R13: completa solo el que falta, filtra por comercio) y `resolverCobrosEnEspera` (D10: con factura del mismo cliente y comercio, sin factura, dos veces → error). Prisma simulado.
- **Pruebas:** `npx vitest run src/lib/cuentaCorriente`.
- ✅ **Implementada 14/12/2026.** `leerMovimientosCtaCte` (2 consultas por lote; DEBE = parte CC del cliente en facturas A/B/C, presupuestos, remitos y ND, sumada por comprobante; HABER = cobros tipo 7 con `FacturaImputadaId`/`EsperaFactura` y parte CC de las NC con su origen; siempre `TenantId` y no eliminados; sin mirar `ActivarCtaCte`), `estadoDeClientes`, `hoyArgentina`, `fijarVencimientoPago` (`updateMany` con `FechaVencimientoPago: null`, idempotente) y `resolverCobrosEnEspera` (404 cobro ajeno, 409 ya resuelto o carrera, 400 factura de otro cliente/comercio o sin parte CC). Caracterización: el saldo coincide con el `GET /api/CtaCteCliente` actual y con una copia congelada de la regla 1.1.0. 88 tests en `src/lib/cuentaCorriente`; tsc y eslint limpios.

### Tarea 4 — Escritura del vencimiento y control de cuenta corriente activa

- **Archivos:** `src/lib/ventas/crearVenta.ts` + tests; `src/lib/services/comprobantes.ts` (`createBaseComprobante`, `createNotaDebito`); `src/app/api/cobros/[id]/route.ts` + test; helper del Consumidor Final (extraído de `ensureConsumerFinal`, PD7).
- **Criterios de aceptación:** D2 y R5 (vencimiento = día de la venta en hora Argentina + plazo, solo con parte en cuenta corriente y cliente con plazo); `opciones.vencimientoPago` de D9 (`PLAZO_CLIENTE`, `SIN_VENCIMIENTO`, `FECHA`, también anterior a la venta); ND a cuenta corriente igual que D2; **PQ1:** el cobro de una venta diferida con cuenta corriente fija el vencimiento contado desde el día del cobro con `fijarVencimientoPago` (o el helper equivalente de T03 si ya está); **PQ2:** `crearVenta()` responde 400 "El cliente no tiene habilitada la cuenta corriente" si una forma de pago es cuenta corriente y el cliente no tiene `ActivarCtaCte` o es el Consumidor Final, sin escribir nada. Sin `vencimientoPago` y con cliente habilitado, la venta queda igual que hoy (tests existentes verdes). Venta a las 22:30 de Argentina.
- **Pruebas:** `npx vitest run src/lib/ventas src/app/api/cobros src/app/api/comprobantes`.
- ✅ **Implementada 14/12/2026.** `calcularVencimientoPago` / `VencimientoPagoOpcion` en `services/comprobantes.ts`; `createBaseComprobante` y los creadores de factura, presupuesto y remito reciben `fechaVencimientoPago` (último parámetro, opcional) y lo guardan solo con parte CC (R5); `createNotaDebito` igual que D2. `crearVenta()` con `opciones.vencimientoPago` (D9; fecha validada) y el 400 de PQ2 ("El cliente no tiene habilitada la cuenta corriente") antes de escribir, también para el Consumidor Final (helper `src/lib/clientes/consumidorFinal.ts`). Cobro diferido (PQ1): día del cobro + plazo con `fijarVencimientoPago` (el líder unificó el `updateMany` inline). Tests de 22:30 AR, plazo 0, cambio de año, las tres opciones, ND, cobro diferido y PQ2; se ajustaron mocks y la aridad de los creadores en los tests existentes. Suite 5339 verde; tsc y eslint limpios.

### Tarea 5 — Clientes: plazo y listado con el cálculo único

- **Archivos:** `src/lib/validations/cliente.schema.ts` + test; `src/app/api/clientes/route.ts` + test; `src/lib/adapters/cliente.adapter.ts`.
- **Criterios de aceptación:** D1 y PD7: `DiasPlazoPago` 0–365 o vacío; con cuenta corriente apagada o en el Consumidor Final → 400; apagar la cuenta corriente borra el plazo. Alta, edición y `GET ?Id=` lo reciben y devuelven. El listado calcula `SaldoCtaCte`, `VencidoCtaCte` y `DiasAtrasoCtaCte` con `estadoDeClientes` (la NC deja de sumar a la deuda: Q2) para la página actual.
- **Pruebas:** `npx vitest run src/lib/validations src/app/api/clientes`.
- ✅ **Implementada 14/12/2026.** `diasPlazoPagoSchema` (0–365, vacío → `null`) en alta y edición; POST/PATCH responden 400 con plazo y sin cuenta corriente ("El plazo de pago requiere la cuenta corriente activada") o en el Consumidor Final; apagar la cuenta corriente borra el plazo; `GET ?Id=` y el adapter lo devuelven. El listado usa `estadoDeClientes` (sin sumas propias, R1) y devuelve `SaldoCtaCte`, `VencidoCtaCte` y `DiasAtrasoCtaCte`; test del cambio Q2 (una NC a cuenta corriente resta: 700 en vez de 1300). 69 tests verdes; tsc y eslint limpios.

### Tarea 6 — Cuenta corriente: resumen, estados y cobro aplicado a una factura

- **Archivos:** `src/app/api/CtaCteCliente/route.ts` + test; `src/lib/validations/pagoCtaCte.schema.ts` (nuevo, sale de la ruta); `src/lib/services/comprobantes.ts` (`registrarPagoCuentaCorriente`) + test.
- **Criterios de aceptación:** GET con `resumen { saldo, vencido, diasAtraso, enEspera }` y en cada movimiento `vencimiento`, `pendiente`, `estadoPago`, `vencida` y `esperaFactura`, desde `src/lib/cuentaCorriente/` (el saldo acumulado de hoy no cambia: caracterización). POST con `facturaImputadaId?` (D8: del mismo cliente y comercio, con parte en cuenta corriente y algo pendiente; si no, 400), `.strict()` (rechaza `esperaFactura`, PD8). `registrarPagoCuentaCorriente` recibe `{ facturaImputadaId?, esperaFactura? }` (las dos juntas → error).
- **Pruebas:** `npx vitest run src/app/api/CtaCteCliente src/lib/services src/lib/validations`.
- ✅ **Implementada 14/12/2026.** GET desde `leerMovimientosCtaCte` + `estadoCuentaCorriente` (sin sumas propias, R1), misma forma de siempre más `vencimiento`, `pendiente`, `estadoPago`, `vencida`, `esperaFactura`, `facturaImputadaId`, `resumen` y `facturasPendientes`. POST con `pagoCtaCteSchema` `.strict()` en `src/lib/validations/` y `facturaImputadaId` validada en la transacción (400: no existe, no suma al debe, sin deuda del cliente, ya pagada); `registrarPagoCuentaCorriente` con `{ facturaImputadaId?, esperaFactura? }` (juntas → 400). Dos tests viejos que mandaban `tenantId` en el body ahora esperan 400 (strict). El líder sumó el listado y cuentas corrientes a `r1.pantallas.test.ts`: **las cuatro pantallas dan el mismo saldo, vencido y días de atraso**. Suite 5451 verde; tsc y eslint limpios.

### Tarea 7 — POS y resumen diario con el cálculo único

- **Archivos:** `src/app/api/ventas/clientes/route.ts` + test; `src/lib/resumen/diario.ts` + `diario.test.ts`.
- **Criterios de aceptación:** POS: saldo de cualquier cliente identificado (sin el filtro de `ActivarCtaCte`, R14, E8), presupuestos incluidos, `vencido` y `diasAtraso` en la respuesta; `margenDisponible` sigue con el saldo único. Resumen (D6, PD1): sección "Clientes con deuda vencida" (nombre, vencido, días de atraso; por días de atraso; tope `MAX_FILAS`) y la de límite con el saldo único; sin SQL propio de saldo. Test de R1: la misma base simulada da el mismo saldo en las cuatro lecturas.
- **Pruebas:** `npx vitest run src/app/api/ventas src/lib/resumen src/lib/cuentaCorriente`.
- ✅ **Implementada 14/12/2026.** POS: `estadoDeClientes` sobre los resultados, sin filtro de `ActivarCtaCte` (R14, E8; la marca se sigue devolviendo), presupuestos incluidos, `saldoActual`/`margenDisponible` con el saldo único y `vencido`/`diasAtraso` nuevos. Resumen: sin SQL de saldo; `clientesConDeuda()` lee los ids con movimientos y calcula con `estadoDeClientes`; límite con el saldo único (se conserva `limite > 0`) y sección "Clientes con deuda vencida" (días desc, vencido desc, tope y "y N más") entre límite y stock bajo; `calcularDatos` recibe `hoy`. `r1.pantallas.test.ts`: POS y resumen coinciden con `estadoCuentaCorriente` (listado y cuentas corrientes se suman en `LECTURAS`). La notificación in-app del resumen no menciona la deuda vencida (fuera de D6). Tests verdes; tsc limpio.

### Tarea 8 — Interfaz

- **Archivos:** `src/components/clientes/ClienteForm.tsx`, `CuentasCorrientesCRUD.tsx`, `ClienteCRUD.tsx`; `src/hooks/useCtaCte.ts`; `src/components/ventas/VentaFooter.tsx` y `ClienteSearch.tsx`; tests de componentes.
- **Criterios de aceptación:** §5.4 de la spec y el apartado UI del plan: campo de plazo en la ficha (deshabilitado sin cuenta corriente); tarjetas Saldo / Vencido / Días de atraso, "A cuenta de pedidos sin facturar", columnas "Vence" y "Estado", marca "Vencida" y "Espera la factura"; selector "Aplicar a la factura" con el aviso del sobrante; "Vencida" en rojo en el listado; aviso del POS "Tiene $X vencidos hace N días" que no bloquea; el POS no ofrece cuenta corriente a quien no la tiene activa. Paleta de DESIGN.md.
- **Pruebas:** `npx vitest run src/components src/hooks`.
- ✅ **Implementada 14/12/2026.** Ficha con "Plazo de pago (días)" (deshabilitado y vacío sin cuenta corriente, 0–365). Cuentas corrientes: tarjetas Saldo / Vencido / Días de atraso, "A cuenta de pedidos sin facturar", columnas Vence y Estado con "Vencida" y "Espera la factura", selector "Aplicar a la factura" con aviso del sobrante; los dos modales con `placement`, `backdrop` y `motionProps`. `useCtaCte`: una sola consulta, `useEstadoCliente` nuevo y el error real del POST (antes "[object Object]"). Listado: marca roja "Vencida" con lo vencido y los días (el botón de deuda ya era rojo y es compartido con proveedores: no se tocó). POS: el saldo no se mostraba en ningún lado; se agregó "Saldo en cuenta corriente: $X" y debajo el aviso "Tiene $X vencidos hace N días", sin bloquear; cuenta corriente sigue ofrecida solo con `ActivarCtaCte`. Suite 5496 verde; tsc y eslint limpios.

### Tarea 9 — E2E focales y suite completa

- **Archivos:** `e2e/journey/04-clientes.spec.ts`, `07-ventas.spec.ts` y sus `README-fase-XX.md`.
- **Criterios de aceptación:** fase 5: cargar plazo en un cliente con cuenta corriente y ver las tarjetas de cuentas corrientes; plazo sin cuenta corriente no se guarda. Fase 8: venta a cuenta corriente a ese cliente con la columna "Vence" en cuentas corrientes y un cobro aplicado a la factura que la deja "Pagada". Fases afectadas y después la suite completa, un worker, con las rutas precompiladas.
- **Pruebas:** comandos de [Specs/README.md](../../README.md#e2e-fases-afectadas-o-suite-completa).
- ✅ **Corrida 14/12/2026.** Nuevos: 5.12 (plazo persiste; crea "Cliente CtaCte E2E" con cuenta corriente y 15 días, idempotente), 5.13 (campo deshabilitado sin cuenta corriente, 0–365), 5.14 (tarjetas y columnas Vence/Estado), 8.21 (venta a cuenta corriente desde el POS), 8.22 (vence hoy + 15 en hora Argentina, Pendiente), 8.23 (cobro aplicado a la factura → Pagada); dependencia ⚠️ fase 5 → fase 8. Al correrlos aparecieron un **bug real** (el selector "Aplicar a la factura" mostraba la fecha en UTC: una venta de las 22 h figuraba al día siguiente; corregido con `formatDiaComprobante` y su test) y tres selectores del test (interruptor, encabezados "Columna X, no ordenable" y opciones fuera del modal, `aria-hidden`). Fases 5 y 8: 26 pasaron. **Suite completa:** 173 pasaron, 1 salteado, 2 fallaron por tiempo de carga (7.12 `/caja` > 30 s y "Corrige a" de la ND > 5 s; ninguna pantalla de esta spec) y 18 no corrieron por la serie de la fase 7; **repetidas las fases 7 y 8 completas: 36/36**. Unitarios 5497 verdes.

### Tarea 10 — Documentación y cierre

- **Archivos:** `docs/modules/clientes.md` (y `ventas.md` si corresponde), `docs/API.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`, `Specs/README.md`, `Specs/portal-proveedores/README.md`, `spec.md` y este `task.md`.
- **Criterios de aceptación:** rutas verificadas contra los handlers; el cambio visible de saldo en listado, resumen y POS (Q2) y el 400 nuevo de `crearVenta()` anotados en el CHANGELOG; `git diff --check` limpio.

- ✅ **Hecha 14/12/2026.** Documentación: [docs/modules/clientes.md](../../../docs/modules/clientes.md) (reglas de plazo y vencimiento, saldo único, imputación, datos, API y pantallas nuevas), [ventas.md](../../../docs/modules/ventas.md) (cuenta corriente en el POS, el 400 de `crearVenta()` y el aviso), [notificaciones.md](../../../docs/modules/notificaciones.md) (sección nueva del resumen diario); [API.md](../../../docs/API.md) verificado contra los handlers (`/api/clientes`, `/api/CtaCteCliente`, `/api/ventas/clientes`, `/api/comprobantes` y `/api/cobros/[id]`; sin rutas nuevas); CHANGELOG con los cambios visibles (Q2), ROADMAP (pendientes de la spec, fragilidad de los E2E y los ítems CTA que quedan), ESTADO_ACTUAL, TESTING, `docs/README.md`, `Specs/README.md`, los README del portal y de las fases E2E 5 y 8 (ya corridas) y el índice de `e2e/journey/`. Spec 1.3.3: cierre, el bug de fecha del selector y las rutas y comportamientos reales.

**Verificación final (14/12/2026):** `pnpm test` 5497 verdes (más 98 salteados); `npx tsc --noEmit` y `npx eslint src --quiet` limpios; migración `20261214130000_plazo_pago` aplicada solo en la base de prueba, con autorización de Albano (0 clientes con plazo, 0 comprobantes con vencimiento, 0 de los 6 cobros con factura o en espera); `src/lib/resumen/r1.pantallas.test.ts`: las cuatro pantallas dan el mismo saldo, vencido y días de atraso. E2E: fases 5 y 8 (nuevos 5.12 a 5.14 y 8.21 a 8.23) **26 pasaron**; **suite completa: 173 pasaron, 1 salteado, 2 fallaron por tiempo de carga** (7.12 `/caja` > 30 s y "Corrige a" de la ND > 5 s: ninguna pantalla de esta spec) **y 18 no corrieron** por la serie de la fase 7; repetidas las fases 7 y 8 completas: **36/36**. Esas esperas quedan en el ROADMAP como fragilidad de los E2E.
