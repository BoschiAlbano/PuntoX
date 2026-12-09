# Módulo: Caja, gastos y cobros

**Actualizado:** 2 de diciembre de 2026

El turno de caja de cada sucursal: apertura con fondo inicial, todo el dinero que entra y sale (ventas, cobros, gastos, compras), cierre con arqueo y la ganancia del turno.

---

## 1. Reglas de negocio

1. **Una caja abierta por sucursal.** Si ya hay una abierta (de cualquier usuario), no se puede abrir otra: la API responde con quién la dejó abierta y crea la notificación "Caja abierta sin cerrar" (una sola mientras no se lea).
2. **Para vender, gastar, comprar o cobrar hay que tener la caja abierta en la sucursal de la operación** ([SPEC-VENT-001](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md), D8): ventas, compras, NC, ND, cobros diferidos, gastos, cobros de cuenta corriente y pagos a proveedores la buscan con `buscarCajaAbierta()` (`src/lib/caja/buscarCajaAbierta.ts`), por comercio, usuario y sucursal. La sucursal es la del selector (header `x-sucursal-id`) o la predeterminada del usuario; en gastos, `?sucursalId=`. Sin caja, cada ruta responde su mensaje de siempre; con la caja abierta en otra sucursal, 400 "Tu caja está abierta en {sucursal}: cambiá a esa sucursal". Cuando llegue la caja compartida (SPEC-CAJA-001), solo cambia ese helper.
2b. **Una caja abierta por usuario:** abrir caja con otra abierta en cualquier sucursal responde 400 "Ya tenés una caja abierta en {sucursal}" (con un lock por usuario, dentro de la misma transacción).
3. **Puesto de caja separado** (`Configuracion.PuestoCajaSeparado`, en Configuración › Ventas › Caja y pagos): las facturas A/B/C se emiten en el mostrador sin cobrar y quedan **pendientes**; el cajero las cobra en **Caja › Cobros**, de la más vieja a la más nueva. La lista muestra solo las de la sucursal activa y cada factura se cobra en la caja de la sucursal donde se emitió. **Al cobrarlas se autorizan en ARCA** (si el comercio la tiene habilitada), con el punto de venta de la sucursal donde se emitieron; si ARCA falla, el cobro queda hecho y se reintenta desde Caja.
4. **Cierre con monto obligatorio**: hay que escribir el efectivo contado (0 si no quedó). El arqueo compara el efectivo esperado con el contado.
5. **Aviso de efectivo insuficiente**: si un gasto o una compra en efectivo supera el efectivo de la caja, avisa y deja confirmar.
6. **Montos máximos** de apertura, cierre y gastos: 999.999.999.999 (`MONTO_CAJA_MAX`).
7. **Conceptos de gasto sin repetir** (sin distinguir mayúsculas, acentos ni espacios).
8. **Sin carreras** ([SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md)): abrir caja toma un lock de Postgres por comercio y sucursal (`src/lib/db/lock.ts`); cerrar, confirmar un cobro y editar o borrar un gasto reclaman el registro con una escritura condicional y responden 409 si otro pedido llegó antes. Los gastos mueven también `DetalleCaja`. Abrir con un `?sucursalId=` sin acceso responde 403.
9. **Email al cerrar** (si el comercio activó `NotificacionesCierreCaja`): arqueo, ventas por medio de pago, salidas y ganancia, a los administradores, enviado en segundo plano (`src/lib/caja/emailCierre.ts`).

### Ganancia
- `Caja.Ganancia` se guarda al cerrar.
- **Ganancia de ventas** (`calcularGananciaVentasCaja`, `src/lib/caja/ganancias.ts`): suma de (total − costo de los renglones) de las facturas, remitos, NC y ND con movimientos en esa caja.

---

## 2. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Caja` | Sucursal, usuario que abrió y que cerró, fechas, `MontoInicial`, `MontoCierre`, totales de entrada y salida por medio de pago (efectivo, tarjeta, cheque, cuenta corriente, transferencia) y `Ganancia` |
| `Movimiento` | Cada entrada o salida de la caja (`TipoMovimiento` 1 = entrada, 2 = salida) con su comprobante y usuario |
| `DetalleCaja` | Montos de la caja por tipo de pago |
| `Gasto` | Caja, concepto, fecha, descripción, monto; pagos en `FormaPago` |
| `ConceptoGastos` | Conceptos de gasto del comercio |

## 3. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/caja` | GET · POST · PATCH | `caja:get` / `caja:set` | Caja actual de la sucursal; POST abre; PATCH cierra |
| `/api/cajas` | GET | `caja:get` | Historial de cajas |
| `/api/gastos` | GET · POST · PUT · DELETE | `caja:get` / `caja:set` | Gastos |
| `/api/conceptos-gastos` | GET · POST | `caja:get` / `caja:set` | Conceptos de gasto |
| `/api/cobros` | GET | `caja:get` | Facturas pendientes de cobro de la sucursal activa (puesto de caja separado) |
| `/api/cobros/[id]` | POST | `caja:set` | Cobrar una factura pendiente (y autorizarla en ARCA) |
| `/api/tarjetas` | GET | `caja:get` | Tarjetas para los pagos |

## 4. Pantallas y componentes

| Ruta | Componente principal | Qué muestra |
|---|---|---|
| `/caja` | `components/caja/CajaActual.tsx` | Caja actual: abrir (`ModalAbrirCaja`), movimientos, resumen por medio de pago, cerrar |
| `/caja/historial` y `/caja/historial/[id]` | `Cajas.tsx`, `CajaHistorialDetalleScreen.tsx` | Cajas anteriores y su detalle; reporte imprimible (`ReporteCajaImprimible`) |
| `/caja/gastos` y `/caja/gastos/[id]` | `components/gastos/GastosView.tsx`, `GastoDetalleScreen.tsx` | Gastos de la caja y su detalle |
| `/caja/cobros` | `components/cobros/CobrosScreen.tsx`, `CobrarModal.tsx` | Facturas pendientes de cobro |

Hooks: `useCaja`, `useCajasQuery`, `useGastos`.

## 5. Tests

- **Unitarios**: `src/app/api/{caja,cajas,gastos,conceptos-gastos,tarjetas,cobros,cobros/[id]}/route.test.ts`, `src/components/caja/{CajaActual,Cajas}.test.tsx`, `src/lib/caja/emailCierre.test.ts`, `src/test/validation/{caja,gastos}-validation.test.ts`, hooks `useCaja`, `useCajasQuery`, `useGastos`.
- **E2E**: Fase 7 — `e2e/journey/06-caja.spec.ts` (abrir, gastos, cobros, cierre con monto obligatorio, historial); el cierre con el efectivo contado y la reapertura también en la Fase 13.
