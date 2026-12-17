# SPEC-COMP-003 — Plan de implementación

> **Estado (17/12/2026):** ✅ **plan APROBADO por Albano el 17/12/2026**, con PQ1 a PQ4 como se propusieron (D13 a D16 de la spec 1.0.2), y 🟢 **ejecutado y cerrado el 17/12/2026** (spec 1.0.3). Las [tareas](task.md) están hechas; el registro del cierre está en el [CHANGELOG](../../../docs/CHANGELOG.md).
>
> El plan parte del código de `master` en `ba6a2a3`, que integra hasta SPEC-PROV-007 (zonas de reparto). Lo relevé el 17/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que un presupuesto o un remito de venta se corrijan con una **Devolución** (`DEVOLUCION = 11`, no fiscal). Una factura se sigue corrigiendo con su NC. Además, la NC y la devolución devuelven stock solo si el comprobante que corrigen lo había descontado (`STOCK-5`).

**Arquitectura:**

- **Núcleo:**
  - `crearNotaCredito()` y `crearDevolucion()` en `src/lib/comprobantes/`. Las dos reciben la sucursal explícita, abren una transacción, toman la caja, bloquean el origen con `FOR UPDATE` y calculan con `calcularNotaCredito()`.
  - Comparten un solo paso común, `acreditarComprobante()`, para que no haya una segunda versión de las reglas de la NC.
- **Rutas:**
  - `/api/comprobantes/nota-credito` queda fina; ARCA sigue después del commit.
  - `/api/comprobantes/devolucion` es nueva, con `POST` para emitir y `GET ?comprobanteId=` para lo devuelto por renglón.
- **Lecturas:** ventas netas, ganancia, cuenta corriente, caja y el detalle del comprobante suman el tipo 11 con el mismo signo que la NC.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.0.1: D1 a D12, R1 a R7, 9 escenarios y Q1 a Q3.

## Restricciones globales

- **Caracterizar antes de tocar (§11):** T02 fija con tests lo que hace hoy la NC (tipos que acepta, stock, caja, cuenta corriente, ARCA y bloqueo). Después solo cambian `STOCK-5`, `CTA-2` y la sucursal explícita.
- **R4, una transacción:** comprobante, renglones, stock, caja y cuenta corriente se guardan juntos. Orden de bloqueos (CAJA-001): timeout de bloqueos, después la caja de la sucursal, el `FOR UPDATE` del origen, el contador y por último las escrituras.
- **R7, núcleo:** `crearDevolucion()` no pregunta por tipo de comercio ni por pedidos. Los pedidos la llaman con `alConfirmar` y con su depósito (specs 11, 13 y 20, más adelante).
- **Rutas:** `getAuthContext({ permission })` con `ventas:set` y `ventas:get` (D11), y `handleError`. El tenant sale de la sesión y el origen se busca con `TenantId` (R6, 404 si no es del comercio).
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit al cerrar la spec, cuando Albano lo pida. Suite E2E completa al cerrar, porque toca caja, stock, ventas y cuenta corriente.

## Punto de partida (código en `ba6a2a3`)

| Tema | Hoy |
|---|---|
| **NC** | `POST /api/comprobantes/nota-credito` hace todo en la ruta (230 líneas). Busca la factura (1, 2 o 3), exige que no esté pendiente ni anulada y, con ARCA, que esté autorizada. Exige `ActivarCtaCte` para devolver a cuenta corriente. Toma la sucursal del encabezado o la por defecto del usuario. Devuelve stock según `Configuracion.FacturaDescuentaStock` **de hoy**. Llama a `createNotaCredito()` (`services/comprobantes.ts:905`) y a ARCA después del commit. |
| **Cálculo** | `calcularNotaCredito()` es puro (`notaCredito.ts`) y se usa también en el modal. Lo ya acreditado se cuenta **por artículo** (`acreditadoDe()`), no por renglón. |
| **Alta común** | `createBaseComprobante()` (`services/comprobantes.ts:309`) recibe `descuentaStock`. Con la NC (`isNotaCredito`) suma stock (los combos, a sus componentes) y es salida de caja. |
| **Presupuesto y remito** | Se crean con `Comprobante_Presupuesto` y `Comprobante_Remito` (solo `ClienteId`, sin estado). **En la caja "no son plata":** dejan un `Movimiento`, pero no suman a los totales ni a `DetalleCaja` (`afectaTotalesCaja` y `TIPOS_SIN_DINERO` en `resumenFinanciero.ts:46`; regla 19 de `docs/modules/caja.md`). Ver PQ1. |
| **Stock de una venta** | `crearVenta()` decide `descuentaStock` con `opciones.descuentaStock`: en un pedido siempre es true (`STOCK-3`). Si no viene, usa `comprobanteDescuentaStock(tipo, configuración)` de `reglasVenta.ts`. No se guarda en ningún lado. |
| **Numeración** | `getNextNumeroComprobante(tenant, tipo, null, tx)`: todos los comprobantes no fiscales y la NC se numeran **por comercio**, porque el contador no separa por sucursal. Ver PQ2. |
| **Cuenta corriente** | `leerMovimientosCtaCte()` (`cuentaCorriente/movimientos.ts`) suma la parte en cuenta corriente de la NC como HABER con `origenId` = su factura, y `estado.ts` la imputa primero a ese origen (`CTA-3`). |
| **Lecturas con la NC** | `analiticas/ventas.ts` (`TIPOS_VENTA_NETA`, `signoVenta`), `caja/ganancias.ts`, `dashboard/payment-methods`, `CtaCteCliente` (etiqueta), `CajaActual.tsx`, `compartible.ts` y `representacion.ts` (link público y PDF). |
| **Detalle** | `GET /api/comprobantes?Id=` devuelve `notasCredito` y `disponibleNotaCredito` por renglón. `ComprobanteDetalleScreen.tsx` muestra el botón "Nota de Crédito" y abre `NotaCreditoModal.tsx`, que recalcula el total con `calcularNotaCredito()`. |
| **Consumidor Final** | `esConsumidorFinal()` en `src/lib/clientes/consumidorFinal.ts`. |
| **E2E** | La fase 8 (`07-ventas.spec.ts`) ya cubre la NC. |

## Correcciones a la spec (a publicar como 1.0.2 al aprobar)

1. **Nombres reales de §2:** la ruta de NC ya no está en las líneas que cita §2: CAJA-001 la cambió. La caja se toma dentro de la transacción con `exigirCajaParaEscritura()`. No cambia ninguna decisión.
2. **"Devuelto: 2 de 5" por artículo:** el cálculo de la NC cuenta lo acreditado por artículo y no por renglón. La devolución lo reutiliza tal cual (D3): si un presupuesto tiene el mismo artículo en dos renglones, el límite es por artículo. Es lo que hace la NC hoy.
3. **`DescontoStock` es el interruptor del comprobante:** se guarda lo que recibió `createBaseComprobante()`. Al devolver, se repite el mismo control por artículo que hace la venta (`Articulo.DescuentaStock`, combos por componentes). Es la imagen espejo de la venta.

## Decisiones de Albano (17/12/2026)

- **PQ1 — La plata de una devolución en efectivo.** ✅ Aprobada como se propuso.
  - **Qué pasa hoy:** el sistema no cuenta como plata de la caja un presupuesto o un remito cobrado en efectivo. Queda un `Movimiento` como registro, pero no suma al efectivo ni al arqueo (regla 19 de caja).
  - **Qué dice D6:** "si devuelve plata es una salida".
  - **El problema:** si la devolución restara del efectivo, el arqueo bajaría por plata que nunca subió.
  - **Propuesta:** la devolución sigue a su origen. Queda su `Movimiento` de salida como registro, pero **no resta** de los totales ni del arqueo, igual que el presupuesto no sumó. La cuenta corriente sí se mueve (D7). Si preferís que reste de la caja, se cambia solo esa línea; pero entonces el presupuesto también debería pasar a sumar, y eso cambia la caja de hoy.
- **PQ2 — Numeración.** ✅ Aprobada como se propuso.
  - **Qué dice D1:** numeración "propia por sucursal".
  - **Qué pasa hoy:** el contador numera todos los comprobantes por comercio, incluidos el presupuesto, el remito y la NC.
  - **Propuesta:** la devolución se numera **por comercio**, con su propio contador del tipo 11, igual que el resto. Numerar por sucursal sería un cambio aparte para todos los tipos.
- **PQ3 — Remito de entrega (R2).** ✅ Aprobada como se propuso.
  - El tipo 12 todavía no existe: lo crea la spec 19.
  - **Propuesta:** hoy, cualquier tipo que no sea 4 ni 5 responde 400 "La devolución es solo para presupuestos y remitos de venta". Una factura responde "Las facturas se corrigen con una Nota de Crédito".
  - El texto "Un remito de entrega no se devuelve" lo suma la spec 19 cuando cree el tipo 12, con su test.
- **PQ4 — E2E.** ✅ Aprobada como se propuso.
  - **Propuesta:** la fase 8 (ventas) suma un paso:
    1. se emite un presupuesto en efectivo a un cliente identificado y se devuelve 1 unidad en efectivo;
    2. se verifica la "Devolución N.º …", el "Devuelto: 1 de N" en el presupuesto y el link público con "Documento no válido como factura";
    3. se verifica que el stock vuelve solo si el presupuesto lo descontó;
    4. se verifica que una segunda devolución no puede pasar de lo que queda.
  - Toca caja, stock y cuenta corriente: suite completa al cerrar.

## Decisiones de implementación

- **PD1 — Schema (§5.1):**
  - `Comprobante.DescontoStock Boolean?`.
  - `Comprobante_Devolucion { Id, ComprobanteId }`, con dos relaciones a `Comprobante` (la devolución y su origen) e índice por `ComprobanteId`, igual que `Comprobante_NotaCredito`.
  - Migración `…_devolucion_no_fiscal`, aditiva.
- **PD2 — Constantes:**
  - `TIPO_COMPROBANTE_VENTA.DEVOLUCION = 11` y su etiqueta "Devolución".
  - `TIPOS_CREDITO_VENTA = [NOTA_CREDITO, DEVOLUCION]`, para que cada lectura pregunte "¿es un crédito?" en lugar de "¿es una NC?".
- **PD3 — Alta común (`services/comprobantes.ts`):**
  - `createBaseComprobante()` guarda `DescontoStock = descuentaStock` en facturas, presupuestos y remitos.
  - Trata la devolución como la NC: suma stock y es salida.
  - Con PQ1, la devolución no afecta los totales de caja, como el presupuesto.
  - `createDevolucion()` crea `Comprobante_Devolucion`. No hay IVA discriminado ni ARCA (R5).
- **PD4 — `acreditarComprobante(tx, { tipo, origen, items, formaDevolucion, sucursalId, caja, usuario })`:**
  - Es el paso común: bloquea el origen, lee lo ya acreditado por el tipo de crédito, calcula con `calcularNotaCredito()`, decide el stock (`STOCK-5`), numera y crea.
  - **Stock (`STOCK-5`):** `origen.DescontoStock ?? comprobanteDescuentaStock(origen.TipoComprobante, configuración de hoy)`.
  - **Cuenta corriente (`CTA-2`):** se puede devolver a cuenta corriente a cualquier cliente identificado, tenga o no `ActivarCtaCte`. Nunca al Consumidor Final genérico (`esConsumidorFinal()`): 400 "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución".
- **PD5 — `crearNotaCredito()` y `crearDevolucion()`:**
  - Firmas de D10: `{ tenantId, usuarioId, empleadoId, sucursalId, comprobanteOrigenId, renglones, formaDevolucion, alConfirmar? }`.
  - Cada una con sus controles propios:
    - la NC: factura no pendiente ni anulada y, con ARCA, autorizada;
    - la devolución: solo los tipos 4 y 5 (R2, PQ3).
  - Las dos corren en `prisma.$transaction` con `exigirCajaParaEscritura()` sobre la sucursal recibida (D6) y `alConfirmar(tx, comprobante)` al final.
  - La ruta de NC queda fina: sesión, Zod, sucursal del encabezado, `crearNotaCredito()` y ARCA después del commit (sin cambios en ARCA).
- **PD6 — Lo devuelto por renglón:** `disponiblesPorLinea()` ya existe para la NC y se reutiliza.
  - `GET /api/comprobantes/devolucion?comprobanteId=` devuelve los renglones con lo vendido, lo devuelto y lo disponible.
  - `GET /api/comprobantes?Id=` suma `devoluciones` (número, total y fecha) y `disponibleDevolucion` para el detalle, como hoy con la NC.
  - El detalle de una devolución trae su origen.
- **PD7 — Lecturas:**
  - **Ventas netas:** `TIPOS_VENTA_NETA` y `signoVenta` restan la devolución. `ResumenVentas` suma el campo `devoluciones` (cantidad) aparte de `notasCredito`.
  - **Ganancia:** el costo resta (D8).
  - **Dashboard de medios de pago:** la devolución va con las NC.
  - **Cuenta corriente:** la devolución es HABER con `origenId` = su origen (D7).
  - **Etiqueta "Devolución"** en cuenta corriente y en la caja actual.
  - **Caja:** `TIPOS_SIN_DINERO` suma el 11 (PQ1).
- **PD8 — Representación:**
  - La devolución es no fiscal, como el presupuesto: sin letra, CAE ni QR, y con la leyenda "Documento no válido como factura" en el PDF y en el link público (`compartible.ts`, `representacion.ts`).
  - Se puede compartir por link (SPEC-COMP-002).
- **PD9 — Interfaz (D12, Q3):**
  - `NotaCreditoModal` suma la prop `modo: "nota-credito" | "devolucion"`. Cambian el título, el endpoint, el campo del origen y la leyenda de lo devuelto.
  - En los dos modos, cuenta corriente se ofrece a cualquier cliente identificado y nunca al Consumidor Final (`CTA-2`); la NC deja de pedir `ActivarCtaCte`.
  - El detalle de un presupuesto o remito muestra el botón "Devolución" (con `ventas:set` y si queda algo por devolver), la lista de devoluciones y "Devuelto: 2 de 5" por renglón.
  - Una factura sigue mostrando "Nota de Crédito".

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper la NC fiscal al moverla al núcleo | Caracterización (T02) antes de tocarla, y los tests de la ruta de NC y de ARCA sin cambios de resultado. |
| Dos devoluciones al mismo tiempo pasan de lo vendido | `FOR UPDATE` del origen dentro de la transacción (D3), con un test que simula la lectura de lo ya devuelto. |
| Lecturas que preguntan "¿es NC?" y se olvidan del 11 | `TIPOS_CREDITO_VENTA` y un test por lectura (ventas, ganancia, cuenta corriente, caja y dashboard). |
| Comprobantes viejos sin `DescontoStock` | Usan la configuración de hoy (D5), con un test para el caso nulo. |
