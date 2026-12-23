# ↩️ Especificación Técnica (SDD): Devolución de presupuestos y remitos

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-COMP-003` *(núcleo)* |
| **Versión** | `1.0.3` |
| **Estado** | ✅ **Implementada y cerrada el 17/12/2026**. Spec aprobada el 06/12/2026; [plan](plan.md) y [tareas](task.md) aprobados y ejecutados el 17/12/2026. Migración aplicada solo en la base de prueba. Módulo: [ventas.md](../../../docs/modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito) |
| **Fecha de actualización** | 2026-12-17 |
| **Módulos relacionados** | Ventas (POS), Comprobantes, Caja, Cuenta corriente, Stock, Analíticas, Pedidos B2B y entregas |
| **Mapa** | [Portal de Proveedores](../README.md): spec 25, etapa 2, antes de la 11 · reglas `COMP-2` y `STOCK-5` de [flujo-y-reglas](../flujo-y-reglas.md) |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (sucursal explícita y caja de la sucursal) y [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (imputación al comprobante de origen) |
| **Habilita** | Parciales, anulaciones y devoluciones de pedidos facturados con presupuesto o remito (specs 11, 13 y 20) y su recepción en la tienda (spec 12) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.3 | 2026-12-17 | **Implementada y cerrada.** Sin cambios de decisiones. Nombres reales: el núcleo quedó en `src/lib/comprobantes/acreditar.ts` (paso común `acreditarComprobante()` y `acreditarEnTransaccion()`), `crearNotaCredito.ts`, `crearDevolucion.ts` y `devolucion.db.ts` (§9 decía `devolucion.ts`); la imputación de la cuenta corriente se prueba en `cuentaCorriente/movimientos.test.ts` (§7 decía `estado.test.ts`). Por D13, en el escenario 1 la plata devuelta en efectivo queda como `Movimiento` de salida pero no resta de la caja; el escenario del remito de entrega queda para la spec 19 (D15). Unitarios 8224 verdes; E2E de la fase 8 y suite completa: (E2E: fase 8 16/16 dos veces seguidas (6,3 min cada una); suite completa 230 pasaron / 1 salteado; el 12.11 se corrigió y la fase 12 pasó 14/14). |
| 1.0.2 | 2026-12-17 | **Plan aprobado por Albano** (17/12/2026) con PQ1 a PQ4 como se propusieron: D13 a D16. Correcciones del plan: lo devuelto se cuenta por artículo, como la NC; `DescontoStock` es el interruptor del comprobante y al devolver se repite el control por artículo. |
| 1.0.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.0.0 | 2026-12-05 | Borrador. Sale de la revisión del flujo completo: el usuario decidió que un pedido se puede facturar con presupuesto o remito y que, en un pedido, cualquier comprobante descuenta stock (`STOCK-3`). Hoy un presupuesto o un remito no se pueden corregir, porque la NC solo acredita facturas. |

---

## 1. Objetivo

Que un **presupuesto** o un **remito de venta** se puedan corregir igual que una factura se corrige con una NC: con una **devolución**, un comprobante **no fiscal** que acredita por renglones lo devuelto.

- **En el mostrador:** el cliente devuelve algo que compró con presupuesto.
- **En los pedidos:** una entrega parcial, un pedido no entregado que se anula o una devolución de la tienda, cuando el pedido se facturó con presupuesto o remito.

Además, la NC y la devolución pasan a devolver stock **solo si el comprobante que corrigen lo había descontado** (`STOCK-5`).

**Para quién:**
- Los comercios que venden con presupuesto o remito, tiendas y proveedores.
- La caja, que hoy no tiene cómo registrar esas devoluciones.

**Éxito:**
1. Un cliente devuelve 2 de las 5 unidades que compró con el presupuesto N.º 120. En el detalle del presupuesto, la cajera toca **"Devolución"**, elige 2 unidades y la forma de devolución (efectivo). Sale la **Devolución N.º 8**: resta en ventas, sale plata de la caja y, si el presupuesto había descontado stock, vuelven las 2 unidades.
2. Un pedido facturado con presupuesto llega con una caja rota. Al marcar el parcial (spec 11), se emite la devolución por esa caja en el depósito del pedido, a cuenta corriente, y baja la deuda de ese presupuesto.
3. Una segunda devolución sobre el mismo renglón no puede pasar de lo que queda sin devolver.

---

## 2. Estado actual del código

Relevado el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | La NC solo acredita facturas A, B y C: busca la factura con `TipoComprobante` 1, 2 o 3. | `src/app/api/comprobantes/nota-credito/route.ts:56-68` |
| E2 | El cálculo es una función pura por renglones, con el descuento prorrateado y lo ya acreditado. | `src/lib/comprobantes/notaCredito.ts:78` (`calcularNotaCredito`), `notaCredito.db.ts` (`acreditadoDe`, `aLineaFactura`) |
| E3 | Antes de calcular, la NC bloquea la factura (`FOR UPDATE`) para que dos notas no acrediten lo mismo. | `nota-credito/route.ts:131` |
| E4 | La NC devuelve stock según la configuración **de hoy** (`FacturaDescuentaStock`), no según si la factura lo descontó, y a la sucursal del encabezado. | `nota-credito/route.ts:51-53` y `:179`; `services/comprobantes.ts:229-283` |
| E5 | Cada tipo de comprobante descuenta stock según su interruptor (`FacturaDescuentaStock`, `PresupuestoDescuentaStock`, `RemitoDescuentaStock`), apagados por defecto. | `src/lib/comprobantes/reglasVenta.ts:30-42` |
| E6 | Presupuestos y remitos cuentan como venta en las analíticas; la NC resta. | `src/lib/analiticas/ventas.ts:16-33` |
| E7 | La NC queda vinculada a su factura con `Comprobante_NotaCredito.ComprobanteId`. | `prisma/schema.prisma` |
| E8 | Tipos de comprobante de venta: 1 a 3 facturas, 4 presupuesto, 5 remito, 6 NC, 7 recibo y 10 ND (8 y 9 son de compras). | `src/lib/constants/comprobantes.ts` |
| E9 | La NC exige la caja abierta del usuario, y para acreditar a cuenta corriente pide que el cliente la tenga activa. | `nota-credito/route.ts:106-125` |

---

## 3. Alcance

**Incluye:**
- El tipo de comprobante **Devolución** (`DEVOLUCION = 11`), no fiscal, con su numeración por sucursal.
- Acreditar por renglones un presupuesto (4) o un remito de venta (5), con el mismo cálculo de la NC.
- Sus efectos en ventas (resta), cuenta corriente (haber imputado a su origen), caja (salida si se devuelve plata) y stock (`STOCK-5`).
- `Comprobante.DescontoStock`: si el comprobante descontó stock al emitirse. Lo usan la NC y la devolución.
- La NC también pasa a `STOCK-5` y a recibir la sucursal explícita.
- El botón **"Devolución"** en el detalle del presupuesto o del remito, y el link público ("Documento no válido como factura").
- `crearDevolucion()` en el núcleo, con sucursal explícita, para el mostrador y los flujos de pedidos.

**No incluye:**
- Devolver un remito de entrega (spec 19): no es una venta (`COMP-4`).
- ARCA y percepciones: la devolución no es fiscal.
- Devoluciones de compras: en la tienda, la NC de proveedor es de la spec 12.
- Otros cambios en la NC fiscal además de `STOCK-5`, `CTA-2` y la sucursal explícita.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Comprobante | `TIPO_COMPROBANTE_VENTA.DEVOLUCION = 11`, no fiscal, con la leyenda "Documento no válido como factura" y numeración propia por sucursal (`Contador`). | ✅ Aprobada (06/12/2026) |
| D2 | Qué acredita | Un presupuesto o un remito **de venta** del comercio, no eliminado. Relación `Comprobante_Devolucion { Id, ComprobanteId }`, como la de la NC. El remito de entrega de un pedido (spec 19) no se devuelve: es otro tipo de comprobante (`REMITO_ENTREGA = 12`, `COMP-4`). | ✅ Aprobada (06/12/2026) |
| D3 | Cálculo | El de la NC (`calcularNotaCredito()`): por renglones, con el descuento prorrateado y contra lo ya devuelto en ese comprobante; nunca más de lo que tiene. El comprobante de origen se bloquea (`FOR UPDATE`) antes de calcular. | ✅ Aprobada (06/12/2026) |
| D4 | Forma de devolución | Las mismas que la NC: efectivo, transferencia, tarjeta o **cuenta corriente** (baja la deuda o deja saldo a favor). Cuenta corriente para cualquier cliente identificado, tenga o no la cuenta corriente activa, y nunca para el Consumidor Final genérico (`CTA-2`). En los pedidos, cuenta corriente por defecto (`CTA-9`). | ✅ Aprobada (06/12/2026) |
| D5 | Stock | Devuelve stock **solo si el comprobante de origen lo descontó** (`Comprobante.DescontoStock`), a la sucursal que recibe `crearDevolucion()`: en el mostrador, la activa; en un pedido, su depósito (`STOCK-4`). Desde esta spec, la NC hace lo mismo (`STOCK-5`). Los comprobantes anteriores, sin el dato, siguen la configuración de hoy, como ahora. | ✅ Aprobada (06/12/2026) |
| D6 | Caja | Necesita la caja abierta de la sucursal (`CAJA-2`, `CAJA-3`). Si devuelve plata es una salida; si va a cuenta corriente, una salida a cuenta corriente, como la NC. | ✅ Aprobada (06/12/2026) |
| D7 | Cuenta corriente | Es un haber, como la NC: el cálculo de la spec 3 la suma y la imputa primero a su comprobante de origen (`CTA-3`). | ✅ Aprobada (06/12/2026) |
| D8 | Analíticas | Resta en ventas netas, como la NC, y su costo resta del costo de lo vendido. | ✅ Aprobada (06/12/2026) |
| D9 | `DescontoStock` | `Comprobante.DescontoStock Boolean?`: lo guarda `createBaseComprobante()` en cada venta, presupuesto o remito (true si descontó). Queda null en los anteriores. | ✅ Aprobada (06/12/2026) |
| D10 | Funciones del núcleo | `crearDevolucion({ tenantId, usuarioId, empleadoId, sucursalId, comprobanteOrigenId, renglones, formaDevolucion, alConfirmar? })`, en una transacción. La NC se ordena igual: `crearNotaCredito({ … })` con sucursal explícita, para que los pedidos (specs 11, 13 y 20) la llamen con el depósito. Las rutas quedan finas, como en la spec 1. | ✅ Aprobada (06/12/2026) |
| D11 | Permisos | `ventas:set` para emitir y `ventas:get` para consultar, como la NC. | ✅ Aprobada (06/12/2026) |
| D13 | Caja de una devolución en efectivo (PQ1) | La devolución sigue a su origen: como el presupuesto y el remito no cuentan como plata en la caja (regla 19 de caja), la devolución deja su `Movimiento` de salida como registro, pero no resta de los totales ni del arqueo. La cuenta corriente sí se mueve (D7). Ajusta D6. | ✅ Aprobada (17/12/2026) |
| D14 | Numeración (PQ2) | Por comercio, con su propio contador del tipo 11, como el resto de los comprobantes. Ajusta D1. | ✅ Aprobada (17/12/2026) |
| D15 | Otros tipos (PQ3) | Hoy: un tipo que no sea 4 ni 5 responde 400 "La devolución es solo para presupuestos y remitos de venta"; una factura, "Las facturas se corrigen con una Nota de Crédito". "Un remito de entrega no se devuelve" lo suma la spec 19 al crear el tipo 12. | ✅ Aprobada (17/12/2026) |
| D16 | E2E (PQ4) | La fase 8 (ventas) suma un paso: presupuesto en efectivo, devolución de 1 unidad, "Devuelto: 1 de N", link público con la leyenda, stock espejo y el límite de lo que queda. | ✅ Aprobada (17/12/2026) |
| D12 | Interfaz | En el detalle de un presupuesto o remito de venta, **"Devolución"**, con el modal de la NC (`NotaCreditoModal`) en modo devolución. El origen muestra lo devuelto ("Devuelto: 2 de 5") y la devolución se comparte por link (SPEC-COMP-002). | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
model Comprobante {
  // ...campos actuales
  /// Si descontó stock al emitirse (SPEC-COMP-003 D9). Null en los anteriores.
  DescontoStock Boolean?
}

/// Devolución no fiscal de un presupuesto o remito de venta (SPEC-COMP-003)
model Comprobante_Devolucion {
  Id            BigInt      @id   // la devolución (Comprobante.Id)
  ComprobanteId BigInt            // el presupuesto o remito que acredita
  Devolucion    Comprobante @relation("Devolucion_Comprobante", fields: [Id], references: [Id], onUpdate: NoAction)
  Origen        Comprobante @relation("Devolucion_Origen", fields: [ComprobanteId], references: [Id], onUpdate: NoAction)

  @@index([ComprobanteId])
}
```

- `TIPO_COMPROBANTE_VENTA.DEVOLUCION = 11` en `src/lib/constants/comprobantes.ts`.
- `TIPOS_VENTA_NETA` suma la devolución con signo −1, igual que la NC (`src/lib/analiticas/ventas.ts`).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/comprobantes/devolucion` | POST | `ventas:set` | `{ comprobanteId, items: [{ detalleId, cantidad }], tipoPago }` → `crearDevolucion()` con la sucursal del encabezado. |
| `/api/comprobantes/devolucion?comprobanteId=` | GET | `ventas:get` | Lo devuelto y lo que queda por renglón, para el modal. |

Van a [docs/API.md](../../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Nunca más de lo que tiene:** por renglón, lo devuelto no supera lo vendido (D3); si no, 400 con el renglón.
2. **R2 — Solo presupuestos y remitos de venta:** otro tipo responde 400 (las facturas van con NC); un remito de entrega (tipo 12), 400 "Un remito de entrega no se devuelve".
3. **R3 — Stock espejo:** devuelve stock solo si el origen lo descontó (D5).
4. **R4 — Una transacción:** devolución, renglones, stock, caja y cuenta corriente se confirman juntos o no se confirma nada.
5. **R5 — No fiscal:** no va a ARCA, no lleva percepciones ni CAE.
6. **R6 — Multi-tenant:** el comprobante de origen es del comercio de la sesión (404 si no).
7. **R7 — Núcleo:** no pregunta por el tipo de comercio ni por pedidos; los pedidos usan `alConfirmar`.

### 5.4 Interfaz

- **Detalle de un presupuesto o remito de venta:** botón "Devolución" (con `ventas:set`) y la lista de devoluciones con lo devuelto.
- **Modal:** renglones con lo vendido, lo ya devuelto y la cantidad a devolver; forma de devolución; total.
- **Comprobantes:** la devolución en la lista, con su número, su origen y "Compartir".

---

## 6. Criterios de aceptación

```gherkin
Feature: Devolución de presupuestos y remitos

  Scenario: Devolución en efectivo en el mostrador
    Given el presupuesto N.º 120 de 5 unidades, que descontó stock
    When la cajera devuelve 2 unidades en efectivo
    Then se emite la Devolución N.º 8 por esas 2 unidades
    And sale la plata de la caja, vuelven 2 unidades al stock y las ventas netas bajan

  Scenario: A cuenta corriente baja la deuda de ese presupuesto
    Given un presupuesto de $50.000 a cuenta corriente y otra deuda más vieja
    When se devuelven $10.000 a cuenta corriente
    Then la deuda de ese presupuesto queda en $40.000 y la más vieja no cambia

  Scenario: No pasa de lo vendido
    Given un renglón de 5 unidades con 4 ya devueltas
    When se intenta devolver 2
    Then responde 400 con el renglón y lo que queda (1)

  Scenario: El origen no había descontado stock
    Given un remito de venta emitido con "El remito descuenta stock" apagado
    When se devuelve un renglón
    Then el stock no cambia

  Scenario: La NC sigue la misma regla
    Given una factura emitida con "La factura descuenta stock" prendido, que después se apagó
    When se emite una NC por 1 unidad
    Then la unidad vuelve al stock, porque la factura la había descontado

  Scenario: Remito de entrega
    When se intenta devolver un remito de entrega de un pedido
    Then responde 400 "Un remito de entrega no se devuelve"

  Scenario: Una factura va con NC
    When se intenta una devolución sobre una factura
    Then responde 400 y el detalle ofrece "Nota de Crédito"

  Scenario: Consumidor Final
    Given un presupuesto al Consumidor Final
    Then la forma de devolución no ofrece cuenta corriente

  Scenario: Sin caja abierta
    Given la cajera no tiene una caja abierta en esa sucursal
    Then no puede emitir la devolución
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Caracterización (antes de mover código) | La NC de hoy: tipos que acepta, stock, caja y cuenta corriente, para cambiar solo `STOCK-5`, `CTA-2` y la sucursal explícita. |
| Unitario (`src/lib/comprobantes/devolucion.test.ts`) | El cálculo con lo ya devuelto; el stock espejo con `DescontoStock` verdadero, falso y nulo. |
| API (`comprobantes/devolucion/route.test.ts`, con el patrón de `marcas/route.test.ts`) | Permisos, multi-tenant, R1 a R6, Consumidor Final, sin caja. |
| Analíticas (`ventas.test.ts`) | La devolución resta como la NC. |
| Cuenta corriente (`estado.test.ts` de la spec 3) | La devolución se imputa primero a su origen. |
| E2E | La fase de ventas suma una devolución de presupuesto. Toca caja, stock y cuenta corriente: suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/comprobantes src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # DescontoStock y Comprobante_Devolucion (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_devolucion_no_fiscal` | §5.1. |
| `src/lib/constants/comprobantes.ts` | `DEVOLUCION = 11`. |
| `src/lib/comprobantes/devolucion.ts` (nuevo) | `crearDevolucion()`. |
| `src/lib/comprobantes/notaCredito.ts` y la ruta de NC | `crearNotaCredito()` con sucursal explícita, `STOCK-5` y `CTA-2`. |
| `src/lib/services/comprobantes.ts` | `DescontoStock` en `createBaseComprobante()`. |
| `src/lib/analiticas/ventas.ts` | La devolución en `TIPOS_VENTA_NETA`. |
| `src/app/api/comprobantes/devolucion/route.ts` (nuevo) | §5.2. |
| `src/components/comprobantes/NotaCreditoModal.tsx` y el detalle del comprobante | Modo devolución (D12). |
| `docs/API.md`, `docs/modules/` (ventas) | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El cálculo se reutiliza; no hay una segunda versión de las reglas de la NC. Textos simples: "Devolución", "Devuelto: 2 de 5", "Un remito de entrega no se devuelve".

---

## 11. Límites

- **Siempre:** caracterizar la NC antes de tocarla; bloquear el origen antes de calcular; una transacción; la suite completa al cerrar.
- **Preguntar antes:** que la devolución vaya a ARCA o lleve percepciones; anular devoluciones.
- **Nunca:** devolver más de lo vendido; devolver stock que el origen no descontó; dar cuenta corriente al Consumidor Final.

---

## 12. Preguntas resueltas (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Se llama "Devolución" o "Nota de crédito X"? | **"Devolución"**: no se confunde con la NC fiscal. |
| Q2 | ¿Una devolución se puede anular? | **No**, como la NC: si se emitió por error, se corrige con una venta nueva. |
| Q3 | ¿El modal se comparte con la NC o es uno nuevo? | **El mismo**, en modo devolución: es el mismo cálculo y la misma pantalla. |
