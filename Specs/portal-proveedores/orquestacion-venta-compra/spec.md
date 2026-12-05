# 🧩 Especificación Técnica (SDD): Orquestación de ventas y compras fuera de las rutas

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-VENT-001` |
| **Versión** | `1.1.1` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD; el plan y las tareas se escriben al empezar a implementarla) |
| **Fecha de actualización** | 2026-12-03 |
| **Módulos relacionados** | Ventas, Compras, Caja, Facturación Electrónica (ARCA), Stock |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 1, etapa 0 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §2.5 (reglas 4, 5 y 7), §13 etapa 0 · `PROV-D8` |
| **Depende de** | — |
| **Habilita** | "Generar venta" desde un pedido (spec 9), confirmación de la recepción (spec 12) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-03 | Borrador: relevamiento del código, decisiones D1 a D7 propuestas y preguntas abiertas Q1 a Q3. |
| 1.1.0 | 2026-12-03 | Spec aprobada por el usuario: D1 a D7 confirmadas. **Q1:** la caja abierta es obligatoria para cualquier movimiento de dinero, en efectivo o no; que la compra en cuenta corriente la exija es correcto y deja de figurar como rareza (nueva R8). La venta diferida sigue sin exigirla al vendedor. **Q2:** las rutas pasan a usar la sucursal del header `x-sucursal-id` (y la `EsDefault` si no viene), como la Nota de Crédito: es el **único cambio visible** de la spec (D6, R9). **Q3:** el gancho va también en `crearCompra()`. |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |

---

## 1. Objetivo

Sacar de las rutas `POST /api/comprobantes` y `POST /api/compras` **la lógica de negocio de una venta y de una compra**, y dejarla en dos funciones del núcleo, `crearVenta()` y `crearCompra()`, que pueda llamar cualquier flujo, no solo la pantalla.

Es una **refactorización sin cambios visibles**: el POS y la pantalla de compras se comportan igual, con las mismas respuestas y los mismos mensajes de error. La única excepción, decidida a propósito (Q2), es que las rutas toman la sucursal del header `x-sucursal-id`, como ya lo hace la Nota de Crédito.

**Para quién:**
- Las specs que vienen: "Generar venta" de un pedido B2B, y la recepción del Marketplace. Todas tienen que vender o comprar **con las mismas reglas** que el POS y la pantalla de compras (regla 7 de §2.5 del borrador), sin copiar código.

**Éxito:** las dos rutas quedan como una capa fina (sesión, validación del body y armado de la respuesta). Los tests de las dos rutas pasan sin cambios, y las fases E2E de caja, ventas y compras también. Una función nueva puede crear una venta en una sucursal dada y ejecutar su propio paso **dentro de la misma transacción**.

---

## 2. Estado actual del código

Relevado el 03/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El `POST` de ventas hace todo en la ruta (unas 530 líneas): usuario y sucursal; rechazo de la Nota de Crédito; receptor de la Factura A; artículos y stock (con combos); totales e IVA; modo diferido; formas de pago; caja abierta; transacción con un `switch` por tipo de comprobante que llama a `createFacturaA/B/C`, `createPresupuesto`, `createRemito` y `createCuentaCorrienteCliente`; aviso de stock bajo; autorización en ARCA y foto de impresión. | `src/app/api/comprobantes/route.ts:39-566` |
| E2 | Los creadores de cada comprobante **ya están fuera de la ruta** y reciben la transacción. Lo que falta extraer es la orquestación que los rodea. | `src/lib/services/comprobantes.ts` |
| E3 | El `POST` de compras también hace todo en la ruta: usuario y sucursal, proveedor, caja abierta, artículos, totales y una transacción con número, cabecera, `Comprobante_Compra`, renglones, suba de stock, `PrecioCosto`, listas de precios, formas de pago, `DetalleCaja`, movimiento de salida y cuenta corriente del proveedor. El schema Zod está dentro de la ruta. | `src/app/api/compras/route.ts:15-428` |
| E4 | **La ruta de compras no tiene tests.** La de ventas cubre 401, 400 de Zod, Nota de Crédito, receptor de la Factura A, control de stock, ARCA y foto de impresión, pero **no la transacción**: qué creador se llama y con qué datos, caja, modo diferido ni cuenta corriente. | `src/app/api/comprobantes/route.test.ts` |
| E5 | Las dos rutas responden los errores como `{ error: "texto" }` con `NextResponse.json`, y el frontend los lee como texto (`err.error`). `handleError` responde otra forma (`{ error: { code, message } }`): si un error de negocio pasara por ahí, el usuario vería un mensaje roto. | `VentaFooter.tsx:249-260`, `useRealizarCompra.ts:31-45`, `src/lib/errors/handler.ts` |
| E6 | Las dos rutas usan la **sucursal por defecto del usuario** (`UsuarioSucursal.EsDefault`), no el header `x-sucursal-id`. Hoy es lo mismo, porque el selector de sucursal guarda la elegida como `EsDefault`. La ruta de Nota de Crédito ya usa primero el header. | `docs/modules/sucursales.md:27`, `nota-credito/route.ts:51-53` |
| E7 | La caja abierta se busca por el usuario que la abrió (`UsuarioAperturaId`), en las dos rutas. | `comprobantes/route.ts:312-318`, `compras/route.ts:113-119` |
| E8 | Hay un antecedente parecido: el cálculo de la Nota de Crédito ya vive fuera de la ruta, en funciones puras con su lectura de base aparte. | `src/lib/comprobantes/notaCredito.ts`, `notaCredito.db.ts` |
| E9 | Rarezas encontradas que **esta spec no cambia** (ver Q1): el cliente inexistente se lanza como `Error` común dentro de la transacción (`comprobantes/route.ts:358`) y compras lee la `Configuracion` y no la usa (`compras/route.ts:108-110`). | — |
| E10 | La compra exige caja abierta aunque todo se pague en cuenta corriente, y la venta también (salvo la diferida). **Es lo correcto** (Q1, R8). | `compras/route.ts:112-124`, `comprobantes/route.ts:308-342` |

---

## 3. Alcance

**Incluye:**
- `crearVenta()` en `src/lib/ventas/`: todo lo que hoy hace el `POST` de ventas después de leer la sesión y validar el body, incluida la autorización en ARCA.
- `crearCompra()` en `src/lib/compras/`: todo lo que hoy hace el `POST` de compras después de leer la sesión y validar el body.
- Las dos con **sucursal explícita** y un **gancho opcional `alConfirmar`** que corre dentro de la transacción.
- El schema de la compra pasa de la ruta a `src/lib/validations/compra.schema.ts`, como pide [AGENTS.md](../../../AGENTS.md).
- **Tests de caracterización antes de mover código:** los de la ruta de compras, que no existen, y los que le faltan a la de ventas (la transacción).
- Tests unitarios de `crearVenta()` y `crearCompra()`, con el gancho.
- **La sucursal del header** (Q2): las dos rutas le pasan a la función la sucursal de `x-sucursal-id`, que `getAuthContext` ya valida, y la `EsDefault` del usuario si el header no viene. Se hace como un paso aparte, después de mover el código.

**No incluye:**
- Otros cambios de comportamiento, de pantallas o de respuestas de la API.
- Corregir las rarezas de E9 (Q1): se anotan en el [ROADMAP](../../../docs/ROADMAP.md) al cerrar la spec.
- Buscar la caja por sucursal: se sigue buscando por el usuario que la abrió (E7).
- El stock disponible descontando lo reservado (`PROV-D19`): llega con la spec 8 y se suma en `crearVenta()`, que va a ser el único lugar donde se valida el stock de una venta.
- Precios calculados en el servidor: la venta sigue recibiendo los precios y subtotales de quien la llama, como hoy. "Generar venta" (spec 9) decide cómo arma esos datos.
- Las Notas de Crédito y de Débito, que ya tienen su propia ruta.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | ¿Dónde viven? | `src/lib/ventas/crearVenta.ts` y `src/lib/compras/crearCompra.ts`. El núcleo **no importa nada** de `src/lib/marketplace/*` (regla 4 de §2.5 del borrador). | ✅ Confirmada (03/12/2026) |
| D2 | ¿Qué queda en la ruta? | La sesión (`getAuthContext`), la búsqueda del usuario y su sucursal, el `safeParse` de Zod y el armado del JSON de respuesta (incluida la foto de impresión). **Todo lo demás pasa a la función**, también el rechazo de la Nota de Crédito, la regla del receptor de la Factura A, la caja abierta, el aviso de stock bajo y ARCA: son reglas de una venta, no de la pantalla, y tienen que valer para cualquier flujo. | ✅ Confirmada (03/12/2026) |
| D3 | Firma | `crearVenta({ tenantId, usuarioId, empleadoId, sucursalId, datos, alConfirmar? })` y `crearCompra({ …, datos, alConfirmar? })`. `datos` es el body ya validado. Devuelven el comprobante creado y lo que hoy arma la respuesta (en la venta: `esDiferido` y el resultado de ARCA). | ✅ Confirmada (03/12/2026) |
| D4 | Gancho `alConfirmar` | `alConfirmar?: (tx, comprobante) => Promise<void>`. Corre **dentro de la transacción**, después de crear el comprobante y antes de confirmarla. Si lanza un error, **no queda nada guardado**: ni el comprobante, ni el movimiento de stock, ni el número. ARCA y el aviso de stock bajo corren **después** de la transacción, como hoy, así que no se llaman si el gancho falla. Lo tienen las dos funciones: la venta lo usa para liberar la reserva del pedido (spec 9) y la compra para marcar la recepción (spec 12). | ✅ Confirmada (03/12/2026) |
| D5 | Errores | Las funciones lanzan los errores de negocio con `createError.*` (mismo mensaje y mismo código HTTP que hoy). Las dos rutas los responden **con la forma actual**, `{ error: "texto" }`, para que el frontend no cambie (E5). Lo inesperado sigue yendo a `handleError`. | ✅ Confirmada (03/12/2026) |
| D6 | Sucursal | La función recibe la sucursal y **no la busca**: valida y descuenta el stock en esa sucursal y registra ahí el comprobante y el movimiento. Las rutas le pasan la del header `x-sucursal-id` (ya validada por `getAuthContext`) y, si no viene, la `EsDefault` del usuario, igual que la Nota de Crédito (Q2). La caja abierta se sigue buscando por el usuario (E7). | ✅ Confirmada (03/12/2026) |
| D7 | Cómo se prueba que no cambió nada | Primero se escriben los **tests de caracterización** de las dos rutas contra el código actual (verdes antes de tocar nada). Después se mueve el código y esos tests tienen que seguir pasando **sin modificarlos**. El cambio de sucursal (D6) va **después**, como paso aparte y con sus propios tests. Al cerrar, las fases E2E 7 Caja, 8 Ventas y 9 Compras. | ✅ Confirmada (03/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

Sin cambios. No hay migración.

### 5.2 Rutas

Sin cambios de contrato:

| Ruta | Antes | Después |
|---|---|---|
| `POST /api/comprobantes` | Orquesta la venta completa en la sucursal `EsDefault`. | Sesión → usuario y sucursal (header o `EsDefault`) → Zod → `crearVenta()` → respuesta. Mismo status, mismo cuerpo. |
| `POST /api/compras` | Orquesta la compra completa en la sucursal `EsDefault`. | Sesión → usuario y sucursal (header o `EsDefault`) → Zod (`compra.schema.ts`) → `crearCompra()` → respuesta. Mismo status, mismo cuerpo. |

`GET` y `PATCH` de `/api/comprobantes` no se tocan.

### 5.3 Reglas

1. **R1 — Sin cambios visibles:** para el mismo body, la misma sesión, la misma sucursal y la misma base, cada ruta devuelve el mismo status y el mismo cuerpo que antes, y deja la base en el mismo estado. La única diferencia es de dónde sale la sucursal (R9).
2. **R2 — Una sola transacción:** el comprobante, sus renglones, el stock, la caja, la cuenta corriente, el contador y lo que haga `alConfirmar` se confirman juntos o no se confirma nada.
3. **R3 — Orden:** primero las validaciones (sin escribir nada), después la transacción con el gancho al final, y después de confirmarla: aviso de stock bajo y ARCA en la venta, y resolución del aviso de stock bajo en la compra.
4. **R4 — Multi-tenant:** las funciones reciben el `tenantId` y filtran por él todas las lecturas (cliente, artículos, proveedor, configuración), igual que hoy. Nunca lo sacan de `datos`.
5. **R5 — Sucursal explícita:** la función usa solo la sucursal que recibe; no consulta `UsuarioSucursal` ni el header.
6. **R6 — Reglas del núcleo para todos:** quien llame a `crearVenta()` pasa por las mismas reglas que el POS: Nota de Crédito rechazada, receptor de la Factura A, stock suficiente (o permiso de negativo), formas de pago iguales al total, caja abierta (salvo diferido) y caja para cuenta corriente.
7. **R7 — El núcleo no conoce a quien lo llama:** `crearVenta()` y `crearCompra()` no saben si las llamó el POS, un pedido o la calle. Lo propio de cada flujo va en `alConfirmar`.
8. **R8 — Caja abierta (Q1):** todo movimiento de dinero exige una caja abierta del usuario, sea en efectivo o no: la venta y la compra la exigen también cuando se pagan en cuenta corriente. La venta diferida no se la exige al vendedor porque no mueve dinero hasta que se cobra en Caja, donde el cajero tiene su caja abierta.
9. **R9 — De dónde sale la sucursal (Q2):** las rutas usan el `sucursalId` que devuelve `getAuthContext` (header `x-sucursal-id`, con el acceso ya validado: 403 si el usuario no tiene esa sucursal). Si el header no viene, usan la `EsDefault` del usuario. Si no hay ninguna, responden como hoy.

### 5.4 Interfaz

Sin cambios.

---

## 6. Criterios de aceptación

```gherkin
Feature: Orquestación de ventas y compras fuera de las rutas

  Scenario: El POS vende igual que antes
    Given una caja abierta y un artículo con stock 10
    When el POS registra una Factura B por 2 unidades
    Then la respuesta es 201 con el mismo cuerpo que antes del cambio
    And el stock queda en 8 y la venta queda en la caja

  Scenario: La pantalla de compras compra igual que antes
    Given una caja abierta y un proveedor del comercio
    When se registra una compra de 5 unidades pagada en cuenta corriente
    Then la respuesta es 201 con el mismo cuerpo que antes del cambio
    And sube el stock, se actualiza el costo y queda la deuda con el proveedor

  Scenario: Los errores se ven igual que antes
    When el POS intenta vender sin caja abierta
    Then la respuesta es 400 con { error: "No tienes una caja abierta" }

  Scenario: Venta en una sucursal dada
    Given un artículo con stock 10 en la sucursal Centro y 0 en la sucursal Norte
    When un flujo llama a crearVenta con la sucursal Centro
    Then valida y descuenta el stock de Centro
    And el comprobante queda registrado en Centro

  Scenario: El gancho corre dentro de la transacción
    When un flujo llama a crearVenta con un alConfirmar que escribe un registro
    Then el registro y la venta quedan guardados juntos
    And alConfirmar recibe el comprobante creado

  Scenario: Si el gancho falla no queda nada
    When un flujo llama a crearVenta con un alConfirmar que lanza un error
    Then no queda el comprobante, ni el movimiento de stock, ni el número usado
    And no se llama a ARCA

  Scenario: Si una validación falla no corre el gancho
    Given un artículo sin stock suficiente
    When un flujo llama a crearVenta con un alConfirmar
    Then la venta se rechaza con "Stock insuficiente…"
    And alConfirmar no se ejecuta

  Scenario: Las reglas del POS valen para cualquier flujo
    When un flujo que no es el POS llama a crearVenta con una Factura A a un cliente sin CUIT
    Then la rechaza con el mismo mensaje que el POS

  Scenario: Compra con gancho
    When un flujo llama a crearCompra con un alConfirmar que lanza un error
    Then no queda la compra, ni la suba de stock, ni el movimiento de caja

  Scenario: Compra en cuenta corriente sin caja abierta
    Given el usuario no tiene una caja abierta
    When registra una compra pagada toda en cuenta corriente
    Then la respuesta es 400 con { error: "No tienes una caja abierta" }

  Scenario: La venta usa la sucursal elegida en el header
    Given un usuario con las sucursales Centro (por defecto) y Norte
    When vende con el header x-sucursal-id de Norte
    Then el stock se valida y se descuenta en Norte
    And el comprobante queda registrado en Norte

  Scenario: Sin header, la sucursal por defecto
    When el usuario vende sin el header x-sucursal-id
    Then la venta queda en su sucursal por defecto, como antes

  Scenario: Sucursal ajena en el header
    When el usuario compra con el header de una sucursal que no tiene asignada
    Then la respuesta es 403 y no se guarda nada
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Caracterización (`compras/route.test.ts`, nuevo) | Contra el código **actual**: 401, 400 de Zod, proveedor de otro comercio o inexistente (404), sin caja (400), artículo inexistente (404), formas de pago que no suman (400), y la transacción: cabecera, renglones, stock, costo, listas de precios, caja, movimiento y cuenta corriente. Se escribe y pasa **antes** de mover código. |
| Caracterización (`comprobantes/route.test.ts`, se amplía) | Lo que falta: qué creador se llama según el tipo y con qué datos (sucursal, caja, diferido, IVA), sin caja (400), cuenta corriente sin caja (400), formas de pago que no suman (400), modo diferido sin caja. También antes de mover código. |
| Unitario (`crearVenta.test.ts`) | Sucursal explícita, gancho dentro de la transacción, gancho que falla (sin ARCA), gancho que no corre si falla una validación, errores con `createError` y su código. |
| Unitario (`crearCompra.test.ts`) | Lo mismo para la compra, más la caja obligatoria con pago en cuenta corriente (R8). |
| API (las dos rutas, después del paso de sucursal) | R9: con header usa esa sucursal; sin header, la `EsDefault`; sin ninguna, el error de hoy. El 403 de una sucursal ajena lo da `getAuthContext`, que ya tiene sus tests. |
| E2E | Fases 7 Caja, 8 Ventas y 9 Compras, sin cambios. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/app/api/comprobantes src/app/api/compras src/lib/ventas src/lib/compras
npx tsc --noEmit
npx eslint src --quiet
npx playwright test e2e/journey/06-caja.spec.ts e2e/journey/07-ventas.spec.ts e2e/journey/08-compras.spec.ts --project=chromium --workers=1
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `src/lib/ventas/crearVenta.ts` (nuevo) | La orquestación de la venta (D2, D3, D4). |
| `src/lib/compras/crearCompra.ts` (nuevo) | La orquestación de la compra. |
| `src/lib/validations/compra.schema.ts` (nuevo) | El schema que hoy está en la ruta de compras. |
| `src/app/api/comprobantes/route.ts` | El `POST` queda como capa fina. |
| `src/app/api/compras/route.ts` | El `POST` queda como capa fina. |
| `src/app/api/compras/route.test.ts` (nuevo) | Caracterización. |
| `src/app/api/comprobantes/route.test.ts` | Caracterización ampliada. |
| `src/lib/ventas/crearVenta.test.ts`, `src/lib/compras/crearCompra.test.ts` (nuevos) | Unitarios. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md): `getAuthContext` en las rutas, `createError.*` para lanzar, Zod en `src/lib/validations/`, ids `BigInt`, importes con `Number()`. Se mueve el código **tal cual**, sin reescribirlo ni "mejorarlo" de paso: cualquier cambio de lógica es un cambio visible y está fuera de esta spec.

---

## 11. Límites

- **Siempre:** tests de caracterización en verde **antes** de mover código; correr `pnpm test`, `tsc` y ESLint; filtrar por `tenantId` en todas las lecturas.
- **Preguntar antes:** cualquier cambio en el cuerpo o el status de una respuesta; tocar los creadores de `src/lib/services/comprobantes.ts`; modificar un test de caracterización para que pase.
- **Nunca:** cambiar comportamiento "de paso" (fuera de R9); importar `src/lib/marketplace/*` desde el núcleo; sacar el `tenantId` o la sucursal de `datos`.

---

## 12. Preguntas resueltas (03/12/2026)

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Corregimos en esta spec las rarezas de E9 (cliente inexistente como error común, `Configuracion` sin usar en compras, compra en cuenta corriente que exige caja)? | **La caja siempre tiene que estar abierta** para cualquier movimiento de dinero, en efectivo o no: que la compra en cuenta corriente la exija es correcto (E10, R8). La venta diferida sigue igual, porque se cobra después en Caja con la caja abierta. Las otras dos rarezas no se corrigen acá: se anotan en el [ROADMAP](../../../docs/ROADMAP.md). |
| Q2 | Las rutas usan la sucursal `EsDefault` y no el header `x-sucursal-id`, a diferencia de la Nota de Crédito (E6). ¿Las pasamos al header? | **Sí, en esta spec.** Las rutas usan el header y, si no viene, la `EsDefault` (D6, R9). Es el único cambio visible y va como paso aparte, después de mover el código. |
| Q3 | ¿El gancho también en `crearCompra()`? El borrador solo lo nombra para la venta. | **Sí** (D4): la recepción del Marketplace (spec 12) tiene que marcar el pedido como recibido en la misma transacción que la compra. |
