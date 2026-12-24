# FASE 12 — Analytics y Reportes

## Objetivo

Verificar que el dashboard (`/dashboard`) y las analíticas (`/analiticas`) muestran KPIs, gráficos y métricas correctas. Testear los filtros de fecha y sucursal. Esta fase requiere que ya haya al menos una venta registrada.

## Archivos de test

- `e2e/journey/11-analiticas.spec.ts`

## Fixture a usar

`loginAsE2ETenant` (admin del tenant E2E) en un `beforeAll`: la fase inicia sesión **una sola vez** y comparte la página entre tests (el login tiene límite de intentos por usuario y lo comparten los otros specs). Si aparece "Demasiados intentos" espera 65 s y reintenta una sola vez.

## Tareas

### Dashboard Principal (`/dashboard`)

- [x] **12.1** Ir a `/dashboard` → carga sin errores; secciones "Caja actual", "Caja del día", "Inventario" y "Comprobantes"
- [x] **12.2** Stat cards: "Ventas del día" (monto y "N Transacciones") y "Emitidas" coinciden con `/api/dashboard/summary`
- [x] **12.3** "Top vendido" y "Productos vendidos" coinciden con `/api/dashboard/top-products` (ranking ordenado, unidades ≤ total)
- [x] **12.4** "Cobranza del día" = suma de medios de `/api/dashboard/payment-methods`, "N pagos"; cantidades y porcentajes por medio coherentes
- [x] **12.5** "Stock bajo" y "Alertas" coinciden con summary y `/api/dashboard/low-stock` (y entre sí); "Ver todos" → `/productos?bajoStock=true`
- [x] **12.5b** La tarjeta "Alertas" abre el modal "Alertas de Inventario Crítico" con el total y los productos de la API (01/12/2026)
- [x] **12.5c** "Pendientes", "Rechazadas" y "Estado" coinciden con `/api/dashboard/arca`; con ARCA activa, "Pendientes" lleva a Caja (01/12/2026). SPEC-FISC-003 T10 (14/12/2026): el administrador tiene permiso (`facturacion:get` o `comprobantes:get`; 200) y la respuesta trae `dias = 5` y `porEstado` con los 8 estados solo si el comercio emite con ARCA (`pendientes` = `No` + `Pendiente`, `rechazadas` = `Rechazada`); el comercio E2E no usa ARCA: `porEstado`, `pendientes` y `rechazadas` son `null` **SPEC-FISC-004 (24/12/2026):** la respuesta ya no trae `dias`; "Pendientes" y "Rechazadas" pasan a ser contadores por estado que llevan al listado filtrado, y no se muestran sin ARCA

### Analytics (`/analiticas`)

- [x] **12.6** Ir a `/analiticas` → carga sin errores JavaScript; las 5 consultas piden el mismo período; el rango por defecto (30 días) es el que muestra el selector y la API lo interpreta como días completos de Argentina
- [x] **12.7** Los 10 KPIs (valor y variación) coinciden con `/api/analiticas/kpis` y `/complementarios`; además los KPIs cuadran con los gráficos del mismo período (ingresos, descuentos, tickets, unidades)
- [x] **12.8** Gráfico "Ingresos Totales": 2 áreas, leyenda, y cada fecha del eje X es un punto de la API
- [x] **12.9** "Mix de Medios de Pago": una porción y una entrada de leyenda por medio con monto; "Ranking de Productos por Ventas" con mismo orden, montos y unidades que la API
- [x] **12.10** Filtro de fecha "hoy" → las 5 consultas se repiten con `fechaDesde=fechaHasta=hoy` y la pantalla muestra la respuesta nueva. Además: rango sin movimientos (enero 2020) → KPIs en 0 y los tres gráficos con su mensaje de vacío
- [ ] **12.11** Filtro por sucursal → **no existe** (`test.fixme`, ver errores)
- [x] **12.12** Con ventas: "Tickets Emitidos" e "Ingresos Netos" > 0 en el período por defecto

En todos los tests: sin `pageerror` y sin respuestas `/api/*` con error.

## Notas

- Otros specs venden y abren/cierran la caja en paralelo: no hay aserciones sobre valores absolutos. Cada número de la pantalla se compara con la respuesta que **esa misma carga** recibió (`waitForResponse`), y los cruces entre APIs se piden juntos y se reintentan con `expect.poll` hasta que coinciden.
- La fase no crea ni modifica datos. No toca la caja ni la sucursal activa.
- Los `test.fixme` de errores comparan la API contra la base con una consulta Prisma de **solo lectura** (carga `.env`); solo se ejecutan cuando se quita el `fixme`. Se verificaron a mano: hoy fallan por exactamente las diferencias descriptas abajo.

### Diferencias con lo que decía este README

- El dashboard no tiene secciones "Top Productos" ni "Métodos de Pago": son stat cards ("Top vendido", "Productos vendidos", "Cobranza del día").
- Las alertas de stock bajo son las tarjetas "Stock bajo" y "Alertas"; el modal con la lista existe en el código pero no se puede abrir (error 5).
- `/analiticas` no tiene KPI "Total Ventas" ni "Ticket Promedio": los KPIs son Ingresos Netos, Margen de Ganancia (Ventas), Total Gastos, Tickets Emitidos, Ganancia de Cajas, Productos Vendidos, Clientes Activos, IVA Facturado, Descuentos Aplicados y Notas de Crédito. La API calcula `ticketPromedio` pero la pantalla no lo muestra.
- No hay botón "Hoy": el filtro es un selector de rango (día/mes/año) + "Aplicar".
- No hay filtro por sucursal en `/analiticas` (12.11).
- El panel de productos se titula "Ranking de Productos por Ventas" (con datos) y "Top 10 Productos por Ventas" (vacío).

## Errores de la app encontrados

Datos de referencia (comercio E2E, 30/11/2026, una sola sucursal): 11 Facturas B por $29.200 (Total ya neto de $1.800 de descuento), 4 NC por $6.000 (IVA $570,12), 6 ND por $726 (IVA $126), 1 compra por $5.000 pagada en efectivo.

1. ✅ **Corregido (01/12/2026).** **Ingresos Netos resta dos veces el descuento e ignora NC/ND** (era `test.fixme`; ahora activo). `Comprobante.Total` ya es `SubTotal − Descuento` (`src/lib/services/comprobantes.ts:166-170`), pero `src/app/api/analiticas/kpis/route.ts:109-111` hace `Total − Descuento` otra vez; lo mismo el gráfico (`src/app/api/analiticas/graficas/route.ts:117`) y por arrastre el Ticket Promedio. Tampoco resta las Notas de Crédito (tipo 6) ni suma las de Débito (tipo 10). Reproducir: `/analiticas` con rango de hoy → Ingresos Netos $27.400; lo esperado es 29.200 − 6.000 + 726 = $23.926 (diferencia observada en la prueba: $3.474).
2. ✅ **Corregido (01/12/2026).** **IVA Facturado suma el IVA de las NC y de las compras** (era `test.fixme`; ahora activo). `kpis/route.ts:131-164` agrega Iva21+Iva105 de todos los comprobantes del período sin filtrar tipo. Con los datos de hoy muestra $3.470,78; lo esperado es 2.774,66 − 570,12 + 126 = $2.330,54 (diferencia = 2 × IVA de las NC).
3. ✅ **Corregido (01/12/2026).** **Mix de Medios de Pago cuenta pagos de compras y devoluciones de NC como cobros** (era `test.fixme`; ahora activo). `graficas/route.ts:136-152` (tipo `pagos`) toma todas las `FormaPago` del período sin filtrar `TipoComprobante`. Hoy "Efectivo" muestra $17.000 de más: $5.000 de la compra + $6.000 de NC sumados en vez de restados.
4. ✅ **Corregido (01/12/2026).** **"Ventas del día" (dashboard) no refleja NC ni ND** (era `test.fixme`; ahora activo). `src/app/api/dashboard/summary/route.ts:51-57` solo suma facturas, presupuestos y remitos; "Neto del día" y "Emitidas" heredan el error. Hoy muestra $29.200; lo esperado es $23.926 (diferencia $5.274 = 6.000 − 726). Lo mismo `payment-methods/route.ts:47` (la "Cobranza del día" no incluye lo cobrado por ND ni descuenta lo devuelto por NC).
5. ✅ **Corregido (01/12/2026).** La tarjeta "Alertas" abre el modal (también con teclado); el test dejó de ser `fixme` (12.5b). Antes: **La lista de alertas de stock no se puede abrir** (`test.fixme`). `src/app/(dashboard)/dashboard/page.tsx:24` usa `useDisclosure()` sin `onOpen` y ningún elemento abre el modal "Alertas de Inventario Crítico" (líneas 397-540): código muerto.
6. ✅ **Agregado (01/12/2026): filtro por sucursal** (era `test.fixme`; ahora activo). Selector "Sucursal" en `/analiticas` (solo si el comercio tiene más de una) que manda `?sucursal=<Id>` a las tres APIs (`src/lib/analiticas/filtroSucursal.ts`): un administrador elige cualquier sucursal del comercio; un empleado, las asignadas. Antes: Las APIs `/api/analiticas/*` agregan todo el comercio (no leen `x-sucursal-id` ni un parámetro), mientras que `/dashboard` es de la sucursal activa: con más de una sucursal, los dos tableros no son comparables.

Sin test (dependen de la hora o no son verificables de forma estable):

7. ✅ **Corregido (01/12/2026).** **Rango por defecto y gráfico en UTC.** `src/app/(dashboard)/analiticas/page.tsx:65-66` arma las fechas por defecto con `toISOString()` (UTC): entre las 21 y las 24 h de Argentina el rango termina "mañana". `graficas/route.ts:104` agrupa los ingresos por día UTC: una venta de las 22 h aparece en el día siguiente.
8. ✅ **Corregido (01/12/2026).** **Margen de Ganancia ignora el descuento del comprobante**: `kpis/route.ts` (margen) usa `DetalleComprobante.SubTotal − Costo`, y el descuento se aplica al total del comprobante, así que el margen queda inflado en el monto del descuento ($1.800 hoy).
9. ✅ **Corregido (01/12/2026).** "Pendientes" y "Rechazadas" cuentan facturas, NC y ND de la sucursal sin autorizar o con error de ARCA en los últimos 5 días (el rango que ARCA acepta) y llevan a Caja; "Estado" muestra la configuración de facturación electrónica (activa en producción u homologación, certificado por vencer o vencido, inactiva, o no incluida en el plan), sin consultar a ARCA (`/api/dashboard/arca`). "Gastos del día" y "Neto del día" usan los gastos del día de todas las cajas de la sucursal (`todayExpenses` en summary); el subtítulo de "Cobranza actual" dice "Desde la apertura". `monthRevenue` ya se había corregido. Antes: **Dashboard: tarjetas fijas o mezcladas.** "Pendientes" y "Rechazadas" valen siempre 0 y "Estado" siempre "OK" (`dashboard/page.tsx` sección Comprobantes). "Gastos del día" y "Neto del día" usan los egresos de la **caja actual**, no los del día; el subtítulo de "Cobranza actual" muestra los pagos **del día**. `summary/route.ts:214` devuelve `monthRevenue` = ingresos de hoy (no se muestra).
10. ✅ **Corregido (01/12/2026).** **`?date=` de top-products y payment-methods** (`top-products/route.ts`, `payment-methods/route.ts`): `new Date("YYYY-MM-DD")` es medianoche UTC y `setHours(0)` en hora local lo corre al día anterior. Hoy la pantalla no manda ese parámetro.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/11-analiticas.spec.ts --project=chromium --workers=1 --reporter=line
```

## Dependencias

- Fase 0 (tenant E2E)
- Fase 8 (ventas realizadas) — para datos no vacíos (12.12)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 14
- **Tests pasando:** 14 / 14 (Chromium, 01/12/2026)

### Corrección (01/12/2026)

Analíticas, Dashboard y el resumen diario usan una sola definición de ventas
netas (`src/lib/analiticas/ventas.ts`): ventas (Facturas A/B/C, Presupuestos,
Remitos) + Notas de Débito − Notas de Crédito, con `Total`, que ya trae el
descuento. No cuentan compras ni cobros de cuenta corriente. Los días y meses
se calculan en hora Argentina (`rangoDiaArgentina` / `rangoMesArgentina` en
`src/lib/utils/rangoFechas.ts`).
