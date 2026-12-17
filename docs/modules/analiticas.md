# Módulo: Dashboard y analíticas

**Actualizado:** 17 de diciembre de 2026 (la Devolución resta en ventas netas, por [SPEC-COMP-003](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md))

Dos pantallas de números: el **Dashboard** (`/dashboard`, el día de la sucursal, visible para todos) y **Analíticas** (`/analiticas`, períodos, comparaciones y gráficos, con permiso `analiticas:page`).

---

## 1. Una sola definición de "ventas"

Analíticas, Dashboard y el resumen diario usan la misma regla, en `src/lib/analiticas/ventas.ts` (desde el 01/12/2026):

> **Ventas netas = ventas + Notas de Débito − Notas de Crédito − Devoluciones**

- **Ventas**: Facturas A/B/C, Presupuestos y Remitos (`TIPOS_VENTA`).
- **Créditos** (`TIPOS_CREDITO_VENTA`): la Nota de Crédito (6) y la Devolución no fiscal de presupuestos y remitos (11, desde SPEC-COMP-003) restan con el mismo signo (`signoVenta`), y su costo resta del costo de lo vendido en el margen. `ResumenVentas` cuenta las devoluciones en el campo `devoluciones`, aparte de `notasCredito`.
- `Comprobante.Total` ya trae el descuento: **no** se vuelve a restar.
- **No cuentan** las compras ni los cobros de cuenta corriente (cobrar una venta a crédito no es otra venta).
- **Días y meses en hora Argentina** (`src/lib/utils/rangoFechas.ts`): un rango `YYYY-MM-DD` incluye el día completo hasta las 23:59:59.

Si se agrega un tipo de comprobante nuevo, decidir acá si suma, resta o no cuenta.

## 2. Dashboard (`/dashboard`)

Datos **del día y de la sucursal activa**; se refrescan cada 2 minutos (`src/hooks/useDashboard.ts`).

| Bloque | API | Qué muestra |
|---|---|---|
| Resumen | `/api/dashboard/summary` | Ventas del día, emitidas, gastos del día (de todas las cajas del día) y neto |
| Medios de pago | `/api/dashboard/payment-methods` | Cobranza del día por medio de pago (incluye ND, descuenta NC y devoluciones) |
| Más vendidos | `/api/dashboard/top-products` | Top del día |
| Alertas | `/api/dashboard/low-stock` | La tarjeta abre la lista de inventario crítico (stock ≤ mínimo) |
| Comprobantes ARCA | `/api/dashboard/arca` | Comprobantes de la sucursal de los últimos 5 días contados por estado visible (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`; los pendientes y rechazados llevan a Caja) y estado de la configuración. Pide `facturacion:get` o `comprobantes:get` (ADMINISTRADOR y SUPERADMIN, siempre) |

Las rutas de `/api/dashboard/*` piden solo sesión: cualquier empleado ve el resumen de su sucursal (decisión del 27/11/2026).

## 3. Analíticas (`/analiticas`)

### Filtros
- **Período** (desde / hasta) y agrupación (día, semana, mes).
- **Sucursal**: "Todas las sucursales" o una. Un administrador elige cualquiera del comercio; un empleado, solo las asignadas (`?sucursal=<Id>`, `src/lib/analiticas/filtroSucursal.ts`). Se aplica a KPIs, gráficos y datos complementarios.

### KPIs (`GET /api/analiticas/kpis`)
Ingresos netos, margen de ganancia de las ventas, total de gastos, tickets emitidos, ganancia de cajas, productos vendidos, clientes activos e IVA facturado (IVA de ventas + ND − NC; la devolución no discrimina IVA). Cada uno con la variación contra el período anterior. **Productos vendidos** cuenta solo las ventas: no resta lo devuelto con NC ni con devoluciones (era así antes de SPEC-COMP-003), y la tarjeta "Notas de crédito" no muestra la cantidad de devoluciones (ver el [ROADMAP](../ROADMAP.md)).

### Gráficos (`GET /api/analiticas/graficas?tipo=`)
| `tipo` | Qué grafica |
|---|---|
| `ingresos` | Ventas netas por día / semana / mes |
| `pagos` | Mix de medios de pago (solo cobros de ventas; las NC y las devoluciones restan) |
| `productos` | Ranking de productos vendidos |
| `stock` | Estado del stock |
| `cuentaCorriente` | Cuentas corrientes: deuda y pagos |
| `gastos` | Gastos por concepto |

### Datos complementarios (`GET /api/analiticas/complementarios`)
Panel de gastos del período por concepto (`?tipo=gastos`, o `todos`).

## 4. Componentes y hooks

- Página: `src/app/(dashboard)/analiticas/page.tsx` y `src/app/(dashboard)/dashboard/page.tsx`.
- Componentes: `components/analiticas/{KPICard, GraficaIngresos, GraficaPagos, GraficaProductos, TopProductosChart, Panel}.tsx`, `components/dashboard/StatCard.tsx`. Gráficos con Recharts.
- Hooks: `useKPIs`, `useGraficas`, `useComplementarios` (`src/hooks/useAnaliticas.ts`); `useDashboardSummary`, `useTopProducts`, `usePaymentMethods`, `useLowStock`, `useArcaDashboard` (`src/hooks/useDashboard.ts`).
- Cache de React Query: 1 minuto (`analyticsQueryOptions`).

## 5. Permisos

| Qué | Permiso |
|---|---|
| Ver `/analiticas` | `analiticas:page` |
| APIs de analíticas | `analiticas:get` |
| Dashboard | Solo sesión |

## 6. Tests

- **Unitarios**: `src/lib/analiticas/{ventas,filtroSucursal}.test.ts`, `src/lib/utils/rangoFechas.test.ts`, `src/app/api/analiticas/*/route.test.ts`, `src/app/api/dashboard/arca/route.test.ts`, `src/components/analiticas/*.test.tsx`, hook `useAnaliticas`.
- **E2E**: Fase 12 — `e2e/journey/11-analiticas.spec.ts`. Compara lo que muestra la API contra la base (consulta de solo lectura) en Ingresos Netos, IVA Facturado, medios de pago y "Ventas del día". Detalle y errores corregidos en `e2e/journey/README-fase-12.md`.
