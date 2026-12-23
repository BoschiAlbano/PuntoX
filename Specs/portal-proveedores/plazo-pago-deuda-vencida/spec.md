# 📅 Especificación Técnica (SDD): Plazo de pago y deuda vencida

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CTA-001` |
| **Versión** | `1.3.3` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 14/12/2026. 🟢 **Implementada y ✅ cerrada el 14/12/2026** (migración aplicada solo en la base de prueba; E2E completa sin fallas de esta spec: 2 esperas por tiempo de carga, repetidas en verde; commit `1d1660c` en master). Documentada en [docs/modules/clientes.md](../../../docs/modules/clientes.md) |
| **Fecha de actualización** | 2026-12-14 |
| **Módulos relacionados** | Clientes y cuenta corriente, Ventas, Notas de Crédito y de Débito, Resumen diario |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 3, etapa 1 (núcleo compartido) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CTA-1` a `CTA-4` y `CTA-6` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.8 (parte del núcleo), §8.1 · `PROV-D13` (plazo de pago) |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearVenta()` guarda el vencimiento) |
| **Habilita** | Motivo `DEUDA_VENCIDA` de los pedidos B2B (spec 8), vencimiento de las ventas desde un pedido y del contra entrega (specs 9 y 11), cobro al entregar aplicado a la factura (spec 11), NC y devoluciones aplicadas a su comprobante (specs 11, 13 y 25) y cuenta corriente en la calle, con los cobros que esperan la factura del pedido (specs 19 y 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.3.3 | 2026-12-14 | **Cierre de la spec, sin cambiar decisiones.** Queda 🟢 implementada y ✅ cerrada. Correcciones de hecho: (1) E4 decía que el POS ya mostraba el saldo y el disponible del cliente, pero el saldo no se mostraba en ningún lado (solo el "Margen disponible" del límite, con la cuenta corriente como forma de pago): `VentaFooter.tsx` suma "Saldo en cuenta corriente: $X" (con o sin la cuenta corriente activa, D11) y, debajo, el aviso de Q3 "Tiene $X vencidos hace N días". (2) **Bug encontrado en la E2E (8.22 y 8.23):** el selector "Aplicar a la factura" cortaba la fecha de la factura en UTC y una venta de las 22 h figuraba al día siguiente; se corrigió con `formatDiaComprobante` (hora Argentina, R8) y un test. (3) El resumen diario calcula con `estadoDeClientes()` en TypeScript, sin SQL propio (PD1): R1 queda garantizado por construcción y el test de equivalencia de §5.2 no hizo falta; `src/lib/resumen/r1.pantallas.test.ts` comprueba que las cuatro pantallas dan el mismo saldo, vencido y días de atraso. (4) Rutas reales (D7, sin rutas nuevas): `GET /api/clientes` devuelve `SaldoCtaCte`, `VencidoCtaCte` y `DiasAtrasoCtaCte` y el plazo en `Persona_Cliente.DiasPlazoPago` (también en `GET ?Id=`; el alta y la edición responden `diasPlazoPago`); `GET /api/CtaCteCliente` suma `resumen { saldo, vencido, diasAtraso, enEspera }`, `facturasPendientes` y, en cada movimiento, `vencimiento`, `pendiente`, `estadoPago`, `vencida`, `esperaFactura` y `facturaImputadaId` (`saldoTotal` y el saldo acumulado siguen igual); `POST /api/CtaCteCliente` es `.strict()` (un campo de más, `esperaFactura` incluido, da 400) y suma `facturaImputadaId`, con su schema en `src/lib/validations/pagoCtaCte.schema.ts`; `GET /api/ventas/clientes` devuelve `vencido` y `diasAtraso` y ya no filtra por `ActivarCtaCte`. (5) Comportamientos que la spec no anticipaba: el error del cobro se ve con su texto real (antes "[object Object]"); el 400 de `facturaImputadaId` dice "La factura elegida no existe" (de otro comercio o inexistente), "…no es una factura que sume a la cuenta corriente", "…no tiene deuda en la cuenta corriente de este cliente" (de otro cliente) o "…ya está pagada"; el listado de clientes marca "Vencida" con lo vencido y los días, pero el botón de deuda es rojo con cualquier deuda (componente compartido con proveedores). (6) §9 y §7 con los archivos y las pruebas reales. La migración `20261214130000_plazo_pago` se aplicó solo en la base de prueba, con autorización de Albano (0 clientes con plazo, 0 comprobantes con vencimiento, 0 de 6 cobros con factura o en espera). Pendientes menores en el [ROADMAP](../../../docs/ROADMAP.md). |
| 1.3.2 | 2026-12-14 | Aprobada con el [plan](plan.md) por Albano (14/12/2026). **Correcciones de hecho** del relevamiento del 14/12/2026, sin cambiar decisiones: líneas de §2 (NC `nota-credito/route.ts:112-117` y `:173-178`; ND `nota-debito/route.ts:103-106`; cobro diferido `cobros/[id]/route.ts:217-221`; `VentaFooter.tsx:467` y `:551`; resumen `diario.ts:200-237`); `opciones` de `crearVenta()` hoy solo tiene `descuentaStock` y `alConfirmar` es un parámetro aparte; la `FormaPago` de cuenta corriente se escribe en `createBaseComprobante`; el aviso del POS vive en `VentaFooter.tsx`. **Dos decisiones de Albano:** (1) **el cobro de una venta diferida a cuenta corriente** (`POST /api/cobros/[id]`) también guarda el vencimiento de D2, contado desde el **día del cobro** (con `fijarVencimientoPago()`: si ya tiene uno, no cambia); (2) **D11 se controla en el servidor:** `crearVenta()` responde 400 "El cliente no tiene habilitada la cuenta corriente" si una forma de pago es cuenta corriente y el cliente no la tiene activa o es el Consumidor Final. |
| 1.3.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.3.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con dos decisiones del usuario del 05/12/2026: **el contra entrega vence el día de la entrega** y **todo lo que se cobra en la calle es un cobro a rendir** (lo cobrado al entregar en el momento espera la factura del pedido). Falta que el usuario apruebe el texto. **Imputación** (`CTA-3`): las NC y las devoluciones se aplican primero a su comprobante de origen, y los cobros que esperan la factura de un pedido no se imputan hasta que se factura (D4, nueva D10). **Vencimiento por condición** (`CTA-4`): opción `vencimientoPago` de `crearVenta()` y `fijarVencimientoPago()` (nueva D9). **Cuenta corriente activa** (`CTA-2`): solo habilita comprar a plazo; el saldo vale para cualquier cliente identificado (D3, nueva D11, E8 y E9). Referencias: la cuenta corriente en la calle es de las specs 19 y 20 (la 22 se descartó). Escenarios, tests y preguntas Q4 y Q5. |
| 1.2.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.2.0 | 2026-12-04 | Cambio aprobado por el usuario con la [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (Q1): un cobro puede aplicarse a una factura (D8, `FacturaImputadaId`); D4 aplica primero esos cobros y el resto, como antes, del más viejo al más nuevo; estado de pago por factura; R9 y R10; escenarios y tests nuevos. Sin factura elegida, el resultado es el mismo que en 1.1.0. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D7 confirmadas y Q1 a Q3 resueltas con la propuesta (plazo vacío = sin plazo; saldo único en las cuatro pantallas; aviso informativo en el POS). |
| 1.0.0 | 2026-12-03 | Borrador: relevamiento del código, decisiones D1 a D7 propuestas y preguntas abiertas Q1 a Q3. |

---

## 1. Objetivo

Que la cuenta corriente de un cliente tenga **plazo** ("a 15 días") y que el comercio vea **cuánto de lo que le deben está vencido** y hace cuántos días.

En el rubro, el límite de crédito no alcanza: un cliente puede estar dentro de su límite y tener facturas vencidas hace un mes. Es del **núcleo**: lo usan las tiendas con sus clientes y los proveedores con las tiendas, sin preguntar por el tipo de comercio.

**Para quién:**
- El **comercio** que vende a cuenta corriente y necesita saber quién está atrasado.
- La spec 8, que manda a revisión el pedido de un cliente con deuda vencida (`PROV-D13`).

**Éxito:** el comercio le pone 15 días de plazo a "Kiosco Central". Una venta a cuenta corriente del 01/12 queda con vencimiento el 16/12. El 28/12, si no pagó, la pantalla de cuentas corrientes muestra "Vencido $85.000 · 12 días de atraso", el listado de clientes lo marca y el resumen diario lo lista. **El saldo es el mismo en todas las pantallas.**

---

## 2. Estado actual del código

Relevado el 03/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `Persona_Cliente` tiene `ActivarCtaCte`, `TieneLimiteCompra` y `MontoMaximoCtaCte`. No tiene plazo. El límite **no bloquea** la venta: el resumen diario avisa quién lo supera. | `prisma/schema.prisma`, `docs/modules/clientes.md:15` |
| E2 | Una venta a cuenta corriente es un comprobante con una `FormaPago` de tipo cuenta corriente (`FormaPago_CtaCte` con el cliente). Un cobro es un comprobante de tipo 7 (`Comprobante_CuentaCorriente`). Una Nota de Crédito que devuelve a la cuenta corriente lleva una `FormaPago` de cuenta corriente. **No hay imputación** de cobros a facturas: el saldo es debe menos haber. | `src/lib/services/comprobantes.ts`, `api/comprobantes/nota-credito/route.ts:107,168` |
| E3 | **El saldo se calcula en cuatro lugares, con reglas distintas:** | |
| E3a | La pantalla de cuentas corrientes: debe = todo comprobante con forma de pago cuenta corriente (incluidos los presupuestos); haber = cobros y Notas de Crédito. | `api/CtaCteCliente/route.ts:49-200` |
| E3b | El listado de clientes: suma **todas** las formas de pago de cuenta corriente, **incluidas las de las Notas de Crédito**, y resta los cobros. Una devolución a la cuenta corriente **aumenta** la deuda. | `api/clientes/route.ts:127-187` |
| E3c | El resumen diario: la misma regla que el listado, en SQL, con el mismo error. | `src/lib/resumen/diario.ts:200-235` |
| E3d | El buscador de clientes del POS: facturas A, B y C, remitos y Notas de Débito, menos cobros y Notas de Crédito. **No cuenta los presupuestos.** | `api/ventas/clientes/route.ts:70-225` |
| E4 | Pantallas: `/clientes/cuentas-corrientes` busca un cliente y muestra sus movimientos con el saldo acumulado y el registro de cobros; el listado de clientes marca a los que deben; el POS muestra el saldo y el disponible del cliente elegido (**el saldo no se mostraba**: solo el margen disponible del límite, con la cuenta corriente como forma de pago; corregido en 1.3.3). | `CuentasCorrientesCRUD.tsx`, `useCtaCte.ts`, `ClienteCRUD.tsx:366`, `ClienteSearch.tsx` |
| E5 | `Comprobante` tiene `Fecha` y no tiene vencimiento. | `prisma/schema.prisma` |
| E6 | El resumen diario corre una vez por día y lista, entre otras cosas, los clientes por encima de su límite. | `src/lib/resumen/diario.ts:67`, `vercel.json` |
| E7 | Los días se cuentan en hora Argentina con `rangoFechas.ts`. | `src/lib/utils/rangoFechas.ts` |
| E8 | Relevado el 05/12/2026: el buscador de clientes del POS calcula el saldo **solo de los clientes con la cuenta corriente activa**. Un cliente sin la marca que tenga deuda (por ejemplo, una NC o una venta a cuenta corriente anterior) figura sin saldo. | `api/ventas/clientes/route.ts:66-70` |
| E9 | La NC a cuenta corriente y la Nota de Débito a cuenta corriente **exigen la cuenta corriente activa**, igual que el cobro a cuenta corriente de una venta diferida. El cobro de cuenta corriente (`POST /api/CtaCteCliente`) no la exige. La venta no la controla en el servidor: el POS solo ofrece cuenta corriente si el cliente la tiene. | `nota-credito/route.ts:106-113`, `nota-debito/route.ts:97-104`, `cobros/[id]/route.ts:186-193`, `VentaFooter.tsx:454` |

---

## 3. Alcance

**Incluye:**
- `Persona_Cliente.DiasPlazoPago`, en el alta y la edición del cliente.
- `Comprobante.FechaVencimientoPago`, que guarda `crearVenta()` en las ventas a cuenta corriente y la Nota de Débito a cuenta corriente.
- **Un único cálculo de la cuenta corriente** (`src/lib/cuentaCorriente/`): saldo, vencido y días de atraso, usado en las cuatro pantallas de E3 (Q2).
- Lo vencido en la pantalla de cuentas corrientes, en el listado de clientes y en el resumen diario.
- Un aviso informativo en el POS (Q3).
- **Cobro aplicado a una factura** (D8, desde 1.2.0): campo opcional en el cobro, selector en la pantalla de cobros y estado de pago de cada factura.
- **Imputación de NC y devoluciones** a su comprobante de origen (D4, desde 1.3.0).
- **Vencimiento elegido por quien llama** (D9, desde 1.3.0): la opción `vencimientoPago` de `crearVenta()` y `fijarVencimientoPago()`.
- **Cobros que esperan su factura** (D10, desde 1.3.0): `EsperaFactura` en el cobro y `resolverCobrosEnEspera()`.
- **Cuenta corriente activa = comprar a plazo** (D11, desde 1.3.0): el saldo y las pantallas para cualquier cliente identificado.

**No incluye:**
- La tolerancia de deuda vencida del proveedor y el motivo `DEUDA_VENCIDA` (spec 8).
- Lo que la tienda ve de su deuda con un proveedor en el Marketplace (specs 7 y 8).
- Bloquear la venta por deuda vencida: igual que el límite, **avisa y no bloquea**. En la calle solo se toman pedidos: el crédito y la deuda vencida mandan el pedido a revisión (spec 19, D7).
- Plazos de pago en las compras a proveedores.
- Intereses por mora.
- Una tabla de imputación de cobros a facturas: la imputación se calcula (D4). El cobro solo guarda, si se eligió, la factura a la que se aplica (D8).
- Repartir un mismo cobro entre varias facturas elegidas: se elige una; lo que sobra sigue la regla de D4.
- El vencimiento en el ticket o en el PDF del comprobante.
- Saber a qué pedido pertenece un cobro que espera su factura: lo guarda el portal (spec 20). El núcleo solo sabe que espera (`SIS-4`).
- Cambiar el control de la NC a cuenta corriente (E9): lo hace la [spec 25](../devolucion-no-fiscal/spec.md) al ordenar la NC, con la regla de D11.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Plazo del cliente | `Persona_Cliente.DiasPlazoPago Int?`, de 0 a 365, solo si el cliente tiene cuenta corriente activada (nunca el Consumidor Final). **Vacío = sin plazo:** sus ventas no llevan vencimiento y nunca figuran vencidas, como hoy. **0 = contado:** vence el mismo día de la venta. Se edita en el alta y la ficha del cliente con `clientes:set`. | ✅ Confirmada (04/12/2026) |
| D2 | Vencimiento del comprobante | `Comprobante.FechaVencimientoPago DateTime? @db.Date` (un día calendario, sin hora). `crearVenta()` lo guarda **solo si la venta tiene una parte en cuenta corriente** y el cliente tiene plazo: día de la venta en hora Argentina + plazo. La Nota de Débito a cuenta corriente, igual. Desde 1.3.2, el cobro de una venta diferida a cuenta corriente también, contado desde el día del cobro. Si después cambia el plazo del cliente, los comprobantes ya emitidos **no cambian**. Los anteriores a esta spec quedan sin vencimiento. Desde 1.3.0, quien llama a `crearVenta()` puede pedir otro vencimiento (D9); sin pedirlo, esta regla. | ✅ Confirmada (04/12/2026) |
| D3 | Un solo cálculo | `src/lib/cuentaCorriente/` tiene la regla única: **debe** = la parte en cuenta corriente de las facturas A, B y C, presupuestos, remitos y Notas de Débito; **haber** = los cobros (tipo 7) y la parte en cuenta corriente de las Notas de Crédito y, desde la spec 25, de las devoluciones. Es la regla de la pantalla de cuentas corrientes (E3a). La usan las cuatro pantallas de E3: el saldo pasa a ser el mismo en todas. Desde 1.3.0 se calcula para **todo cliente identificado con movimientos**, tenga o no la cuenta corriente activa (D11, E8). | ✅ Confirmada (04/12/2026) · devoluciones y D11: ✅ aprobada (06/12/2026) |
| D4 | Qué está vencido | **Imputación** (`CTA-3`), en este orden: **(1)** cada cobro con factura elegida, a esa factura (D8); **(2)** cada NC o devolución, a su comprobante de origen (`Comprobante_NotaCredito.ComprobanteId` o `Comprobante_Devolucion.ComprobanteId`); **(3)** los cobros que esperan la factura de un pedido **no se imputan** mientras esperan (D10); **(4)** lo que sobra de (1) y (2) y los demás cobros, **del comprobante más viejo al más nuevo** (por fecha, como en el saldo acumulado de hoy). En (1) y (2) se aplica hasta la parte pendiente del comprobante y lo que sobra va a (4); el orden entre (1) y (2) no cambia lo pendiente. De cada comprobante queda una parte pendiente. **Vencido** = la suma de las partes pendientes cuyo vencimiento es **anterior a hoy** (día en hora Argentina). **Días de atraso** = días entre el vencimiento pendiente más viejo y hoy. Es una función pura, sin base, para testearla. | ✅ Confirmada (04/12/2026; ajustada en 1.2.0 por D8) · (2) y (3): ✅ aprobada (06/12/2026) |
| D5 | Dónde se ve | **Cuentas corrientes:** arriba, saldo, vencido y días de atraso; en los movimientos, la columna "Vence" y la marca "Vencida" en lo que sigue pendiente. **Listado de clientes:** la marca de deuda pasa a roja con "Vencida" cuando hay deuda vencida. **Ficha del cliente:** el campo "Plazo de pago (días)" en la sección de cuenta corriente. **POS:** el aviso de Q3. Desde 1.3.0, en todas, también los clientes sin la cuenta corriente activa que tengan saldo (D11), y en cuentas corrientes la línea "A cuenta de pedidos sin facturar" (D10). | ✅ Confirmada (04/12/2026) |
| D6 | Resumen diario | Nueva sección **"Clientes con deuda vencida"**: nombre, vencido y días de atraso, ordenados por días de atraso, con el mismo tope de filas que las otras secciones. La sección de límite pasa a usar el saldo de D3. | ✅ Confirmada (04/12/2026) |
| D7 | API | Sin rutas nuevas. `/api/clientes` (alta, edición y `GET ?Id=`) recibe y devuelve `DiasPlazoPago` y el listado suma `VencidoCtaCte`. `/api/CtaCteCliente` devuelve en cada movimiento su vencimiento y su parte pendiente, y un resumen con saldo, vencido y días de atraso. `/api/ventas/clientes` suma vencido y días de atraso. Permisos de siempre: `clientes:get` y `clientes:set`. | ✅ Confirmada (04/12/2026) |
| D8 | Cobro aplicado a una factura (1.2.0) | Un cobro (tipo 7) puede decir **a qué factura se aplica**: `Comprobante_CuentaCorriente.FacturaImputadaId BigInt?`. Se aplica primero a esa factura, hasta su parte pendiente; si sobra, el resto sigue la regla de D4. La factura tiene que ser del mismo cliente y comercio, con parte en cuenta corriente y algo pendiente. `POST /api/CtaCteCliente` suma `facturaImputadaId` opcional y la pantalla de cobro, el selector **"Aplicar a la factura"** con las facturas pendientes del cliente. De la imputación sale el **estado de pago** de cada factura: **Pagada**, **Pago parcial** (con lo que falta) o **Pendiente**; se calcula, no se guarda. Lo usa el cobro al entregar de la spec 11. Si la tienda no paga en la entrega, la factura queda pendiente en la cuenta corriente. | ✅ Confirmada (04/12/2026) |
| D9 | Vencimiento elegido por quien llama (1.3.0, `CTA-4`) | `crearVenta()` suma en `opciones` (spec 1, D3) **`vencimientoPago?`**: `{ tipo: "PLAZO_CLIENTE" }` (lo de D2), `{ tipo: "SIN_VENCIMIENTO" }` (la parte en cuenta corriente no vence hasta que se fije) o `{ tipo: "FECHA", fecha: "AAAA-MM-DD" }` (ese día, que puede ser anterior a la venta: un pedido entregado antes de facturarse vence el día de la entrega, `CTA-5`). Sin la opción, D2: el POS no cambia. R5 sigue valiendo: sin parte en cuenta corriente no se guarda nada. **`fijarVencimientoPago(tx, { tenantId, comprobanteId, fecha })`**, en `src/lib/cuentaCorriente/`, pone el vencimiento de un comprobante **que no lo tiene**; si ya tiene uno, no hace nada (idempotente; R4 sigue: un vencimiento puesto nunca cambia). La llama la spec 11 al marcar la entrega de un pedido contra entrega. El núcleo no sabe qué es un contra entrega: el portal elige la opción (`SIS-4`). | ✅ Aprobada (06/12/2026) |
| D10 | Cobros que esperan su factura (1.3.0, `CTA-3` y `CALLE-2`) | `Comprobante_CuentaCorriente.EsperaFactura Boolean @default(false)`. Un cobro que espera **cuenta en el saldo** desde que se registra, pero **no se imputa** a ninguna factura mientras espera: no baja lo vencido de otras facturas, así que lo vencido puede ser mayor que el saldo. Lo crea el paso de emitir el recibo de `registrarPagoCuentaCorriente()` (spec 20, D3) con `esperaFactura: true`, que no va junto con `facturaImputadaId`. **`resolverCobrosEnEspera(tx, { tenantId, cobroIds, facturaId })`**: con `facturaId`, les pone `FacturaImputadaId` y dejan de esperar (D8: hasta lo pendiente, el resto a lo más viejo); con `facturaId: null` (el pedido se anuló sin facturar), dejan de esperar y van a lo más viejo. La factura tiene que ser del mismo cliente y comercio. La llaman la spec 9 (al facturar el pedido, en su `alConfirmar`) y la spec 20 (si el pedido se anula). `POST /api/CtaCteCliente` no lo expone: es solo para los flujos del portal. | ✅ Aprobada (06/12/2026) |
| D11 | Cuenta corriente activa (1.3.0, `CTA-2`) | `ActivarCtaCte` habilita **comprar a plazo**: en el POS, la forma de pago cuenta corriente; en los pedidos, la condición `CTA_CTE` (spec 8). **No es condición para tener saldo:** la deuda de un contra entrega, los cobros, las NC, las devoluciones y el saldo a favor valen para cualquier cliente identificado. El cálculo (D3) y las pantallas (D5) incluyen a todo cliente con movimientos de cuenta corriente (corrige E8). El Consumidor Final genérico nunca tiene cuenta corriente. La NC a cuenta corriente deja de exigir la marca con la spec 25 (E9). La Nota de Débito y el cobro de una venta diferida a cuenta corriente la siguen exigiendo: son compras a plazo. Desde 1.3.2 también la exige `crearVenta()` en el servidor (400), no solo el POS. | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
model Persona_Cliente {
  // ...campos actuales
  /// Plazo de la cuenta corriente en días. Vacío: sin plazo (no vence).
  /// 0: contado (vence el día de la venta). SPEC-CTA-001 D1
  DiasPlazoPago Int?
}

model Comprobante {
  // ...campos actuales
  /// Vencimiento de la parte en cuenta corriente (día calendario en
  /// hora Argentina). Vacío: sin vencimiento. SPEC-CTA-001 D2
  FechaVencimientoPago DateTime? @db.Date
}

model Comprobante_CuentaCorriente {
  // ...campos actuales
  /// Factura a la que se aplica este cobro (opcional). SPEC-CTA-001 D8
  FacturaImputadaId BigInt?
  /// Cobro que espera la factura de un pedido: cuenta en el saldo y no se
  /// imputa hasta que se resuelve. SPEC-CTA-001 D10
  EsperaFactura     Boolean @default(false)

  @@index([FacturaImputadaId])
}
```

Migración sin datos: los clientes quedan sin plazo, los comprobantes sin vencimiento y los cobros sin factura y sin espera. No cambia nada hasta que el comercio carga un plazo o elige una factura al cobrar.

### 5.2 El cálculo (D3, D4)

```ts
// src/lib/cuentaCorriente/estado.ts — puro, sin base
interface MovimientoCtaCte {
  comprobanteId: number;
  fecha: Date;
  tipo: "DEBE" | "HABER";
  monto: number;                       // parte en cuenta corriente
  vencimiento: string | null;          // "AAAA-MM-DD"
  facturaImputadaId?: number | null;   // solo cobros (D8)
  origenId?: number | null;            // NC y devoluciones: el comprobante que acreditan (D4)
  esperaFactura?: boolean;             // cobros que esperan la factura de un pedido (D10)
}

interface EstadoCtaCte {
  saldo: number;
  vencido: number;
  diasAtraso: number;                  // 0 si no hay nada vencido
  pendientes: { comprobanteId: number; pendiente: number; vencimiento: string | null; vencida: boolean }[];
  /// Estado de pago de cada comprobante del debe (D8)
  estadosPago: { comprobanteId: number; total: number; pendiente: number; estado: "PAGADA" | "PARCIAL" | "PENDIENTE" }[];
  /// Suma de los cobros que esperan su factura (D10): ya están en el saldo
  enEspera: number;
}

function estadoCuentaCorriente(movimientos: MovimientoCtaCte[], hoy: string): EstadoCtaCte;

// src/lib/cuentaCorriente/vencimiento.ts (D9)
function fijarVencimientoPago(tx, args: { tenantId: bigint; comprobanteId: bigint; fecha: string }): Promise<void>;

// src/lib/cuentaCorriente/cobrosEnEspera.ts (D10)
function resolverCobrosEnEspera(tx, args: { tenantId: bigint; cobroIds: bigint[]; facturaId: bigint | null }): Promise<void>;
```

- `src/lib/cuentaCorriente/movimientos.ts` lee de la base los movimientos de uno o varios clientes de un comercio con la regla de D3. Es la única consulta de la cuenta corriente de clientes.
- Orden del cálculo (D4, `CTA-3`): (1) cada cobro con factura se aplica a ella hasta su pendiente; (2) cada NC o devolución, a su comprobante de origen hasta su pendiente; (3) los cobros que esperan quedan afuera de la imputación (suman en `enEspera` y en el saldo); (4) lo que sobra de (1) y (2) y los cobros sin factura se imputan del más viejo al más nuevo.
- Si el haber supera al debe, el saldo queda negativo (a favor del cliente) y no hay nada vencido.
- El resumen diario puede calcularlo en SQL por rendimiento, siempre que un test compare su resultado con `estadoCuentaCorriente()` sobre los mismos datos.

### 5.3 Reglas

1. **R1 — Un solo saldo:** las cuatro pantallas de E3 muestran el mismo saldo para el mismo cliente.
2. **R2 — Sin plazo no hay vencido:** un comprobante sin vencimiento nunca suma a lo vencido, pero sí al saldo y a la imputación.
3. **R3 — Vencido es estricto:** un comprobante que vence hoy todavía no está vencido; mañana sí.
4. **R4 — El vencimiento no se recalcula:** cambiar el plazo del cliente no toca los comprobantes emitidos.
5. **R5 — Solo con parte en cuenta corriente:** una venta pagada toda de contado no guarda vencimiento, aunque el cliente tenga plazo.
6. **R6 — Avisa, no bloquea:** la deuda vencida no impide vender en el POS (como el límite, E1).
7. **R7 — Multi-tenant:** los movimientos se leen con el `tenantId` de la sesión (o del comercio del resumen) y el cliente tiene que ser de ese comercio.
8. **R8 — Fechas en hora Argentina:** el día de la venta, el vencimiento y "hoy" salen de `rangoFechas.ts`.
9. **R9 — Sin factura elegida, como en 1.1.0:** si ningún cobro tiene factura, saldo, vencido, días de atraso y pendientes son idénticos a los de la regla de D4 sola.
10. **R10 — La imputación no cambia el saldo:** elegir o no una factura cambia qué queda pendiente y qué está vencido, nunca el saldo.
11. **R11 — NC y devolución a su origen (1.3.0):** una NC o una devolución a cuenta corriente baja primero lo pendiente de su comprobante de origen; si ese comprobante ya está pagado, lo que sobra va a lo más viejo o queda a favor.
12. **R12 — El cobro que espera no se imputa (1.3.0):** mientras `EsperaFactura` es verdadero, el cobro baja el saldo y no cambia lo pendiente ni lo vencido de ninguna factura. Se resuelve una sola vez.
13. **R13 — Un vencimiento se pone una vez (1.3.0):** `fijarVencimientoPago()` solo completa el que falta; nunca cambia uno puesto.
14. **R14 — Saldo para cualquier cliente identificado (1.3.0, `CTA-2`):** el cálculo y las pantallas no miran `ActivarCtaCte`; esa marca solo decide si se le puede vender a plazo.

### 5.4 Interfaz

- **Ficha del cliente:** en la sección de cuenta corriente, "Plazo de pago (días)" con la ayuda "Vacío: sin plazo. 0: contado". Deshabilitado si la cuenta corriente no está activada.
- **Cuentas corrientes:** tres tarjetas arriba (Saldo, Vencido, Días de atraso; las dos últimas en rojo si hay algo vencido) y la columna "Vence" en los movimientos, con la marca "Vencida".
- **Listado de clientes:** la marca de deuda en rojo con el texto "Vencida" si hay deuda vencida.
- **Cobro de cuenta corriente (D8):** selector opcional "Aplicar a la factura" con las facturas pendientes del cliente (número, fecha, pendiente, vencimiento); vacío = a lo más viejo. Un cobro mayor que el pendiente de la factura avisa que el resto va a lo más viejo.
- **Movimientos:** la columna "Estado" en cada factura (Pagada, Pago parcial: faltan $X, Pendiente).
- **Cobros que esperan (D10):** en cuentas corrientes, debajo del saldo, "A cuenta de pedidos sin facturar: $24.000"; el cobro figura en los movimientos con la marca "Espera la factura". Así se entiende un vencido mayor que el saldo.
- **POS (Q3):** al elegir un cliente con deuda vencida, debajo del saldo: "Tiene $85.000 vencidos hace 12 días". No bloquea.
- **Resumen diario:** la sección nueva, con el formato de las existentes.

---

## 6. Criterios de aceptación

```gherkin
Feature: Plazo de pago y deuda vencida

  Scenario: La venta a cuenta corriente guarda el vencimiento
    Given "Kiosco Central" con cuenta corriente y 15 días de plazo
    When se le vende a cuenta corriente el 01/12/2026
    Then el comprobante vence el 16/12/2026

  Scenario: Venta mixta
    Given un cliente con 15 días de plazo
    When paga $20.000 en efectivo y $30.000 a cuenta corriente
    Then el comprobante guarda el vencimiento
    And al saldo y a lo vencido solo suman los $30.000

  Scenario: Venta de contado a un cliente con plazo
    When el cliente paga todo en efectivo
    Then el comprobante no guarda vencimiento

  Scenario: Cliente sin plazo
    Given un cliente con cuenta corriente y sin plazo
    When se le vende a cuenta corriente
    Then el comprobante no guarda vencimiento
    And esa deuda nunca figura vencida

  Scenario: Deuda vencida con cobros imputados a lo más viejo
    Given un cliente con 15 días de plazo
    And una venta de $50.000 del 01/11 (vence el 16/11) y otra de $85.000 del 01/12 (vence el 16/12)
    And un cobro de $50.000 del 20/11
    When se consulta el 28/12
    Then el saldo es $85.000
    And el vencido es $85.000 con 12 días de atraso

  Scenario: Lo que vence hoy no está vencido
    Given una venta que vence el 16/12
    When se consulta el 16/12
    Then el vencido es $0
    And el 17/12 figura vencida con 1 día de atraso

  Scenario: La Nota de Crédito baja lo vencido
    Given $85.000 vencidos
    When se emite una Nota de Crédito de $15.000 a cuenta corriente
    Then el vencido es $70.000

  Scenario: Cambiar el plazo no toca lo emitido
    Given una venta que vence el 16/12
    When el plazo del cliente pasa de 15 a 30 días
    Then esa venta sigue venciendo el 16/12

  Scenario: El saldo es el mismo en todas las pantallas
    Given un cliente con una venta a cuenta corriente de $100.000 y una Nota de Crédito a cuenta corriente de $10.000
    Then la pantalla de cuentas corrientes, el listado de clientes, el POS y el resumen diario muestran saldo $90.000

  Scenario: Resumen diario
    Given dos clientes con deuda vencida
    When se arma el resumen diario
    Then la sección "Clientes con deuda vencida" los lista con lo vencido y los días de atraso
    And el que tiene más días de atraso va primero

  Scenario: Aviso en el POS sin bloquear
    Given un cliente con $85.000 vencidos hace 12 días
    When el cajero lo elige en el POS
    Then ve "Tiene $85.000 vencidos hace 12 días"
    And puede terminar la venta a cuenta corriente

  Scenario: Plazo sin cuenta corriente
    When se guarda un cliente con plazo y sin cuenta corriente activada
    Then responde 400

  Scenario: Cobro aplicado a una factura (1.2.0)
    Given una factura de $50.000 de octubre y otra de $85.000 de noviembre, las dos pendientes
    When se registra un cobro de $85.000 aplicado a la de noviembre
    Then la de noviembre queda "Pagada" y la de octubre sigue "Pendiente" por $50.000
    And el saldo es $50.000

  Scenario: Cobro mayor que la factura elegida
    Given la factura de noviembre debe $85.000 y la de octubre $50.000
    When se registra un cobro de $100.000 aplicado a la de noviembre
    Then la de noviembre queda "Pagada" y los $15.000 restantes van a la de octubre, que queda "Pago parcial: faltan $35.000"

  Scenario: Factura de otro cliente
    When se registra un cobro aplicado a una factura de otro cliente
    Then responde 400

  Scenario: Sin factura elegida, como antes
    Given cobros sin factura elegida
    Then el saldo, lo vencido, los días de atraso y los pendientes son los mismos que en la versión 1.1.0

  Scenario: La NC baja la deuda de su factura (1.3.0)
    Given una factura de $50.000 de octubre y otra de $85.000 de noviembre, las dos pendientes
    When se emite una NC de $15.000 de la factura de noviembre a cuenta corriente
    Then la de noviembre queda "Pago parcial: faltan $70.000" y la de octubre sigue "Pendiente" por $50.000

  Scenario: NC de una factura ya pagada
    Given la factura de noviembre está pagada y la de octubre debe $50.000
    When se emite una NC de $15.000 de la factura de noviembre a cuenta corriente
    Then los $15.000 van a la de octubre, que queda "Pago parcial: faltan $35.000"

  Scenario: Venta sin vencimiento hasta que se fije (1.3.0)
    Given un cliente con 15 días de plazo
    When un flujo llama a crearVenta a cuenta corriente con vencimientoPago SIN_VENCIMIENTO el 01/12
    Then el comprobante no guarda vencimiento y no figura vencido
    And cuando se llama a fijarVencimientoPago con el 03/12, vence el 03/12 y el 04/12 figura vencido

  Scenario: Un vencimiento puesto no cambia
    Given un comprobante que vence el 16/12
    When se llama a fijarVencimientoPago con el 03/12
    Then sigue venciendo el 16/12

  Scenario: Vencimiento con fecha anterior a la venta
    When un flujo llama a crearVenta el 03/12 con vencimientoPago FECHA 01/12
    Then el comprobante vence el 01/12 y el 02/12 ya figuraba vencido

  Scenario: Cobro que espera la factura (1.3.0)
    Given un cliente que debe $50.000 vencidos de octubre
    When se registra un cobro de $24.000 que espera la factura de un pedido
    Then el saldo es $26.000, lo vencido sigue en $50.000 y "A cuenta de pedidos sin facturar" muestra $24.000
    And cuando se factura el pedido por $24.000 y se resuelve el cobro con esa factura, la factura queda "Pagada" y lo vencido sigue en $50.000

  Scenario: El pedido se anula sin facturar
    Given un cobro de $24.000 que espera la factura de un pedido y $50.000 vencidos de octubre
    When se resuelve el cobro sin factura
    Then los $24.000 van a la de octubre, que queda "Pago parcial: faltan $26.000"

  Scenario: Cliente sin la cuenta corriente activa con deuda (1.3.0)
    Given un cliente sin la cuenta corriente activa con una factura contra entrega de $40.000 sin pagar
    Then el listado de clientes, la pantalla de cuentas corrientes, el POS y el resumen diario muestran saldo $40.000
    And en el POS no se le ofrece cuenta corriente como forma de pago
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`estado.test.ts`, 1.3.0) | R11: NC y devolución a su origen, origen ya pagado, origen de otro cliente ignorado. R12: cobro que espera (saldo sí, imputación no, `enEspera`), resuelto con factura y sin factura. El orden entre (1) y (2) no cambia lo pendiente. |
| Unitario (`estado.test.ts`) | D8 y R9/R10: cobro con factura, cobro mayor que la factura, varios cobros a la misma factura, factura ya pagada, estado de pago; test de caracterización: sin factura elegida, resultado idéntico a la regla de D4 sola. D4 completo: imputación del más viejo al más nuevo, venta mixta, R2, R3 (vence hoy), Nota de Crédito, saldo a favor, varios vencimientos, días de atraso, cambio de mes y de año. |
| Unitario (`movimientos.test.ts`) | La regla de D3 con Prisma simulado: qué tipos suman al debe y al haber, solo la parte en cuenta corriente, filtro por comercio. |
| Unitario (`crearVenta.test.ts`, se amplía) | D2 y R5: con y sin plazo, mixta, toda de contado, día en hora Argentina (venta a las 22:30). D9: las tres opciones de `vencimientoPago`, fecha anterior a la venta, sin parte en cuenta corriente. |
| Unitario (`vencimiento.test.ts`, `cobrosEnEspera.test.ts`) | D9 y R13: fija el que falta, no cambia uno puesto, filtra por comercio. D10: resolver con factura (del mismo cliente; de otro → error), sin factura, dos veces → error. |
| API (`clientes`, `CtaCteCliente`, `ventas/clientes`, se amplían) | `facturaImputadaId` (de otro cliente o comercio → 400, sin pendiente → 400); `DiasPlazoPago` (0–365, sin cuenta corriente → 400, Consumidor Final), vencido en las respuestas, R1 con la misma base. R14: saldo de un cliente sin la cuenta corriente activa en las cuatro pantallas. `POST /api/CtaCteCliente` no acepta `esperaFactura`. |
| Resumen (`diario.test.ts`, se amplía) | La sección nueva y que su cálculo coincida con `estadoCuentaCorriente()`. |
| Componente | Tarjetas y columna "Vence" en cuentas corrientes, marca en el listado, aviso en el POS. |
| E2E | Fases 5 Clientes (5.12 a 5.14: plazo en la ficha, límites 0–365 y tarjetas de cuentas corrientes) y 8 Ventas (8.21 a 8.23: venta a cuenta corriente con vencimiento y cobro aplicado a la factura). Agrega columnas a `Persona_Cliente` y `Comprobante`: corresponde la suite completa al cerrar (hecha el 14/12/2026). |
| Resumen entre pantallas (`r1.pantallas.test.ts`, 1.3.3) | Los mismos datos simulados dan el mismo saldo, vencido y días de atraso en el listado de clientes, cuentas corrientes, el POS y el resumen diario (R1). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/cuentaCorriente src/lib/ventas src/lib/resumen src/app/api/clientes src/app/api/CtaCteCliente src/app/api/ventas
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # DiasPlazoPago, FechaVencimientoPago, FacturaImputadaId y EsperaFactura (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_plazo_pago` | `DiasPlazoPago`, `FechaVencimientoPago`, `FacturaImputadaId`, `EsperaFactura`. |
| `src/lib/services/comprobantes.ts` (`registrarPagoCuentaCorriente`) | Guarda la factura elegida (D8) y la espera (D10). |
| `src/lib/cuentaCorriente/vencimiento.ts`, `cobrosEnEspera.ts` (nuevos) | `fijarVencimientoPago()` (D9) y `resolverCobrosEnEspera()` (D10). |
| `src/lib/cuentaCorriente/estado.ts` (nuevo) | El cálculo puro (D4). |
| `src/lib/cuentaCorriente/movimientos.ts` (nuevo) | La lectura única de movimientos (D3). |
| `src/lib/ventas/crearVenta.ts`, `api/comprobantes/nota-debito/route.ts` | Guardan el vencimiento (D2); la venta, con la opción de D9. |
| `src/lib/validations/cliente.schema.ts` | `DiasPlazoPago` (`diasPlazoPagoSchema`, 0–365 o vacío). |
| `src/lib/validations/pagoCtaCte.schema.ts` (nuevo, 1.3.3) | El body de `POST /api/CtaCteCliente`, `.strict()`, con `facturaImputadaId`. |
| `src/lib/clientes/consumidorFinal.ts` (nuevo, 1.3.3) | `esConsumidorFinal()`, el criterio por nombre que repetían `ensureConsumerFinal` y otros lugares. |
| `src/lib/utils/rangoFechas.ts` (1.3.3) | `sumarDias` exportada, `fechaDbAString` y `fechaStringADb` para las fechas `@db.Date` (PD3). |
| `api/cobros/[id]/route.ts` (1.3.3) | El cobro de una venta diferida a cuenta corriente guarda el vencimiento, contado desde el día del cobro (1.3.2, PQ1). |
| `api/clientes/route.ts`, `api/CtaCteCliente/route.ts`, `api/ventas/clientes/route.ts`, `src/lib/resumen/diario.ts` | Pasan a usar el cálculo único (D3, D6, D7). |
| `ClienteForm.tsx`, `CuentasCorrientesCRUD.tsx`, `useCtaCte.ts`, `ClienteCRUD.tsx`, `ClienteSearch.tsx`, `VentaFooter.tsx`, `cliente.adapter.ts`, `ventaStore.ts` | Interfaz (D5): el aviso del POS vive en `VentaFooter.tsx`; `ClienteSearch.tsx` solo mapea `vencido` y `diasAtraso` (1.3.3). |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md): importes con `Number()` antes de sumar, fechas en hora Argentina con `rangoFechas.ts`, Zod en `src/lib/validations/`, `getAuthContext` y `handleError`. El cálculo es una función pura, como `src/lib/comprobantes/notaCredito.ts`. Nada de esta spec pregunta por el tipo de comercio.

---

## 11. Límites

- **Siempre:** las cuatro pantallas con el cálculo único (R1); tests de imputación y de fechas en hora Argentina; la suite completa de E2E al cerrar.
- **Preguntar antes:** bloquear una venta por deuda vencida; repartir un cobro entre varias facturas elegidas; cambiar qué tipos de comprobante suman al debe o al haber (D3); guardar la imputación en una tabla.
- **Nunca:** aplicar un cobro a una factura de otro cliente o de otro comercio; recalcular vencimientos ya emitidos ni cambiar uno puesto; imputar un cobro que espera antes de resolverlo; calcular el saldo de clientes fuera de `src/lib/cuentaCorriente/`; contar los días en UTC; dar cuenta corriente al Consumidor Final.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las tres propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | El borrador dice "vacío o 0 = contado". Con esa regla, todas las tiendas que ya venden a cuenta corriente (sin plazo cargado) verían **toda su deuda vencida** al día siguiente de cada venta. ¿Qué significa un plazo vacío? | **Vacío = sin plazo**, como hoy: no vence. **0 = contado**: vence el mismo día. Así a nadie le cambia nada hasta que cargue un plazo (D1). |
| Q2 | El saldo se calcula en cuatro lugares con reglas distintas (E3): el listado de clientes y el resumen diario suman las Notas de Crédito como deuda, y el POS no cuenta los presupuestos. ¿Lo unificamos en esta spec? | **Sí.** Sin un saldo único no hay una deuda vencida confiable, y la spec 8 la va a usar para decidir. Se toma la regla de la pantalla de cuentas corrientes (D3), que es la que muestra el detalle. Es un **cambio visible**: en el listado de clientes y el resumen diario cambia el saldo de quien tenga Notas de Crédito a cuenta corriente, y en el POS el de quien tenga presupuestos a cuenta corriente. |
| Q3 | El borrador no lo pide, pero la tienda también se beneficia: ¿mostramos en el POS un aviso de deuda vencida al elegir el cliente? | **Sí, solo informativo** (R6), en el mismo lugar donde hoy se ve el saldo. El cajero decide. |

### Preguntas de la revisión del flujo completo (05/12/2026)

Las decidió el usuario; falta que apruebe el texto de esta versión.

| # | Pregunta | Resolución |
|---|---|---|
| Q4 | ¿Cuándo vence la deuda de un pedido contra entrega? Antes se había decidido "sin vencimiento" (spec 9, Q2), y así un contra entrega que no se pagaba nunca figuraba vencido. | **Vence el día de la entrega** (`CTA-4`): se factura sin vencimiento y se fija al entregar (D9). Desde el día siguiente cuenta como deuda vencida. |
| Q5 | ¿Cómo entra lo que se cobra al entregar en el momento, cuando el pedido todavía no se facturó? | **Como cobro a rendir que espera la factura del pedido** (`CALLE-2`): baja el saldo enseguida y se aplica a la factura cuando la caja la emite (D10). |
