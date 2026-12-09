# 🧩 Especificación Técnica (SDD): Orquestación de ventas y compras fuera de las rutas

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-VENT-001` |
| **Versión** | `1.3.1` |
| **Estado** | 🟢 **IMPLEMENTADA** (09/12/2026). Texto aprobado por el usuario el 06/12/2026; [plan](plan.md) y [tareas](task.md) |
| **Fecha de actualización** | 2026-12-09 |
| **Módulos relacionados** | Ventas, Compras, Caja, Cuenta corriente, Gastos, Facturación Electrónica (ARCA), Stock |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 1, etapa 0 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CAJA-2` a `CAJA-5` y da la opción `descuentaStock` que usa `STOCK-3` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §2.5 (reglas 4, 5 y 7), §13 etapa 0 · `PROV-D8` |
| **Depende de** | — |
| **Habilita** | "Generar venta" desde un pedido (spec 9), confirmación de la recepción (spec 12), la caja de la sucursal en todo el portal (specs 9, 11, 12, 13 y 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-03 | Borrador: relevamiento del código, decisiones D1 a D7 propuestas y preguntas abiertas Q1 a Q3. |
| 1.1.0 | 2026-12-03 | Spec aprobada por el usuario: D1 a D7 confirmadas. **Q1:** la caja abierta es obligatoria para cualquier movimiento de dinero, en efectivo o no; que la compra en cuenta corriente la exija es correcto y deja de figurar como rareza (nueva R8). La venta diferida sigue sin exigirla al vendedor. **Q2:** las rutas pasan a usar la sucursal del header `x-sucursal-id` (y la `EsDefault` si no viene), como la Nota de Crédito: es el **único cambio visible** de la spec (D6, R9). **Q3:** el gancho va también en `crearCompra()`. |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. **Caja de la sucursal** (`CAJA-3` a `CAJA-5`): el relevamiento encontró que cada ruta busca la caja a su manera y que la mayoría no mira la sucursal (E11), así que una venta de una sucursal puede entrar en la caja abierta en otra. Pasa a estar **dentro** del alcance (antes decía que no): un helper del núcleo busca la caja abierta del usuario **en la sucursal de la operación** y lo usan todas las rutas que mueven plata; un usuario no puede tener dos cajas abiertas; el cobro de cuenta corriente y el pago a proveedores toman la sucursal del header (nueva D8, R8, nueva R10, escenarios y tests). Es un paso aparte, después del de la sucursal. **Opción `descuentaStock`** en `crearVenta()` (D3): la decisión del usuario del 05/12/2026 de que un pedido descuente stock con cualquier comprobante, sin mirar la configuración (`STOCK-3`), necesita que quien llama pueda pedirlo. |
| 1.3.0 | 2026-12-07 | Decisiones del usuario durante la implementación, a partir de los tests de caracterización (tareas 1 y 2). **E12:** la ruta de ventas llama a `createCuentaCorrienteCliente` con la sucursal y la caja invertidas (`comprobantes/route.ts:478-488` contra `services/comprobantes.ts:781`). Hoy ninguna pantalla usa ese camino. **Se corrige en `crearVenta()`** (tarea 4) para que el núcleo no herede el error. **E13:** sin sucursal `EsDefault`, la venta falla con un 500 genérico (`TypeError`) y el 401 "Error, Sucursal no encontrada" nunca sale. **Desde la sucursal del header** (tarea 5), sin ninguna sucursal responde ese 401. Los dos son cambios visibles a propósito, sumados a R1. |
| 1.3.1 | 2026-12-09 | **Implementada.** Las 9 tareas validadas: `pnpm test` 2552/2552, `tsc` y ESLint sin errores, suite E2E completa (un worker) 168 pasan. Lo que quedó afuera está en el [ROADMAP](../../../docs/ROADMAP.md) (2b): las rarezas de E9 y los restos de la caja (abrir sin sucursal, número del pago a proveedores, Supabase en el cobro de cuenta corriente). Sin cambio de decisiones. |

---

## 1. Objetivo

Sacar de las rutas `POST /api/comprobantes` y `POST /api/compras` **la lógica de negocio de una venta y de una compra**, y dejarla en dos funciones del núcleo, `crearVenta()` y `crearCompra()`, que pueda llamar cualquier flujo, no solo la pantalla.

Es una **refactorización sin cambios visibles**: el POS y la pantalla de compras se comportan igual, con las mismas respuestas y los mismos mensajes de error. Hay dos excepciones, decididas a propósito: las rutas toman la sucursal del header `x-sucursal-id`, como ya lo hace la Nota de Crédito (Q2), y la caja de cualquier operación con plata pasa a ser la del usuario **en la sucursal de esa operación** (D8).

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
| E11 | Relevado el 05/12/2026: **cada ruta busca la caja a su manera.** Ventas, compras, cobro de cuenta corriente de clientes, pago a proveedores, NC y ND la buscan solo por el usuario, **sin sucursal**: si el usuario tiene la caja abierta en otra sucursal, la operación entra en esa caja. Gastos y el cobro de una venta diferida ya la buscan por usuario y sucursal. Al abrir una caja se controla que no haya otra abierta **en esa sucursal**, pero no que el usuario no tenga otra abierta en otra. El cobro de cuenta corriente de clientes y el pago a proveedores usan la sucursal `EsDefault`, no el header. | `comprobantes/route.ts:312-318`, `compras/route.ts:113-119`, `CtaCteCliente/route.ts:252-277`, `proveedores/cta-cte/route.ts:177-188`, `nota-credito/route.ts:117`, `nota-debito/route.ts:107`, `gastos/route.ts:147-155`, `cobros/[id]/route.ts:65-73`, `caja/route.ts:738-745` |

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
- **La opción `descuentaStock`** de `crearVenta()` (D3, 1.2.0).
- **La caja de la sucursal** (D8, 1.2.0; `CAJA-3` a `CAJA-5`): un helper del núcleo que busca la caja abierta del usuario en la sucursal de la operación y que usan **todas** las rutas que mueven plata; el control de una sola caja abierta por usuario al abrir; el cobro de cuenta corriente de clientes y el pago a proveedores con la sucursal del header. Otro paso aparte, después del de la sucursal.

**No incluye:**
- Otros cambios de comportamiento, de pantallas o de respuestas de la API (fuera de R9 y R10).
- Corregir las rarezas de E9 (Q1): se anotan en el [ROADMAP](../../../docs/ROADMAP.md) al cerrar la spec.
- La **caja compartida** por los empleados de la sucursal: está en el [ROADMAP](../../../docs/ROADMAP.md) y necesita su propia spec. Cuando llegue, el helper de D8 es lo único que cambia (`CAJA-3`).
- El stock disponible descontando lo reservado (`PROV-D19`): llega con la spec 8 y se suma en `crearVenta()`, que va a ser el único lugar donde se valida el stock de una venta.
- Precios calculados en el servidor: la venta sigue recibiendo los precios y subtotales de quien la llama, como hoy. "Generar venta" (spec 9) decide cómo arma esos datos.
- Las Notas de Crédito y de Débito, que ya tienen su propia ruta.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | ¿Dónde viven? | `src/lib/ventas/crearVenta.ts` y `src/lib/compras/crearCompra.ts`. El núcleo **no importa nada** de `src/lib/marketplace/*` (regla 4 de §2.5 del borrador). | ✅ Confirmada (03/12/2026) |
| D2 | ¿Qué queda en la ruta? | La sesión (`getAuthContext`), la búsqueda del usuario y su sucursal, el `safeParse` de Zod y el armado del JSON de respuesta (incluida la foto de impresión). **Todo lo demás pasa a la función**, también el rechazo de la Nota de Crédito, la regla del receptor de la Factura A, la caja abierta, el aviso de stock bajo y ARCA: son reglas de una venta, no de la pantalla, y tienen que valer para cualquier flujo. | ✅ Confirmada (03/12/2026) |
| D3 | Firma | `crearVenta({ tenantId, usuarioId, empleadoId, sucursalId, datos, opciones?, alConfirmar? })` y `crearCompra({ …, datos, alConfirmar? })`. `datos` es el body ya validado. Devuelven el comprobante creado y lo que hoy arma la respuesta (en la venta: `esDiferido` y el resultado de ARCA). **`opciones`** (1.2.0) es lo que decide quien llama y nunca viene del body: **`descuentaStock?: boolean`** reemplaza, para ese comprobante, lo que dice la configuración (`comprobanteDescuentaStock`); vale para el control de stock, el descuento y el aviso de stock bajo. Sin la opción manda la configuración, como hoy, así que el POS no cambia. La usa "Generar venta" (spec 9) para que un pedido descuente stock con cualquier comprobante (`STOCK-3`). La spec 3 suma `vencimientoPago` en el mismo objeto. | ✅ Confirmada (03/12/2026) · `opciones`: ✅ aprobada (06/12/2026) |
| D4 | Gancho `alConfirmar` | `alConfirmar?: (tx, comprobante) => Promise<void>`. Corre **dentro de la transacción**, después de crear el comprobante y antes de confirmarla. Si lanza un error, **no queda nada guardado**: ni el comprobante, ni el movimiento de stock, ni el número. ARCA y el aviso de stock bajo corren **después** de la transacción, como hoy, así que no se llaman si el gancho falla. Lo tienen las dos funciones: la venta lo usa para liberar la reserva del pedido (spec 9) y la compra para marcar la recepción (spec 12). | ✅ Confirmada (03/12/2026) |
| D5 | Errores | Las funciones lanzan los errores de negocio con `createError.*` (mismo mensaje y mismo código HTTP que hoy). Las dos rutas los responden **con la forma actual**, `{ error: "texto" }`, para que el frontend no cambie (E5). Lo inesperado sigue yendo a `handleError`. | ✅ Confirmada (03/12/2026) |
| D6 | Sucursal | La función recibe la sucursal y **no la busca**: valida y descuenta el stock en esa sucursal y registra ahí el comprobante y el movimiento. Las rutas le pasan la del header `x-sucursal-id` (ya validada por `getAuthContext`) y, si no viene, la `EsDefault` del usuario, igual que la Nota de Crédito (Q2). La caja la busca el helper de D8, en esa misma sucursal. | ✅ Confirmada (03/12/2026) · caja: ✅ aprobada (06/12/2026) |
| D7 | Cómo se prueba que no cambió nada | Primero se escriben los **tests de caracterización** de las dos rutas contra el código actual (verdes antes de tocar nada). Después se mueve el código y esos tests tienen que seguir pasando **sin modificarlos**. El cambio de sucursal (D6) va **después**, como paso aparte y con sus propios tests, y la caja de la sucursal (D8), otro paso aparte después de ese. Al cerrar, las fases E2E 7 Caja, 8 Ventas y 9 Compras. | ✅ Confirmada (03/12/2026) |
| D8 | Caja de la sucursal (1.2.0) | Un helper del núcleo, `buscarCajaAbierta({ tenantId, usuarioId, sucursalId })` en `src/lib/caja/`, devuelve **la caja abierta de esa sucursal que el usuario puede usar** (`CAJA-3`): hoy, la que abrió él en esa sucursal. Si no tiene ninguna abierta, cada ruta responde **su mensaje de hoy** (R1). Si tiene una abierta **en otra sucursal**, 400 con "Tu caja está abierta en {sucursal}: cambiá a esa sucursal". Lo usan `crearVenta()`, `crearCompra()` y las rutas de cobro de cuenta corriente de clientes, pago a proveedores, NC, ND, gastos y cobro de ventas diferidas: **ninguna busca la caja por su cuenta**. Al abrir una caja, además del control por sucursal de hoy, se rechaza si el usuario ya tiene otra abierta en cualquier sucursal (`CAJA-4`): "Ya tenés una caja abierta en {sucursal}". El cobro de cuenta corriente de clientes y el pago a proveedores pasan a la sucursal del header, como la venta (`CAJA-5`). Cuando llegue la caja compartida del ROADMAP, solo cambia este helper. | ✅ Aprobada (06/12/2026) |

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

Con la caja de la sucursal (D8, paso aparte), cambian también estas rutas, sin cambiar sus cuerpos de respuesta:

| Ruta | Qué cambia |
|---|---|
| `POST /api/caja` (abrir) | Rechaza si el usuario ya tiene otra caja abierta, en cualquier sucursal (`CAJA-4`). |
| `POST /api/CtaCteCliente` (cobro) | Sucursal del header (o `EsDefault`) y la caja de esa sucursal. |
| `POST /api/proveedores/cta-cte` (pago) | Ídem. |
| `POST /api/comprobantes/nota-credito` y `POST /api/comprobantes/nota-debito` | La caja de la sucursal que ya usan (header o `EsDefault`). |
| `POST /api/gastos` y `POST /api/cobros/[id]` | Pasan a usar el helper; ya buscaban por sucursal. |

### 5.3 Reglas

1. **R1 — Sin cambios visibles:** para el mismo body, la misma sesión, la misma sucursal y la misma base, cada ruta devuelve el mismo status y el mismo cuerpo que antes, y deja la base en el mismo estado. Las únicas diferencias son de dónde sale la sucursal (R9), la caja de la sucursal (R10) y las dos correcciones decididas el 07/12/2026: el orden de sucursal y caja en la cuenta corriente de cliente (E12) y el 401 de una venta sin sucursal (E13).
2. **R2 — Una sola transacción:** el comprobante, sus renglones, el stock, la caja, la cuenta corriente, el contador y lo que haga `alConfirmar` se confirman juntos o no se confirma nada.
3. **R3 — Orden:** primero las validaciones (sin escribir nada), después la transacción con el gancho al final, y después de confirmarla: aviso de stock bajo y ARCA en la venta, y resolución del aviso de stock bajo en la compra.
4. **R4 — Multi-tenant:** las funciones reciben el `tenantId` y filtran por él todas las lecturas (cliente, artículos, proveedor, configuración), igual que hoy. Nunca lo sacan de `datos`.
5. **R5 — Sucursal explícita:** la función usa solo la sucursal que recibe; no consulta `UsuarioSucursal` ni el header.
6. **R6 — Reglas del núcleo para todos:** quien llame a `crearVenta()` pasa por las mismas reglas que el POS: Nota de Crédito rechazada, receptor de la Factura A, stock suficiente (o permiso de negativo), formas de pago iguales al total, caja abierta (salvo diferido) y caja para cuenta corriente.
7. **R7 — El núcleo no conoce a quien lo llama:** `crearVenta()` y `crearCompra()` no saben si las llamó el POS, un pedido o la calle. Lo propio de cada flujo va en `alConfirmar`.
8. **R8 — Caja abierta (Q1, `CAJA-2`):** todo movimiento de dinero exige la caja abierta **de la sucursal de la operación** (R10), sea en efectivo o no: la venta y la compra la exigen también cuando se pagan en cuenta corriente. La venta diferida no se la exige al vendedor porque no mueve dinero hasta que se cobra en Caja, donde el cajero tiene su caja abierta.
9. **R9 — De dónde sale la sucursal (Q2, `CAJA-5`):** las rutas usan el `sucursalId` que devuelve `getAuthContext` (header `x-sucursal-id`, con el acceso ya validado: 403 si el usuario no tiene esa sucursal). Si el header no viene, usan la `EsDefault` del usuario. Si no hay ninguna, responden como hoy. Con D8 vale también para el cobro de cuenta corriente de clientes y el pago a proveedores.
10. **R10 — Caja de la sucursal (D8, `CAJA-3` y `CAJA-4`):** la caja de una operación es siempre de la sucursal de esa operación y la da el helper; ninguna ruta busca la caja sin sucursal. Si el usuario tiene la caja abierta en otra sucursal, la operación se rechaza con un mensaje que dice dónde. Un usuario no puede tener dos cajas abiertas.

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

  Scenario: Un pedido descuenta stock aunque la configuración no lo haga
    Given "La factura descuenta stock" está apagado y un artículo con stock 10
    When un flujo llama a crearVenta con descuentaStock true por 2 unidades
    Then valida y descuenta el stock, que queda en 8

  Scenario: Sin la opción manda la configuración
    Given "La factura descuenta stock" está apagado y un artículo con stock 10
    When el POS registra una Factura B por 2 unidades
    Then el stock sigue en 10, como hoy

  Scenario: Caja abierta en otra sucursal
    Given Ana tiene su caja abierta en Casa Central y también trabaja en Sucursal Norte
    When vende con el header x-sucursal-id de Sucursal Norte
    Then la respuesta es 400 con "Tu caja está abierta en Casa Central: cambiá a esa sucursal"
    And no se guarda nada

  Scenario: Lo mismo en cualquier operación con plata
    Given Ana tiene su caja abierta en Casa Central
    When registra un cobro de cuenta corriente, un pago a un proveedor, una NC, una ND o un gasto con el header de Sucursal Norte
    Then la respuesta es 400 con el mismo mensaje y no se guarda nada

  Scenario: El cobro de cuenta corriente usa la sucursal del header
    Given Ana tiene su caja abierta en Sucursal Norte y su sucursal por defecto es Casa Central
    When registra un cobro de cuenta corriente con el header de Sucursal Norte
    Then el cobro entra en la caja de Sucursal Norte

  Scenario: Una sola caja abierta por usuario
    Given Ana tiene su caja abierta en Casa Central
    When intenta abrir una caja en Sucursal Norte
    Then la respuesta es 400 con "Ya tenés una caja abierta en Casa Central"
    And no se abre ninguna caja
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Caracterización (`compras/route.test.ts`, nuevo) | Contra el código **actual**: 401, 400 de Zod, proveedor de otro comercio o inexistente (404), sin caja (400), artículo inexistente (404), formas de pago que no suman (400), y la transacción: cabecera, renglones, stock, costo, listas de precios, caja, movimiento y cuenta corriente. Se escribe y pasa **antes** de mover código. |
| Caracterización (`comprobantes/route.test.ts`, se amplía) | Lo que falta: qué creador se llama según el tipo y con qué datos (sucursal, caja, diferido, IVA), sin caja (400), cuenta corriente sin caja (400), formas de pago que no suman (400), modo diferido sin caja. También antes de mover código. |
| Unitario (`crearVenta.test.ts`) | Sucursal explícita, gancho dentro de la transacción, gancho que falla (sin ARCA), gancho que no corre si falla una validación, errores con `createError` y su código. `descuentaStock`: con `true` y la configuración apagada valida y descuenta; con `false` y la configuración prendida no toca el stock; sin la opción, la configuración. |
| Unitario (`crearCompra.test.ts`) | Lo mismo para la compra, más la caja obligatoria con pago en cuenta corriente (R8). |
| API (las dos rutas, después del paso de sucursal) | R9: con header usa esa sucursal; sin header, la `EsDefault`; sin ninguna, el error de hoy. El 403 de una sucursal ajena lo da `getAuthContext`, que ya tiene sus tests. |
| Unitario (`buscarCajaAbierta.test.ts`) | La caja abierta del usuario en esa sucursal; ninguna (cada ruta su mensaje); abierta en otra sucursal (400 con el nombre); filtra por `tenantId`. |
| API (después del paso de caja) | Para ventas, compras, `CtaCteCliente`, `proveedores/cta-cte`, NC, ND, gastos y `cobros/[id]`: caja en otra sucursal → 400 sin guardar nada; caja en la sucursal → como hoy. `CtaCteCliente` y `proveedores/cta-cte` con el header. Abrir caja con otra abierta en otra sucursal → 400. |
| E2E | Fases 7 Caja, 8 Ventas y 9 Compras, sin cambios. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/app/api/comprobantes src/app/api/compras src/lib/ventas src/lib/compras src/lib/caja src/app/api/caja src/app/api/CtaCteCliente src/app/api/proveedores src/app/api/gastos src/app/api/cobros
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
| `src/lib/caja/buscarCajaAbierta.ts` y su test (nuevos) | El helper de D8. |
| `src/app/api/caja/route.ts`, `CtaCteCliente/route.ts`, `proveedores/cta-cte/route.ts`, `comprobantes/nota-credito/route.ts`, `comprobantes/nota-debito/route.ts`, `gastos/route.ts`, `cobros/[id]/route.ts` y sus tests | Usan el helper (D8); la apertura controla una caja por usuario. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md): `getAuthContext` en las rutas, `createError.*` para lanzar, Zod en `src/lib/validations/`, ids `BigInt`, importes con `Number()`. Se mueve el código **tal cual**, sin reescribirlo ni "mejorarlo" de paso: cualquier cambio de lógica es un cambio visible y está fuera de esta spec.

---

## 11. Límites

- **Siempre:** tests de caracterización en verde **antes** de mover código; correr `pnpm test`, `tsc` y ESLint; filtrar por `tenantId` en todas las lecturas.
- **Preguntar antes:** cualquier cambio en el cuerpo o el status de una respuesta; tocar los creadores de `src/lib/services/comprobantes.ts`; modificar un test de caracterización para que pase.
- **Nunca:** cambiar comportamiento "de paso" (fuera de R9 y R10); importar `src/lib/marketplace/*` desde el núcleo; sacar el `tenantId`, la sucursal o `opciones` de `datos`; buscar una caja sin sucursal.

---

## 12. Preguntas resueltas (03/12/2026)

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Corregimos en esta spec las rarezas de E9 (cliente inexistente como error común, `Configuracion` sin usar en compras, compra en cuenta corriente que exige caja)? | **La caja siempre tiene que estar abierta** para cualquier movimiento de dinero, en efectivo o no: que la compra en cuenta corriente la exija es correcto (E10, R8). La venta diferida sigue igual, porque se cobra después en Caja con la caja abierta. Las otras dos rarezas no se corrigen acá: se anotan en el [ROADMAP](../../../docs/ROADMAP.md). |
| Q2 | Las rutas usan la sucursal `EsDefault` y no el header `x-sucursal-id`, a diferencia de la Nota de Crédito (E6). ¿Las pasamos al header? | **Sí, en esta spec.** Las rutas usan el header y, si no viene, la `EsDefault` (D6, R9). Es el único cambio visible y va como paso aparte, después de mover el código. |
| Q3 | ¿El gancho también en `crearCompra()`? El borrador solo lo nombra para la venta. | **Sí** (D4): la recepción del Marketplace (spec 12) tiene que marcar el pedido como recibido en la misma transacción que la compra. |
