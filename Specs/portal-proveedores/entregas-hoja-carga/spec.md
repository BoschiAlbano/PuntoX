# 📦 Especificación Técnica (SDD): Entregas, hoja de carga y cobro de lo entregado

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-008` |
| **Versión** | `1.5.4` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 17/12/2026. 🟢 **Implementada y cerrada el 18/12/2026** ([módulo](../../../docs/modules/entregas.md)) |
| **Fecha de actualización** | 2026-12-18 |
| **Módulos relacionados** | Portal del proveedor (entregas), Pedidos B2B, Notas de Crédito, Cuenta corriente y cobros, Caja, Bajas de artículos, Impresión, Notificaciones, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 11, etapa 2 · incluye la nota del usuario "Cobro de lo entregado" |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CAJA-6`, `STOCK-6` (con `registrarBaja()`), `CTA-7` y, con otras, de `STOCK-4`, `CTA-4`, `CTA-5`, `CTA-9`, `CALLE-5`, `COMP-3` y `TIENDA-3` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.5, §3.7 (de `FACTURADO` en adelante), §2.6.3 (`/portal-proveedor/entregas`), §8.2 (`Reparto`; `PedidoB2B` y `DetallePedidoB2B`: entrega), §10.1 · `PROV-D24` |
| **Depende de** | [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (pedido facturado), [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) (zona y fecha estimada), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (saldo e imputación; desde su 1.3.0, la NC aplicada a su factura y `fijarVencimientoPago()`), [SPEC-COMP-003](../devolucion-no-fiscal/spec.md) (`crearNotaCredito()` y `crearDevolucion()` con sucursal explícita) |
| **Habilita** | Recepción de la tienda (spec 12), retiros de devoluciones (spec 13), reparto desde el teléfono (spec 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.5.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D14 confirmadas y Q1 a Q6 resueltas con la propuesta. En Q1 el usuario agrega: si la tienda no paga en la entrega, la factura queda en la cuenta corriente (D8, cualquier condición de pago). La spec 3 sube a 1.2.0 con el cobro aplicado a una factura (su D8). |
| 1.2.0 | 2026-12-04 | Cambio aprobado con la [SPEC-PROV-010](../devoluciones-cambios/spec.md) (su D8): una parada puede ser un pedido **o** un retiro de devolución (`ParadaReparto.PedidoId` opcional y `SolicitudDevolucionId`); "Para entregar" suma la pestaña "Retiros" y la hoja de carga, lo que hay que retirar y lo que sale para los cambios. |
| 1.2.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.3.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con decisiones del usuario del 05/12/2026; falta que apruebe el texto. **NC o devolución en el depósito** (`STOCK-4`, `STOCK-5`, `CTA-9`): la diferencia se acredita con `crearNotaCredito()` o, si el pedido se facturó con presupuesto o remito, con `crearDevolucion()` (spec 25), a cuenta corriente por defecto (D6, D7). **El contra entrega vence el día de la entrega** (`CTA-4`, D8). **Lo cobrado de más** es otro cobro sin factura (`CTA-7`, R4). **Pendientes para la caja** (`CAJA-6`, nueva D15): quien no puede usar la caja del depósito marca la parada y la NC o el cobro quedan para la caja; también la NC de una factura sin autorizar en ARCA (`COMP-3`). **Bajas** (`STOCK-6`, nueva D16): el relevamiento encontró que no hay código que registre bajas (E4); esta spec crea `registrarBaja()` en el núcleo. **Lo que confirma la tienda** se ve en la parada (`TIENDA-3`, nueva D17). **Una parada se marca una sola vez** (`CALLE-5`, R9). **Anular un pedido facturado** sin cargarlo (R2). Referencias: la spec 20 cobra a rendir, sin caja propia (Q2). Escenarios y tests nuevos. |
| 1.4.0 | 2026-12-06 | Cambio propuesto a pedido del usuario, al revisar el día completo de un proveedor con local ([flujo-y-reglas](../flujo-y-reglas.md) 1.1.0); falta que apruebe el texto. **Entregar en el local** (nueva D18): el pedido facturado que el cliente pasa a buscar se entrega sin carga, con las mismas reglas de una parada (parcial con NC o devolución, cobro en la caja o pendiente para la caja, vencimiento del contra entrega, recepción de la tienda). Pestaña "Para retirar", `EntregaEnLocal` y `RetiroNombre` en el pedido, rutas, R2, R12 y R13, interfaz, escenarios, tests y Q7 a Q9. |
| 1.5.2 | 2026-12-17 | **Plan aprobado por Albano** (17/12/2026) con PQ1 a PQ5 como se propusieron: D19 a D23. Correcciones del plan: D9 y D10 ya las implementó la spec 3 (`FacturaImputadaId`, imputación, selector y estado por factura) y `POST /api/CtaCteCliente` ya acepta la factura; `EstadoPedidoB2B` suma los 5 estados de esta spec. |
| 1.5.3 | 2026-12-17 | **Decisiones de implementación aprobadas por Albano** (17/12/2026): D24 a D29. El escenario "Una parada que falla no frena al resto" se reescribe según D24. |
| 1.5.4 | 2026-12-18 | **Implementada y cerrada.** Sin decisiones nuevas. Precisiones de lo construido: el **cheque** (D8) se carga con medio y monto, como hoy en Cuentas corrientes, sin banco ni número (a confirmar por Albano, en el ROADMAP); **corregir** (D12, D21) responde 409 si el pedido cambió después de esa parada; los cobros bloquean la numeración de recibos antes de leer lo que debe la factura, para que dos simultáneos no superen lo pendiente (R4); los totales por medio de "Cerrar carga" (D11) son los de la pestaña del navegador. |
| 1.5.0 | 2026-12-06 | **Decisiones del usuario (06/12/2026):** las transiciones de esta spec son las de la **tabla única de estados** (T11 a T17 de flujo-y-reglas §4.1) y las hace `transicionarPedido()` de la spec 8, que deja el historial (R2). **El día de entrega en los avisos:** al armar la carga, si su fecha es distinta de la del pedido, el pedido toma la de la carga y la tienda recibe "Tu pedido llega el miércoles 16/12" (D14). Falta que el usuario apruebe el texto. |

---

## 1. Objetivo

Que el proveedor **organice el reparto** y **cierre cada entrega en el sistema**:

1. Elige los pedidos facturados que salen, por zona y fecha, y arma la **hoja de carga**. La hoja tiene el total por artículo para cargar el vehículo y la lista de paradas, con lo que hay que cobrar en cada una.
2. Al volver, marca cada parada: **entregado**, **entregado parcial** (la diferencia se corrige con una nota de crédito con motivo) o **no entregado**.
3. En el mismo paso **registra el cobro**: cuánto, con qué medio (efectivo, transferencia, cheque) y **a qué factura**, para que esa factura quede **pagada** (nota del usuario, 04/12/2026).

**Para quién:**
- El **proveedor** (administración y depósito), que hoy arma la carga en papel y después actualiza los cobros a mano.
- La **tienda**, que se entera de la entrega (y, en la spec 12, la confirma).

**Éxito:** el lunes, "Distribuidora Norte" filtra la zona "Centro" con entrega el martes y arma la carga N.º 15 con 8 pedidos. Imprime la hoja: 40 cajas de Coca-Cola y 16 de Sprite para cargar, y 8 paradas. "Almacén Don Pepe" es contra entrega, por $124.630.

El martes, al volver, la administración cierra la carga:
- 7 paradas entregadas;
- "Almacén Don Pepe" pagó $124.630 en efectivo, y su factura queda **Pagada**;
- "Kiosco Sur" rechazó 2 cajas rotas: se emite la NC con motivo "Rotura" y las cajas se dan de baja;
- "Maxikiosco Norte" estaba cerrado y vuelve a "Para entregar".

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El **cobro de cuenta corriente** es un comprobante tipo 7 con sus formas de pago (efectivo, tarjeta, transferencia, cheque con `chequeId`). Se registra con `registrarPagoCuentaCorriente()` desde `POST /api/CtaCteCliente`, con caja abierta, y mueve los totales de la caja. **No dice a qué factura se aplica.** | `services/comprobantes.ts:833`, `api/CtaCteCliente/route.ts` |
| E2 | Con la spec 3, el saldo y lo vencido se calculan imputando los cobros y las NC **del comprobante más viejo al más nuevo**. De cada comprobante queda una parte pendiente. | [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) D4 |
| E3 | La **Nota de Crédito** se emite desde una factura, por renglones (`calcularNotaCredito()`), devuelve el stock a la sucursal donde se hace y va a ARCA si corresponde. No tiene motivo. Con la spec 25 pasa a `crearNotaCredito()` con sucursal explícita y devuelve stock solo si la factura lo descontó; la misma spec suma la **devolución** de presupuestos y remitos. | `api/comprobantes/nota-credito/route.ts`, `src/lib/comprobantes/notaCredito.ts`, [spec 25](../devolucion-no-fiscal/spec.md) |
| E4 | **Bajas de artículos:** existen las tablas `BajaArticulo` (artículo, motivo, cantidad, fecha, observación, sucursal) y `MotivoBajas` (por comercio), pero **no hay código que registre una baja ni que descuente stock por ella** (relevado el 05/12/2026: solo se borran al reiniciar un comercio). `BajaArticulo` no guarda quién la hizo. | `prisma/schema.prisma`, `api/admin/tenants/route.ts:542`, `src/lib/tenant/reset.ts` |
| E5 | Impresión de comprobantes en ticket y en PDF A4 (SPEC-COMP-002). | `TicketImpresion.tsx`, `src/lib/comprobantes/pdf/` |
| E6 | `/api/cobros` es otra cosa: el cobro en caja de las ventas **diferidas**. | `api/cobros/route.ts` |
| E7 | Con las specs 8 a 10: `PedidoB2B` (`FACTURADO`, condición de pago, sucursal de entrega, `FechaEntregaEstimada`, `ZonaRepartoId`), renglones con `CantidadFacturada` y `AgregadoAlFacturar`, y la venta contra entrega a cuenta corriente sin vencimiento hasta la entrega (spec 9, 1.4.0). | specs 8, 9 y 10 |
| E8 | Con la spec 1 (1.2.0), la caja de una operación es la del usuario en la sucursal de la operación (`CAJA-3`): el que marca una parada desde otra sucursal, o sin caja, no puede registrar la NC ni el cobro. | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) D8 |

---

## 3. Alcance

**Incluye:**
- La pantalla **`/portal-proveedor/entregas`**: pedidos para entregar, con filtros por fecha, zona, localidad y cliente.
- **`Reparto`** (hoja de carga) y sus **paradas**; armado, salida y cierre.
- **Impresión** de la hoja en A4 y en ticket.
- Marcar cada parada: entregado, parcial, no entregado; y, con un no entregado definitivo, **anular** el pedido con NC total.
- La **NC por diferencia** (o la devolución, si el pedido se facturó con presupuesto o remito) con motivo por renglón, y la baja de la mercadería rota o vencida.
- **`registrarBaja()`** en el núcleo (D16), que también usan las specs 13 y 19.
- Los **pendientes para la caja** (D15): NC por emitir y cobros por registrar.
- Fijar el vencimiento del contra entrega al entregar (D8).
- El **cobro al entregar**, aplicado a la factura del pedido, y el **estado de pago** de la factura.
- La **imputación de un cobro a una factura**, como cambio a la spec 3 (D9, Q1).
- "Enviar a entregas" desde una factura del POS (Q5).
- Avisos a la tienda y el módulo de permisos `entregas`.
- **Entregar en el local** (D18, 1.4.0): lo que el cliente pasa a buscar por el depósito, sin carga.

**No incluye:**
- La confirmación de la tienda (spec 12) y los retiros de devoluciones en la carga (spec 13).
- El repartidor desde el teléfono, los cobros a rendir y la rendición (spec 20).
- Rutas optimizadas y mapas.
- Firma o foto de la entrega (spec 20).
- Una pantalla de bajas manuales en el núcleo (después; ver [flujo-y-reglas](../flujo-y-reglas.md) §2.3).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Para entregar | Lista de pedidos `FACTURADO` y `NO_ENTREGADO` del comercio, con fecha estimada, zona, localidad, cliente, bultos, condición de pago y **monto a cobrar**: el saldo pendiente de su factura. Filtros por fecha estimada, zona, localidad y cliente, y selección masiva para armar la carga. | ✅ Confirmada (04/12/2026) |
| D2 | La carga | `Reparto` con número propio por comercio, fecha, depósito, zona (opcional), vehículo, chofer (un empleado o un nombre) y observaciones. Cada pedido es una **parada** (`ParadaReparto`) con su orden y su resultado. Los pedidos pasan a `EN_REPARTO`. Un pedido puede pasar por varias cargas: cada una guarda su parada. Desde 1.2.0, una parada también puede ser un **retiro** de devolución (spec 13). | ✅ Confirmada (04/12/2026) |
| D3 | Estados de la carga | `ARMADO` (se pueden sumar y quitar pedidos y cambiar el orden; quitar devuelve el pedido a "Para entregar") → `EN_CURSO` ("Salió") → `CERRADO`, que se pone solo cuando todas las paradas tienen resultado. | ✅ Confirmada (04/12/2026) |
| D4 | Hoja de carga | **Total por artículo** de todos los pedidos (lo facturado), ordenado por rubro o por ubicación en el depósito. **Paradas** en orden: cliente, dirección y teléfono de la entrega, factura, bultos, condición, **monto a cobrar** si no es anticipado, y notas. Impresión en A4 y en ticket. El orden inicial es por localidad y dirección, y se puede cambiar (Q4). | ✅ Confirmada (04/12/2026) |
| D5 | Entregado | La parada y el pedido pasan a `ENTREGADO` con la fecha y el usuario. Los renglones quedan con `CantidadEntregada = CantidadFacturada`. A la tienda le llega "Tu pedido PED-000123 fue entregado" (la confirmación es de la spec 12). Si la tienda ya confirmó la recepción, la parada se precarga con lo que contó (D17). | ✅ Confirmada (04/12/2026) |
| D6 | Entregado parcial | Se carga la cantidad entregada de cada renglón y un **motivo** (`FALTANTE`, `ROTURA`, `VENCIDO`, `RECHAZO`, `ERROR_PEDIDO`, `OTRO`). En el mismo paso se emite la **Nota de Crédito** por la diferencia, con el núcleo de NC de hoy (stock, cuenta corriente y ARCA), y queda asociada al pedido (`PROV-D24`). Con `ROTURA` o `VENCIDO` la mercadería no vuelve a la venta: después de la NC se registra una **baja** con el motivo "Rotura en reparto" o "Vencido en reparto" (Q3). El pedido pasa a `ENTREGADO_PARCIAL`. **Desde 1.3.0:** la NC sale con `crearNotaCredito()` o, si el pedido se facturó con presupuesto o remito, la **devolución** con `crearDevolucion()` (spec 25, `COMP-2`), siempre **en el depósito del pedido** (`STOCK-4`), que devuelve el stock porque el comprobante del pedido lo descontó (`STOCK-3`, `STOCK-5`). La forma de devolución es **cuenta corriente** (`CTA-9`), aunque el cliente no tenga la cuenta corriente activa (`CTA-2`): baja primero la deuda de esa factura (`CTA-3`) o deja saldo a favor. La baja usa `registrarBaja()` (D16). Si quien marca no puede usar la caja del depósito, o la factura no está autorizada en ARCA, la NC queda **por emitir** (D15). | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D7 | No entregado | Motivo (`CERRADO`, `NO_ATENDIO`, `RECHAZO_TOTAL`, `SIN_TIEMPO`, `OTRO`) y detalle. El pedido pasa a `NO_ENTREGADO` y vuelve a "Para entregar" para otra carga. Si no se va a entregar, **"Anular pedido"** emite la NC por el total (la mercadería vuelve al depósito) y el pedido pasa a `ANULADO`. La tienda recibe el aviso en los dos casos. **Desde 1.3.0:** también se puede anular un pedido `FACTURADO` que todavía no salió (el cliente lo canceló después de facturado): no se anula la factura, se acredita entera. La NC o la devolución del total sigue D6 (depósito, cuenta corriente, `COMP-3`); si la factura estaba cobrada, queda saldo a favor o la caja devuelve la plata (`CTA-9`). Un contra entrega no entregado sigue sin vencimiento. | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D8 | Cobro al entregar | Al marcar entregado o parcial, el bloque **"Cobro"**: "No cobrado" o el monto (por defecto, el saldo pendiente de la factura) con uno o varios medios: efectivo, transferencia o cheque (con los datos del cheque, como hoy). Se registra con `registrarPagoCuentaCorriente()`: recibo, caja abierta del usuario que lo carga, y **aplicado a la factura del pedido** (D9). Con `ANTICIPADO` no se pide (ya está cobrado). **Si la tienda no paga en la entrega** ("No cobrado" o un pago parcial), lo que falta **queda en su cuenta corriente** y la factura figura "Pendiente" o "Pago parcial": con `CONTRA_ENTREGA`, vence el día de la entrega (1.3.0, ver abajo); con `CTA_CTE`, con el vencimiento de la factura. Se cobra después desde la pantalla de cuentas corrientes, eligiendo la factura. **Desde 1.3.0:** la caja es la del depósito que el usuario puede usar (`CAJA-3`); si no puede usar una, el cobro queda **por registrar** (D15). El monto por defecto es lo pendiente de la factura **después de la NC** del parcial. Lo aplicado no supera lo pendiente: lo que el cliente pague de más es **otro cobro sin factura** en el mismo paso, que va a lo más viejo (`CTA-7`). Con `CONTRA_ENTREGA`, al marcar entregado o parcial la parada llama a `fijarVencimientoPago()` (spec 3, D9) con **el día de la entrega**: lo que no se pagó vence ese día y cuenta como vencido desde el siguiente (`CTA-4`; antes decía "sin vencimiento"). | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D9 | Cobro aplicado a una factura (cambio a SPEC-CTA-001) | Un cobro de cuenta corriente puede decir **a qué factura se aplica** (`Comprobante_CuentaCorriente.FacturaImputadaId`). El cálculo de la spec 3 aplica **primero** esos cobros a su factura (hasta su saldo) y el resto, como hoy, de lo más viejo a lo más nuevo. La pantalla de cobro de cuentas corrientes de hoy suma un selector opcional "Aplicar a la factura". Sin factura elegida, todo como hoy. Queda escrito en la spec 3, versión 1.2.0 (su D8). | ✅ Confirmada (04/12/2026) |
| D10 | Estado de pago de la factura | De la imputación sale el estado de cada factura: **Pagada**, **Pago parcial** (con lo que falta) o **Pendiente**. Se ve en el pedido (proveedor y tienda), en la parada y en la cuenta corriente del cliente. No se guarda: se calcula (R1 de la spec 3). | ✅ Confirmada (04/12/2026) |
| D11 | Cerrar la carga | La pantalla **"Cerrar carga"** muestra todas las paradas en una tabla, para marcarlas rápido (por defecto "Entregado" y, en contra entrega, "Cobrado en efectivo por el total"), y abajo los **totales por medio** ("Efectivo a rendir: $512.000 · Transferencias: $80.000 · Cheques: 1 por $150.000") y lo no cobrado. Cada fila se confirma por separado: una NC o un cobro que fallan no frenan al resto. | ✅ Confirmada (04/12/2026) |
| D12 | Corregir | Mientras la carga no esté cerrada, el resultado de una parada se puede cambiar si **no generó NC ni cobro**. Si los generó, se corrige con lo de siempre: anular el cobro o hacer una ND. | ✅ Confirmada (04/12/2026) |
| D13 | Ventas del POS | En el detalle de una factura del POS a un cliente, **"Enviar a entregas"** crea un pedido `INTERNO` ya `FACTURADO` con esa factura y sus renglones, para que entre en una carga (Q5). | ✅ Confirmada (04/12/2026) |
| D14 | Permisos y avisos | Módulo `entregas` (proveedor): `:page`, `:get`, `:set`. Emitir la NC y registrar el cobro piden, además, los permisos que hoy piden esas operaciones. Avisos a la tienda (si usa PuntoX): entregado, entregado parcial (con la NC) y no entregado (con el motivo). **Desde 1.5.0 (decisión del usuario, 06/12/2026):** al armar la carga, si su fecha es distinta de la `FechaEntregaEstimada` del pedido, el pedido toma la fecha de la carga y la tienda recibe "Tu pedido PED-000123 llega el miércoles 16/12" (spec 10, D8); con la misma fecha no se avisa. | ✅ Confirmada (04/12/2026) |
| D15 | Pendientes para la caja (1.3.0, `CAJA-6`, `COMP-3`) | Quien marca una parada sin poder usar la caja abierta del depósito (`CAJA-3`) **no carga datos falsos**: la parada se marca (resultado, cantidades y motivos), el pedido cambia de estado y lo que necesita caja queda como **`PendienteCaja`** en **Caja › Cobros › "Pendientes de entregas"** del depósito: **"NC por emitir"** (con los renglones y motivos de D6) o **"Cobro por registrar"** (monto y medios de D8, "lo trae Juan"). Lo resuelve quien tiene esa caja abierta: emite la NC o registra el cobro con esos datos (puede corregir el monto si recibió otro) y el pendiente queda resuelto con su comprobante. La baja de lo roto se registra junto con su NC (D16), y el vencimiento del contra entrega se fija al marcar la parada, no al resolver. Una NC de una factura **sin autorizar en ARCA** también queda por emitir, con "Esperando ARCA", y se habilita cuando la factura tiene CAE. La tienda ve "El proveedor va a emitir una NC por 2 cajas", así no informa esa diferencia (`TIENDA-4`). La spec 20 usa este mismo mecanismo. | ✅ Aprobada (06/12/2026) |
| D16 | Bajas del núcleo (1.3.0, `STOCK-6`) | `registrarBaja(tx, { tenantId, sucursalId, articuloId, cantidad, motivo, usuarioId, responsableUsuarioId?, observacion })` en `src/lib/stock/bajas.ts`: busca o crea el `MotivoBajas` del comercio con esa descripción, crea el `BajaArticulo` con su sucursal y baja el `ArticuloStock.Stock` de esa sucursal si el artículo descuenta stock. Suma a `BajaArticulo` `UsuarioId` (quién la registró) y `ResponsableUsuarioId` (a nombre de quién, para el faltante de la carga del preventista, spec 19). No pregunta por el tipo de comercio ni por pedidos (`SIS-4`). La usan esta spec (rotura y vencido en reparto), la 13 (devoluciones y cambios) y la 19 (faltante en calle). | ✅ Aprobada (06/12/2026) |
| D17 | Lo que confirma la tienda (1.3.0, `TIENDA-3`) | Si la tienda ya confirmó la recepción (spec 12, se puede desde `EN_REPARTO`), la parada lo muestra ("La tienda confirmó 4 de 5") y, al marcarla, **precarga** esas cantidades como entregadas: la NC del parcial cubre la diferencia y la tienda no tiene que informarla aparte (`TIENDA-4`). Con la recepción confirmada, la parada **no se puede marcar "No entregado"**: la mercadería llegó. | ✅ Aprobada (06/12/2026) |
| D19 | Recepción de la tienda (PQ1) | La spec 12 no está implementada: esta spec deja `recepcionDeLaTienda(pedido)` (hoy "sin recepción") con la regla de D17 y su test; la precarga y el bloqueo de "No entregado" se prenden con la spec 12. | ✅ Aprobada (17/12/2026) |
| D20 | Retiros en la carga (PQ2) | Hoy la parada es siempre un pedido (`PedidoId` obligatorio); la spec 13 suma `SolicitudDevolucionId` y la pestaña "Retiros". | ✅ Aprobada (17/12/2026) |
| D21 | Corregir una parada (PQ3) | Corregir es **deshacer el resultado** (`DESHACER_ENTREGA`): la parada vuelve a "Pendiente" y el pedido a `EN_REPARTO`, solo con la carga `EN_CURSO` y si la parada no generó NC, devolución, cobro, baja ni pendiente para la caja; un contra entrega vuelve a "sin vencimiento". Fila T13b de flujo-y-reglas 1.6.3. | ✅ Aprobada (17/12/2026) |
| D22 | Avisos (PQ4) | Son eventos del pedido que la tienda ve en Mis pedidos y su línea de tiempo, como el aviso de facturado; sin mails ni push. | ✅ Aprobada (17/12/2026) |
| D24 | ARCA rechaza la NC de una parada | La parada y la NC se guardan en la misma transacción y la NC va a ARCA **después del commit**, como la NC de hoy (`autorizarPostCommit`). Si ARCA la rechaza, la parada queda con su resultado y la NC queda sin CAE, para reintentar desde Facturación electrónica. | ✅ Aprobada (17/12/2026) |
| D25 | Aviso de la NC por emitir | Los eventos `NC_POR_EMITIR` y `NC_EMITIDA` siguen siendo internos; la tienda se entera por el texto del evento de entrega parcial ("El proveedor va a emitir una NC por…") o de anulación, que sí ve. | ✅ Aprobada (17/12/2026) |
| D26 | Permiso del cobro y de la NC en la entrega | Marcar pide `entregas:set`; la NC y el cobro usan la caja del depósito con el permiso de **ventas** (`ventas:set`). Sin él, quedan como pendiente para la caja (D15): un chofer sin ventas puede marcar igual. | ✅ Aprobada (17/12/2026) |
| D27 | Anular con una NC previa | Anular acredita **solo lo que queda sin acreditar** del comprobante (por ejemplo, después de una entrega parcial). Si ya estaba acreditado por completo, se anula sin NC ni pendiente. | ✅ Aprobada (17/12/2026) |
| D28 | Condición de pago de "Enviar a entregas" | El pedido creado desde una factura toma: cuenta corriente si la factura fue a cuenta corriente; anticipado (nada que cobrar) si se cobró en el mostrador; contra entrega si es un presupuesto o remito sin pagos. | ✅ Aprobada (17/12/2026) |
| D29 | Aviso de "Enviar a entregas" | El pedido queda a nombre de la tienda si hay un vínculo aprobado, sin enviarle una notificación. | ✅ Aprobada (17/12/2026) |
| D23 | E2E (PQ5) | La fase 14 suma: carga con dos pedidos y la hoja, "Salió", entregado con cobro en efectivo y la factura "Pagada" en la tienda, parcial por faltante con NC, cierre automático, entrega en el local y anular un facturado que no salió; deja todo como estaba. | ✅ Aprobada (17/12/2026) |
| D18 | Entregar en el local (1.4.0) | Para lo que el cliente **pasa a buscar** por el depósito del pedido:<br>• **"Para retirar"**: una pestaña de Para entregar (D1) con los pedidos `FACTURADO` para retirar (spec 8, D17), con su fecha (spec 10, D11), cliente, bultos, condición y monto a cobrar. No entran en una carga mientras sean para retirar; para mandarlos, el proveedor los cambia a reparto.<br>• **"Entregar en el local"**, en esa pestaña y en el detalle de cualquier pedido `FACTURADO` o `NO_ENTREGADO` (aunque sea con reparto: el cliente pasó igual): el mismo formulario de una parada, con **entregado** o **entregado parcial** (renglones y motivo, D6), el bloque **"Cobro"** (D8) y **"Retiró"** (nombre, opcional). No hay "No entregado": si no lo retira, el pedido sigue esperando.<br>• Sin carga ni parada, en una transacción (R1): el pedido pasa a `ENTREGADO` o `ENTREGADO_PARCIAL` con `FechaEntrega`, `UsuarioEntregaId`, `EntregaEnLocal = true` y `RetiroNombre`, con **las mismas reglas de una parada**: la NC o la devolución del parcial en el depósito y la baja de lo roto (D6, D16); el cobro aplicado a la factura en la caja abierta del depósito, como cualquier cobro en la oficina (R6, `CAJA-3`), o pendiente para la caja si quien entrega no puede usarla (D15, `CAJA-6`); el vencimiento del contra entrega en ese día (R10, `CTA-4`); y, si la tienda ya confirmó la recepción, la precarga (D17).<br>• A la tienda le llega "Retiraste tu pedido PED-000123 en Casa Central" y lo confirma en Mis pedidos como siempre (spec 12).<br>• Con "Enviar a entregas" (D13), una factura del mostrador a una tienda con PuntoX se entrega en el local en el momento, y a la tienda le llega la recepción.<br>Pide `entregas:set` y, para la NC y el cobro, los permisos de D14. | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  // ...estados de las specs 8 y 9
  EN_REPARTO
  ENTREGADO
  ENTREGADO_PARCIAL
  NO_ENTREGADO
  ANULADO
}

enum EstadoReparto {
  ARMADO
  EN_CURSO
  CERRADO
}

enum ResultadoParada {
  PENDIENTE
  ENTREGADO
  ENTREGADO_PARCIAL
  NO_ENTREGADO
}

enum MotivoDiferencia {
  FALTANTE
  ROTURA
  VENCIDO
  RECHAZO
  ERROR_PEDIDO
  OTRO
}

enum MotivoNoEntrega {
  CERRADO
  NO_ATENDIO
  RECHAZO_TOTAL
  SIN_TIEMPO
  OTRO
}

/// Hoja de carga (SPEC-PROV-008 D2)
model Reparto {
  Id               BigInt        @id @default(autoincrement())
  TenantId         BigInt
  Numero           Int
  Fecha            DateTime      @db.Date
  DepositoId       BigInt
  ZonaRepartoId    BigInt?
  Vehiculo         String?       @db.VarChar(100)
  ChoferEmpleadoId BigInt?
  ChoferNombre     String?       @db.VarChar(150)
  Observaciones    String?       @db.VarChar(500)
  Estado           EstadoReparto @default(ARMADO)
  FechaSalida      DateTime?
  FechaCierre      DateTime?
  UsuarioCreadorId BigInt
  FechaCreacion    DateTime      @default(now())

  Paradas ParadaReparto[]

  @@unique([TenantId, Numero])
  @@index([TenantId, Estado, Fecha])
}

model ParadaReparto {
  Id                 BigInt           @id @default(autoincrement())
  TenantId           BigInt
  RepartoId          BigInt
  PedidoId           BigInt?          // 1.2.0: opcional
  SolicitudDevolucionId BigInt?       // 1.2.0: retiro (spec 13); exactamente uno de los dos
  Orden              Int
  Resultado          ResultadoParada  @default(PENDIENTE)
  MotivoNoEntrega    MotivoNoEntrega?
  Detalle            String?          @db.VarChar(500)
  NotaCreditoId      BigInt?
  CobroId            BigInt?          // comprobante tipo 7
  FechaResultado     DateTime?
  UsuarioResultadoId BigInt?

  @@unique([RepartoId, PedidoId])
  @@unique([RepartoId, SolicitudDevolucionId])
  @@index([PedidoId])
}

model PedidoB2B {
  // ...campos de las specs 8 a 10
  RepartoId        BigInt?   // carga actual
  FechaEntrega     DateTime?
  UsuarioEntregaId BigInt?
  NotaCreditoId    BigInt?   // la de la anulación
  EntregaEnLocal   Boolean   @default(false)  // 1.4.0: se entregó en el local, sin carga (D18)
  RetiroNombre     String?   @db.VarChar(100) // 1.4.0: quién retiró (D18)
}

model DetallePedidoB2B {
  // ...campos de las specs 8 y 9
  CantidadEntregada Decimal?          @db.Decimal(18, 2)
  MotivoDiferencia  MotivoDiferencia?
}

model PerfilProveedor {
  // ...campos anteriores
  UltimoNumeroCarga Int @default(0)
}

/// Cambio a SPEC-CTA-001 (D9)
model Comprobante_CuentaCorriente {
  // ...campos actuales
  /// Factura a la que se aplica este cobro (opcional)
  FacturaImputadaId BigInt?
}

// 1.3.0 ---------------------------------------------------------------

enum TipoPendienteCaja {
  NC_POR_EMITIR
  COBRO_POR_REGISTRAR
}

enum EstadoPendienteCaja {
  PENDIENTE
  RESUELTO
  DESCARTADO        // con motivo: por ejemplo, la parada se corrigió (D12)
}

/// Lo que necesita una caja y quedó para quien la tiene (D15, CAJA-6)
model PendienteCaja {
  Id                BigInt              @id @default(autoincrement())
  TenantId          BigInt
  SucursalId        BigInt              // el depósito del pedido
  Tipo              TipoPendienteCaja
  PedidoId          BigInt
  ParadaId          BigInt?             // vacío si viene de anular un pedido (D7)
  Datos             Json                // renglones y motivos, o monto y medios
  EsperaArca        Boolean             @default(false) // NC de una factura sin CAE (COMP-3)
  Estado            EstadoPendienteCaja @default(PENDIENTE)
  UsuarioCreadorId  BigInt
  FechaCreacion     DateTime            @default(now())
  UsuarioResolvioId BigInt?
  FechaResuelto     DateTime?
  ComprobanteId     BigInt?             // la NC, la devolución o el recibo que lo resolvió

  @@index([TenantId, SucursalId, Estado])
  @@index([PedidoId])
}

/// Núcleo: quién registró la baja y a nombre de quién (D16)
model BajaArticulo {
  // ...campos actuales
  UsuarioId            BigInt?
  ResponsableUsuarioId BigInt?
}
```

Relaciones con `Tenant`, `Sucursal`, `ZonaReparto`, `Persona_Empleado`, `PedidoB2B` y `Comprobante`. La migración no toca datos: los cobros existentes quedan sin factura imputada y se calculan como hoy, y las bajas existentes (no hay) quedarían sin usuario.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/entregas` | GET | `entregas:get` | Pedidos para entregar (D1), paginado con filtros. |
| `/api/portal-proveedor/entregas/cargas` | GET · POST · PATCH | `entregas:get` / `entregas:set` | Listado y detalle (`?Id=`, con total por artículo y paradas); `POST { pedidoIds, fecha, zonaRepartoId?, vehiculo?, chofer? }` arma la carga; `PATCH { id, accion: AGREGAR \| QUITAR \| ORDENAR \| SALIR, ... }`. |
| `/api/portal-proveedor/entregas/paradas` | PATCH | `entregas:set` (+ los de NC y cobro) | `{ paradaId, resultado, renglones?: [{ detalleId, cantidadEntregada, motivo }], motivoNoEntrega?, detalle?, cobro?: { monto, formasPago } }`: marca una parada (D5 a D8), en una transacción por parada. `accion: CORREGIR` (D12). |
| `/api/portal-proveedor/pedidos` (spec 8) | PATCH | `pedidos_b2b:set` + `ventas:set` | Suma `accion: ANULAR` (D7). |
| `/api/portal-proveedor/pedidos/desde-factura` | POST | `entregas:set` | `{ comprobanteId }` (D13). |
| `POST /api/CtaCteCliente` (existente) | — | el de hoy | Suma `facturaImputadaId` opcional (D9), validado: factura del mismo cliente y comercio. |
| `/api/portal-proveedor/entregas/cargas/[id]/imprimir` | GET | `entregas:get` | Hoja en A4 o en ticket (`?formato=`). |
| `/api/caja/pendientes-entregas` (1.3.0) | GET · PATCH | `caja:get` / `ventas:set` con la caja abierta del depósito | Los `PendienteCaja` de la sucursal activa (D15); `PATCH { id, accion: RESOLVER, datos? }` emite la NC o la devolución, o registra el cobro, con `CAJA-3`. |
| `/api/portal-proveedor/entregas` (1.4.0) | GET | `entregas:get` | Suma `?formaEntrega=RETIRO` para la pestaña "Para retirar" (D18). |
| `/api/portal-proveedor/entregas/local` (1.4.0) | POST | `entregas:set` (+ los de NC y cobro) | `{ pedidoId, resultado: ENTREGADO \| ENTREGADO_PARCIAL, renglones?, cobro?, retiroNombre? }` (D18). |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Cada parada en su transacción:** resultado, NC, baja, cobro y estado del pedido de una parada se confirman juntos o no se confirma nada; las otras paradas no se afectan.
2. **R2 — Transiciones válidas:** `FACTURADO`/`NO_ENTREGADO` → `EN_REPARTO` → `ENTREGADO` | `ENTREGADO_PARCIAL` | `NO_ENTREGADO`; `FACTURADO` | `NO_ENTREGADO` → `EN_REPARTO` | `ANULADO` (desde 1.3.0 también desde `FACTURADO`, D7). Con la recepción de la tienda confirmada, `EN_REPARTO` → `NO_ENTREGADO` no se permite (D17). Desde 1.4.0, también `FACTURADO` | `NO_ENTREGADO` → `ENTREGADO` | `ENTREGADO_PARCIAL` con la entrega en el local, sin pasar por `EN_REPARTO` (D18). Otra responde 409. **Desde 1.5.0** estas son las filas T11 a T17 de la tabla única ([flujo-y-reglas §4.1](../flujo-y-reglas.md)) y las hace `transicionarPedido()` (spec 8, D18), en la transacción de cada paso; quitar un pedido de una carga armada lo devuelve al estado que tenía (`FACTURADO` o `NO_ENTREGADO`).
3. **R3 — Diferencia = NC:** en un parcial, la NC (o la devolución) acredita exactamente lo facturado menos lo entregado de cada renglón, con los precios del comprobante, en el depósito del pedido y a cuenta corriente (D6).
4. **R4 — El cobro no supera lo debido (`CTA-7`):** el monto aplicado a la factura no supera su pendiente. Desde 1.3.0, si el cliente paga de más, el excedente es **otro cobro sin factura** en el mismo paso, con su recibo, que va a lo más viejo; la pantalla lo muestra antes de confirmar ("La factura debe $124.630: los $5.370 restantes van a cuenta").
5. **R5 — Imputación estable:** los cobros con factura se aplican primero a ella; el resto, del más viejo al más nuevo. Con ningún cobro con factura, el resultado es idéntico al de la spec 3 (test de caracterización).
6. **R6 — Caja abierta (`CAJA-3`, `CAJA-6`):** un cobro o una NC se registran en la caja abierta del depósito que el usuario puede usar (spec 1, D8). Sin ella, la parada se marca igual y lo que necesita caja queda como pendiente para la caja (D15); nunca en otra caja ni como "No cobrado" si se cobró.
7. **R7 — Una parada por pedido y carga:** un pedido (o una devolución, desde 1.2.0) no puede estar en dos cargas abiertas.
8. **R8 — Multi-tenant:** cargas, paradas y pedidos del comercio de la sesión; la tienda solo recibe avisos y ve el estado de sus pedidos.
9. **R9 — Una parada se marca una vez (1.3.0, `CALLE-5`):** marcar es una actualización condicional (`Resultado = PENDIENTE`); si dos personas la marcan a la vez (la oficina y el teléfono de la spec 20), gana la primera y la segunda recibe "Ya estaba marcada por Juan". Un pendiente para la caja también se resuelve una sola vez.
10. **R10 — Vencimiento del contra entrega (1.3.0, `CTA-4`):** marcar entregado o parcial un pedido `CONTRA_ENTREGA` fija el vencimiento de su factura en el día de la entrega, en la misma transacción; `NO_ENTREGADO` no lo toca.
11. **R11 — Baja con su NC (1.3.0, `STOCK-6`):** lo roto o vencido sale con `registrarBaja()` en la misma transacción que la NC que lo devolvió; si la NC queda por emitir, la baja espera con ella.
12. **R12 — Entregar en el local (1.4.0):** solo un pedido `FACTURADO` o `NO_ENTREGADO` que no esté en una carga abierta; uno `EN_REPARTO` se quita antes de la carga (409 "El pedido está en la carga N.º 12: quitalo antes de entregarlo en el local"). Se marca una sola vez: es una actualización condicional sobre el estado, como R9.
13. **R13 — Lo que se retira no sale en el reparto (1.4.0):** un pedido para retirar no se suma a una carga (409 "Este pedido es para retirar en el local") hasta que el proveedor lo cambie a reparto (spec 8, D17).

### 5.4 Interfaz

**Proveedor, menú Proveedor → "Entregas"**
- **Para entregar**: tabla con filtros (fecha estimada, zona, localidad, cliente) y selección masiva → **"Armar carga"** (modal: fecha, zona, vehículo, chofer).
- **Para retirar** (1.4.0, D18): los pedidos para retirar, con su fecha, y **"Entregar en el local"** (el formulario de la parada, con "Retiró"). El mismo botón está en el detalle de cualquier pedido `FACTURADO` o `NO_ENTREGADO`.
- **Cargas**: listado por estado. Detalle con dos pestañas: **Carga** (total por artículo, con orden por rubro o ubicación) y **Paradas** (orden con subir y bajar, quitar, agregar). Botones "Imprimir A4", "Imprimir ticket", "Salió" y "Cerrar carga".
- **Cerrar carga** (D11): una fila por parada con resultado, renglones (si es parcial), motivo y cobro; totales por medio abajo.
- **Detalle del pedido**: la carga, la parada, el resultado, la NC y el **estado de pago** de la factura ("Pagada", "Pago parcial: faltan $24.630", "Pendiente"). "Anular pedido" en `FACTURADO` y `NO_ENTREGADO`. Los pendientes para la caja del pedido ("NC por emitir", "Cobro por registrar").
- **Parada** (1.3.0): "La tienda confirmó 4 de 5" cuando corresponde (D17).

**Núcleo**
- **Cobro de cuenta corriente** (pantalla de hoy): selector opcional "Aplicar a la factura", con las facturas pendientes del cliente.
- **Cuenta corriente del cliente**: estado de pago de cada factura.
- **Caja › Cobros › "Pendientes de entregas"** (1.3.0, D15): lo que quedó para la caja del depósito, con "Emitir NC", "Registrar cobro" y "Esperando ARCA".
- **Detalle de una factura del POS**: "Enviar a entregas" (solo proveedor).

**Tienda**
- **Mis pedidos**: "Entregado", "Entregado parcial" (con la NC, o "El proveedor va a emitir una NC por 2 cajas" mientras esté por emitir), "No entregado: cerrado", y el estado de pago de la factura.
- **Mis pedidos (1.4.0):** "Retiraste tu pedido en Casa Central el 15/12", y la recepción para confirmar como siempre.

---

## 6. Criterios de aceptación

```gherkin
Feature: Entregas y cobro de lo entregado

  Scenario: Armar la carga
    Given 8 pedidos FACTURADO de la zona "Centro" con entrega el martes
    When el proveedor los elige y arma la carga N.º 15
    Then los 8 pasan a EN_REPARTO con su parada
    And la hoja suma 40 cajas de Coca-Cola y 16 de Sprite
    And la parada de "Almacén Don Pepe" dice "Contra entrega · Cobrar $124.630"

  Scenario: Entregado y cobrado
    Given la parada de "Almacén Don Pepe", contra entrega por $124.630
    When se marca "Entregado" con cobro en efectivo de $124.630
    Then el pedido queda ENTREGADO
    And se registra el cobro en la caja abierta del usuario, aplicado a esa factura
    And la factura queda "Pagada" aunque el cliente tenga una deuda anterior
    And la tienda recibe "Tu pedido PED-000123 fue entregado"

  Scenario: Pago parcial
    When cobra $100.000 de una factura de $124.630
    Then la factura queda "Pago parcial: faltan $24.630"

  Scenario: Cobro mayor que lo debido (cambia en 1.3.0)
    Given el cliente debe además $20.000 de una factura de octubre
    When paga $130.000 por una factura que debe $124.630
    Then la pantalla avisa "La factura debe $124.630: los $5.370 restantes van a cuenta"
    And al confirmar quedan dos recibos: $124.630 aplicados a la factura y $5.370 sin factura, que van a la de octubre

  Scenario: Contra entrega no cobrado (cambia en 1.3.0)
    Given un pedido contra entrega facturado el 01/12 sin vencimiento
    When se marca "Entregado" y "No cobrado" el 03/12
    Then la deuda sigue en la cuenta corriente y vence el 03/12
    And la factura figura "Pendiente" y desde el 04/12 cuenta como vencida

  Scenario: Cuenta corriente no cobrada en la entrega
    Given un pedido CTA_CTE con su factura a 15 días
    When se marca "Entregado" y "No cobrado"
    Then la factura sigue en la cuenta corriente con su vencimiento

  Scenario: Cobrar después lo que quedó pendiente
    Given una factura que quedó "Pago parcial: faltan $24.630" en la entrega
    When se registra el cobro en la pantalla de cuentas corrientes aplicado a esa factura
    Then la factura queda "Pagada"

  Scenario: Entregado parcial por rotura
    Given un pedido con 6 cajas de Coca-Cola facturadas
    When se marcan 4 entregadas con motivo ROTURA
    Then se emite una NC por 2 cajas con los precios de la factura, en el depósito del pedido y a cuenta corriente
    And la NC baja la deuda de esa misma factura
    And las 2 cajas vuelven al stock por la NC y se dan de baja con "Rotura en reparto"
    And el pedido queda ENTREGADO_PARCIAL con el motivo en el renglón

  Scenario: Entregado parcial por faltante
    When se marcan 4 de 6 con motivo FALTANTE
    Then la NC devuelve 2 cajas al stock y no hay baja

  Scenario: No entregado y nueva carga
    When se marca "No entregado" con motivo CERRADO
    Then el pedido vuelve a "Para entregar" como NO_ENTREGADO
    And puede entrar en otra carga, que guarda su propia parada

  Scenario: Anular
    Given un pedido NO_ENTREGADO
    When el proveedor lo anula
    Then se emite la NC por el total y el pedido queda ANULADO

  Scenario: Cierre automático de la carga
    When todas las paradas tienen resultado
    Then la carga queda CERRADA con los totales por medio de pago

  Scenario: Una parada que falla no frena al resto
    Given una parada no se puede confirmar (por ejemplo, otra persona ya la marcó)
    Then esa parada muestra su error y las demás se confirman

  Scenario: ARCA rechaza la NC de una parada (D24)
    Given una entrega parcial cuya NC ARCA rechaza
    Then la parada queda entregada parcial y la NC sin CAE, para reintentar

  Scenario: Cobro aplicado a una factura desde la cuenta corriente
    Given un cliente con una factura de octubre y otra de noviembre
    When registra un cobro en la pantalla de cuentas corrientes y elige la de noviembre
    Then la de noviembre queda pagada y la de octubre sigue pendiente

  Scenario: Cobros sin factura, como hoy
    Given cobros sin factura elegida
    Then el saldo, lo vencido y la imputación son los mismos que en la spec 3

  Scenario: Enviar a entregas una factura del POS
    When el proveedor toca "Enviar a entregas" en una factura del POS
    Then aparece un pedido INTERNO FACTURADO en "Para entregar"

  Scenario: Corregir una parada
    Given una parada marcada "No entregado" sin NC ni cobro, en una carga sin cerrar
    Then se puede cambiar a "Entregado"

  Scenario: Parcial de un pedido facturado con presupuesto (1.3.0)
    Given un pedido facturado con presupuesto, con 6 cajas
    When se marcan 5 entregadas con motivo FALTANTE
    Then se emite una devolución no fiscal por 1 caja en el depósito, a cuenta corriente
    And la caja vuelve al stock

  Scenario: Quien marca no tiene la caja del depósito
    Given Marta, de administración, no tiene caja abierta
    When marca un parcial con rotura y un cobro de $100.000 en efectivo
    Then la parada queda ENTREGADO_PARCIAL y el contra entrega vence ese día
    And en Caja › Cobros del depósito aparecen "NC por emitir" y "Cobro por registrar: $100.000 en efectivo"
    And cuando la cajera los resuelve, se emiten la NC (con la baja) y el recibo aplicado a la factura

  Scenario: Parcial de una factura sin autorizar en ARCA
    Given la factura del pedido no tiene CAE
    When se marca un parcial
    Then la NC queda por emitir con "Esperando ARCA" y se habilita cuando la factura se autoriza

  Scenario: La oficina y el teléfono marcan la misma parada
    Given Juan marcó la parada desde el teléfono
    When la oficina intenta marcarla después
    Then recibe "Ya estaba marcada por Juan" y no se registra nada más

  Scenario: La tienda ya confirmó la recepción
    Given la tienda confirmó 4 de 5 cajas
    When el proveedor marca la parada
    Then se precarga "Entregado parcial" con 4 cajas
    And no puede marcarla "No entregado"

  Scenario: Anular un pedido facturado que no salió
    Given un pedido FACTURADO, contra entrega, sin cargar
    When el proveedor lo anula
    Then se emite la NC por el total a cuenta corriente, la mercadería vuelve al depósito y el pedido queda ANULADO
    And la deuda de esa factura queda en 0

  Scenario: Retira en el local y paga (1.4.0)
    Given el pedido PED-000130 de Mercadito Ana, FACTURADO, contra entrega, para retirar, por $48.000
    And Laura tiene la caja abierta de Casa Central
    When Ana pasa por el local y Laura toca "Entregar en el local" con $48.000 en efectivo
    Then el pedido queda ENTREGADO, sin carga, con "Retiró: Ana"
    And el cobro entra en la caja de Casa Central aplicado a esa factura, que queda Pagada
    And a la tienda le llega "Retiraste tu pedido PED-000130 en Casa Central"

  Scenario: Retira en el local y no paga (1.4.0)
    Given un pedido contra entrega para retirar
    When se entrega en el local sin cobro
    Then la factura queda Pendiente en la cuenta corriente, con vencimiento ese mismo día

  Scenario: Retiro parcial (1.4.0)
    Given un pedido de 5 cajas para retirar
    When el cliente se lleva 4 porque una está rota
    Then se emite la NC por la caja rota en el depósito y se registra la baja, como en una parada

  Scenario: Entrega en el local sin la caja del depósito (1.4.0)
    Given quien entrega no puede usar la caja abierta del depósito
    When entrega en el local un pedido cobrado en efectivo
    Then el pedido queda ENTREGADO y el cobro queda como "Cobro por registrar" en Caja › Cobros

  Scenario: Un pedido para retirar no entra en una carga (1.4.0)
    When el proveedor intenta sumar un pedido para retirar a una carga
    Then responde 409 "Este pedido es para retirar en el local"

  Scenario: Un pedido en una carga no se entrega en el local (1.4.0)
    Given un pedido EN_REPARTO en la carga N.º 12
    When se intenta entregarlo en el local
    Then responde 409 y pide quitarlo de la carga

  Scenario: La carga cambia el día de entrega (1.5.0)
    Given el pedido PED-000123 tenía fecha de entrega el martes 15/12
    When se arma la carga N.º 16 para el miércoles 16/12 con ese pedido
    Then el pedido queda con fecha el miércoles 16/12 y la tienda recibe "Tu pedido PED-000123 llega el miércoles 16/12"
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/cuentaCorriente/estado.test.ts`, se amplía) | D9 y R5: cobros con factura primero, resto del más viejo al más nuevo, sin factura idéntico a hoy, excedente; estado de pago por factura (D10). |
| Unitario (`src/lib/entregas/*.test.ts`) | Total por artículo, orden de paradas, monto a cobrar, transiciones (R2), cálculo de la diferencia (R3), baja por rotura (D6), cierre automático. 1.3.0: NC o devolución según el comprobante; excedente como otro cobro (R4); pendientes para la caja (D15); precarga y bloqueo por la recepción de la tienda (D17); anular desde `FACTURADO`. |
| Unitario (`src/lib/stock/bajas.test.ts`) | `registrarBaja()`: motivo existente o nuevo, sucursal, artículo que no descuenta stock, usuario y responsable, multi-tenant (D16). |
| Integración (1.3.0) | Dos marcas simultáneas de la misma parada: gana una (R9); vencimiento del contra entrega en la transacción de la parada (R10); baja junto con su NC (R11). |
| API e integración (1.4.0) | `entregas/local`: entregado y parcial, cobro con y sin la caja del depósito, contra entrega, recepción ya confirmada, R12, R13, permisos y multi-tenant; una entrega en el local por transacción. |
| Integración | Una parada por transacción (R1): si falla la NC o el cobro, no queda nada de esa parada y las demás siguen. |
| API (`portal-proveedor/entregas/**`, `pedidos` con `ANULAR`, `desde-factura`, `CtaCteCliente` con factura, `caja/pendientes-entregas`) | Cada camino de §6, permisos (entregas + NC + cobro), multi-tenant, R4, R6, R7, R9. Resolver un pendiente sin la caja del depósito → 400; dos veces → 409. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Para entregar con selección, detalle de la carga, impresión, "Cerrar carga" con totales, selector de factura en el cobro, estado de pago. |
| E2E | La fase 14 suma: armar la carga, marcar entregado con cobro en efectivo y ver la factura "Pagada" en la tienda; y un parcial con NC. Toca la cuenta corriente, la caja y las NC: suite completa al cerrar (fases 5, 7 y 8 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/entregas src/lib/cuentaCorriente src/lib/comprobantes src/app/api/portal-proveedor src/app/api/CtaCteCliente src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # cargas, paradas, entrega en pedidos, imputación de cobros, PendienteCaja y BajaArticulo (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_entregas` | §5.1. |
| `src/lib/entregas/carga.ts`, `parada.ts`, `hoja.ts` (nuevos) | D1 a D8, D11 y D12. |
| `src/lib/cuentaCorriente/estado.ts` y `movimientos.ts` (spec 3) | Imputación con factura (D9) y estado de pago (D10). |
| `src/lib/services/comprobantes.ts` (`registrarPagoCuentaCorriente`), `src/app/api/CtaCteCliente/route.ts` | `facturaImputadaId`. |
| NC y devolución (`crearNotaCredito()` y `crearDevolucion()` de la spec 25) | Emitir la NC o la devolución desde la parada con su motivo, en el depósito, con el mismo núcleo. |
| `src/lib/stock/bajas.ts` (nuevo, núcleo) | `registrarBaja()` (D16). |
| `src/lib/entregas/pendientes.ts` (nuevo), `src/app/api/caja/pendientes-entregas` (nuevo) y la pestaña de Caja › Cobros | Pendientes para la caja (D15). |
| `src/app/api/portal-proveedor/entregas/**`, `.../pedidos/desde-factura` (nuevos) | §5.2. |
| `src/app/(dashboard)/portal-proveedor/entregas` (lista, cargas, `[id]`, cerrar) (nuevos) y la impresión | Pantallas. |
| Pantalla de cobro de cuentas corrientes, cuenta corriente del cliente, detalle de factura, "Mis pedidos" | Interfaz del núcleo y de la tienda. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `entregas`. |
| `Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md` | Ya en 1.2.0 con el cobro aplicado a una factura (D8 de esa spec). |
| `docs/API.md`, `docs/modules/clientes.md`, `docs/modules/caja.md`, `docs/modules/ventas.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El cobro y la NC usan el código de siempre (`registrarPagoCuentaCorriente()` y el núcleo de NC); lo propio de la entrega vive en `src/lib/entregas/`. Importes con `Number()`. Textos en lenguaje simple ("Para entregar", "Armar carga", "Cobrar $124.630", "Pagada").

---

## 11. Límites

- **Siempre:** una transacción por parada (R1); el test de que, sin cobros con factura, la imputación es la de la spec 3 (R5); la suite completa de E2E al cerrar.
- **Preguntar antes:** cambiar cómo la NC devuelve el stock; borrar o reabrir una carga cerrada.
- **Nunca:** marcar entregado parcial sin NC (o NC por emitir) por la diferencia; aplicar a una factura más que su pendiente; aplicar un cobro a una factura de otro cliente o de otro comercio; registrar un cobro o una NC en la caja de otra sucursal; marcar "No cobrado" algo que se cobró.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas; en Q1 agregó que, si la tienda no paga en la entrega, la factura queda en la cuenta corriente.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | Para que **una factura quede pagada** (tu nota), el cobro tiene que poder aplicarse a esa factura. Hoy, y en la spec 3, un cobro se aplica a lo más viejo. ¿Cambiamos la spec 3? | **Sí**: el cobro puede elegir su factura (opcional). Con factura, se aplica primero a ella; sin factura, todo como hoy, de lo más viejo a lo más nuevo. Lo usa el cobro al entregar y también la pantalla de cobros de cuentas corrientes. La spec 3 sube a 1.2.0. **Si la tienda no paga en la entrega, la factura queda en la cuenta corriente** (D8). |
| Q2 | ¿En qué **caja** entra lo cobrado en el reparto? | En la **caja abierta del usuario que registra la entrega** (por lo general, la administración al volver), como cualquier cobro. "Cerrar carga" muestra cuánto efectivo tiene que entregar el chofer. **Actualizado en 1.3.0:** la caja es la del depósito (`CAJA-3`) y, si quien registra no la tiene, el cobro queda por registrar (D15). Desde la spec 20, el repartidor cobra a rendir desde el teléfono, sin caja propia. |
| Q3 | Lo que vuelve **roto o vencido**, ¿vuelve al stock? | **No**: la NC lo devuelve (es como funciona hoy) y en el mismo paso se registra una **baja** con el motivo "Rotura en reparto" o "Vencido en reparto". El stock queda bien y la pérdida queda registrada. Con faltante o rechazo, la mercadería sí vuelve al depósito. |
| Q4 | ¿El orden de las paradas se puede cambiar? | **Sí**: empieza ordenado por localidad y dirección, y se cambia con subir y bajar antes de imprimir. Ordenar por mapa queda para después. |
| Q5 | Una venta del **mostrador o por teléfono** facturada en el POS, ¿puede salir en el reparto? | **Sí**, con "Enviar a entregas" en el detalle de la factura: crea un pedido interno ya facturado y entra en "Para entregar" como los demás. |
| Q6 | ¿Hace falta registrar **firma o foto** de la entrega? | **No en esta spec**: la carga la marca la administración al volver. La firma o la foto desde el teléfono llegan con el repartidor (spec 20). |

### 12.2 Preguntas de la 1.4.0 (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿Quién entrega en el local? | Cualquiera con `entregas:set`. Con la caja abierta del depósito, el cobro y la NC salen en el mismo paso; si no, quedan pendientes para la caja. Con la caja compartida (spec 26), cualquiera con `caja:set` en el depósito los hace en el momento. |
| Q8 | ¿Hace falta firma o documento de quien retira? | **No**: alcanza el nombre opcional ("Retiró"). La firma queda para después, como en la calle. |
| Q9 | Un pedido con reparto que el cliente pasa a buscar antes, ¿se entrega en el local? | **Sí**, si no está en una carga abierta: el cliente ya está ahí. Si está en una carga, se quita primero (R12). |
