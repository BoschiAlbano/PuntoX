# 🛒 Especificación Técnica (SDD): Pedidos B2B con reserva de stock

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-005` |
| **Versión** | `1.7.5` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026 y los cambios de la 1.7.0 el 09/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 16/12/2026. 🟢 **Implementada y cerrada el 16/12/2026** |
| **Fecha de actualización** | 2026-12-16 |
| **Módulos relacionados** | Marketplace (tienda), Portal del proveedor, Stock por sucursal, Ventas (POS), Clientes y cuenta corriente, Notificaciones, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 8, etapa 1 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `STOCK-1` (lo reservado), `STOCK-2`, `STOCK-10`, `STOCK-12` y `CTA-8`; con la spec 7, de `STOCK-11`; con las specs 6 y 12, de `VINC-3`; con la 12, de `TIENDA-6` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.2 (carrito y checkout), §3.2.1, §3.3 (salvo el vencimiento), §3.7 (hasta `PENDIENTE`), §3.8 ("En el portal"), §2.6.3, §2.6.4, §8.1 (`CantidadReservada`), §8.2 (`PedidoB2B`, `DetallePedidoB2B`), §8.3 (reglas 6 y 8), §10.1 y §10.3 · `PROV-D7` (la reserva), `PROV-D10`, `PROV-D11`, `PROV-D13` (la parte del portal), `PROV-D19` |
| **Depende de** | [SPEC-PROV-004](../publicaciones-proveedor/spec.md) (publicaciones y catálogo), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (saldo y deuda vencida), [SPEC-PROV-003](../vinculos-comerciales/spec.md) (vínculos), [SPEC-FISC-001](../percepciones-venta/spec.md) (percepción estimada, Q5) |
| **Habilita** | Generar la venta desde el pedido y vencimiento de reservas (spec 9), fecha de entrega (spec 10) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D14 y Q1 a Q6 tal como se propusieron. |
| 1.2.0 | 2026-12-05 | Cambio aprobado con la [SPEC-CALLE-002](../calle-preventista/spec.md) (su D7): `OrigenPedidoB2B` suma `PREVENTISTA` y el pedido guarda `PreventistaUsuarioId`. Se arma como el `INTERNO`, pero con un motivo de revisión queda `EN_REVISION` (el preventista no decide). |
| 1.3.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. **Disponible con lo que está en la calle** (`STOCK-1`, D1): la spec 19 suma `CantidadEnCalle`. **Artículos que no descuentan stock** (`STOCK-11`, D1). **Stock por debajo de lo comprometido** (`STOCK-10`, nueva D15). **Depósito en uso** (`STOCK-12`, nueva D16): cierra la R6 de la spec 2. **Contra entrega** (`CTA-2`, `CTA-4`, `CTA-8`): no exige la cuenta corriente activa y, entregado y sin pagar, cuenta como deuda vencida desde el día siguiente (D6, D7). **Vínculo** (`VINC-3`): lo enviado no cambia de estado cuando cambia el vínculo (D7, nueva R10). **Saldo según el proveedor** (`TIENDA-6`, D13). Se corrige el comentario repetido de `PREVENTISTA` en el enum. Escenarios y tests nuevos. D8 y D9 suman las notas de las specs 19 (un pedido entregado en el momento no se rechaza ni se cancela) y 20 (cancelar o rechazar libera los cobros que esperan su factura). |
| 1.4.0 | 2026-12-06 | Cambio propuesto a pedido del usuario, al revisar el día completo de un proveedor con local ([flujo-y-reglas](../flujo-y-reglas.md) 1.1.0); falta que apruebe el texto. **Forma de entrega** (nueva D17): reparto o **retiro en el local**, con `PedidoB2B.FormaEntrega` y `PerfilProveedor.PermiteRetiro`; ruta, R11, interfaz, escenarios, tests y Q7 a Q9. La entrega en el local es de la spec 11 (D18) y la fecha para retirar, de la spec 10 (D11). |
| 1.5.0 | 2026-12-06 | Por la spec 22 (autoventa, que volvió por decisión del usuario del 06/12/2026): se anota el origen **`AUTOVENTA`**. Es un pedido que nace entregado desde la carga, nunca queda en revisión y no reserva en el depósito. Falta que el usuario apruebe el texto. |
| 1.6.0 | 2026-12-06 | **Decisión del usuario: una tabla única de estados del pedido.** Esta spec pasa a ser la dueña del ciclo de vida: la tabla de transiciones vive en [flujo-y-reglas §4.1](../flujo-y-reglas.md) y en código en `transicionarPedido()` (nueva D18, `SIS-5`); cada cambio y cada hecho queda en el **historial** `PedidoB2BEvento`, que el proveedor y la tienda ven como línea de tiempo (nueva D19); el pago y la plata de la calle no son estados del pedido (nueva D20). Cambian R3, el modelo, §6 y §7. Falta que el usuario apruebe el texto. |
| 1.6.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.7.0 | 2026-12-09 | Propuesta desde las [propuestas de evolución v0.4](../../../docs/Propuestas-Bugs/PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md) (FUN-01); falta que el usuario apruebe el texto. **Repetir pedido** (nueva D21): la tienda arma el carrito con los renglones de un pedido anterior, validado como cualquier cambio del carrito; sin ruta nueva. La tabla de estados suma T19 ([flujo-y-reglas](../flujo-y-reglas.md) 1.4.0). Preguntas Q10 y Q11. |
| 1.7.1 | 2026-12-09 | **Aprobada por el usuario** (09/12/2026): aprobó el texto completo y las preguntas tal como se propusieron. Sin cambios de contenido. |
| 1.7.5 | 2026-12-16 | **Spec cerrada (16/12/2026):** implementada con T01 a T14. Migración `20261216120000_pedidos_b2b` aplicada solo en la base de prueba (16/12/2026, con autorización de Albano). Unitarios: 413 archivos, 7206 pasaron y 115 salteados; `tsc` y ESLint limpios. Concurrencia contra la base de prueba (D24, `PEDIDOS_DB_TESTS=1`): 17/17 en 264 s. Fase 14 con 7 tests nuevos (26/26 dos veces seguidas); suite completa: 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones. Documentado en [pedidos-b2b.md](../../../docs/modules/pedidos-b2b.md). Sin cambios de decisiones. |
| 1.7.4 | 2026-12-16 | **Decisiones de Albano (16/12/2026):** la tienda ve en su línea de tiempo el motivo de la revisión de su pedido (el detalle del evento de envío, por ejemplo "Debe $85.000 vencidos hace 12 días"; D19); con el vínculo suspendido la página del proveedor dice que se puede pedir y que el pedido va a revisión (D7), en vez de "los pedidos están suspendidos". |
| 1.7.3 | 2026-12-16 | **Decisiones de Albano (16/12/2026) durante la tarea 4:** el 409 de D18 usa el texto de pantalla del estado ("El pedido está facturado: no se puede cancelar"); la cancelación y el pedido interno se ven en la línea de tiempo de la tienda (D19); una acción del otro lado (la tienda rechazando, por ejemplo) responde 403. |
| 1.7.2 | 2026-12-16 | **Plan aprobado** (16/12/2026). Correcciones de hecho del relevamiento sobre `2891c15`: `EstadoPedidoB2B` nace con los cuatro estados de esta spec y `TRANSICIONES` con T1, T2, T5, T6 y T7 (las demás filas las suman las specs 9, 11, 19, 22 y 24 con sus estados); `AccionPedidoB2B` suma `ENTREGAR_SIN_SENAL` (T19); sin lo que está en la calle (spec 19) ni cobros a rendir (spec 20) todavía; el descuento atómico del POS también controla el disponible; archivos de §9. Decisiones de Albano D22 a D27 (PQ1 a PQ6 del plan). |

---

## 1. Objetivo

Que la **tienda vinculada** arme un **carrito por proveedor** desde el catálogo y **envíe el pedido**, y que el pedido **reserve el stock** en el depósito del proveedor para que nadie más se lo lleve, ni otra tienda ni el mostrador del propio proveedor.

La reserva es **mixta** (`PROV-D7`): el pedido de un cliente de confianza reserva al enviarse; el que necesita una decisión (vínculo suspendido, deuda vencida, supera el crédito) entra **en revisión** y reserva cuando el proveedor lo acepta.

Al enviar, la tienda elige la **condición de pago**: cuenta corriente, contra entrega o anticipado. El pago en sí ocurre después: en la venta (spec 9) o al entregar (spec 11).

**Para quién:**
- La **tienda**, que pide a sus proveedores sin llamar ni mandar mensajes, y ve el estado de cada pedido.
- El **proveedor**, que recibe los pedidos en una bandeja, con el stock ya apartado, y carga los pedidos que le llegan por teléfono.

**Éxito:** "Almacén Don Pepe" agrega 4 cajas de Coca-Cola y 2 de Sprite al carrito de "Distribuidora Norte" (mínimo $100.000). El carrito dice "Te faltan $12.400 para el mínimo"; suma una caja más y envía a cuenta corriente. El pedido PED-000123 queda `PENDIENTE`, con 5 y 2 cajas reservadas en el depósito de pedidos. Otra tienda ve 5 cajas menos disponibles, y el cajero de la distribuidora no puede venderlas en el mostrador.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El POS controla el stock **antes** de la transacción, contra `ArticuloStock.Stock` de la sucursal, salvo que el artículo permita stock negativo. Los combos controlan a sus componentes. El descuento real se hace en la transacción con `decrement`. | `api/comprobantes/route.ts:193-247`, `services/comprobantes.ts:240-271` (pasa a `crearVenta()` con la spec 1) |
| E2 | `ArticuloStock` tiene `Stock` y `StockMinimo` por sucursal; no hay nada reservado. | `prisma/schema.prisma` (`ArticuloStock`) |
| E3 | `Persona_Cliente`: `ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte`; con la spec 3, `DiasPlazoPago` y el estado de la cuenta (`estadoCuentaCorriente()`: saldo, vencido y días de atraso). | `prisma/schema.prisma`, `src/lib/cuentaCorriente/estado.ts` |
| E4 | La numeración de comprobantes usa `Contador` por sucursal y tipo. Un pedido no es un comprobante. | `prisma/schema.prisma` (`Contador`) |
| E5 | El carrito del POS vive en el navegador (Zustand). | `src/store/` |
| E6 | Con la spec 7: publicaciones (unidad, mínimo, múltiplo, stock, pedir sin stock) y el catálogo de la tienda por `catalogo.ts`. Con la spec 2: `PerfilProveedor` (descripción y depósito de pedidos). Con la spec 6: vínculos y sucursal de entrega. | specs 2, 6 y 7 |

---

## 3. Alcance

**Incluye:**
- `ArticuloStock.CantidadReservada` y el **disponible** (`Stock − CantidadReservada`) en el catálogo, en el POS y en la pantalla de stock.
- El **carrito por proveedor** de la tienda, con mínimo y múltiplo por artículo, **monto mínimo** del proveedor, condición de pago, sucursal de entrega y notas.
- `PedidoB2B` y `DetallePedidoB2B`, con los estados `EN_REVISION`, `PENDIENTE`, `CANCELADO` y `RECHAZADO`.
- La **reserva mixta** y sus motivos de revisión.
- La **bandeja** y el detalle del pedido en el proveedor: aceptar y rechazar.
- El **pedido `INTERNO`** que carga el proveedor (teléfono, WhatsApp), también para clientes que no usan PuntoX.
- **Mis pedidos** de la tienda, con cancelación, y lo que le debe a cada proveedor.
- La configuración de pedidos en el perfil del proveedor.
- La **forma de entrega** del pedido: reparto o **retiro en el local** (D17, 1.4.0).
- El aviso al bajar el stock por debajo de lo comprometido (D15) y el bloqueo del depósito de pedidos en uso (D16).
- El módulo de permisos `pedidos_b2b`.

**No incluye:**
- **Generar la venta** desde el pedido, el vencimiento de las reservas y "volver a reservar" (spec 9). Los estados `FACTURADO` en adelante los suman las specs 9 y 11.
- La fecha estimada de entrega (spec 10) y las promociones (spec 16).
- Pedidos de tiendas sin vínculo, con el motivo `SIN_VINCULO` (spec 14).
- Pedidos del preventista (spec 19).
- El pedido sugerido según el stock mínimo (posterior).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Reserva | `ArticuloStock.CantidadReservada` en el **depósito de pedidos**. **Disponible = Stock − CantidadReservada.** El stock físico no cambia al reservar. Reservar es una actualización **condicional y atómica** ("sumá la reserva solo si el disponible alcanza"), dentro de la transacción del pedido; si no alcanza, nada se reserva y se informa lo que queda (regla 6 de §8.3 del borrador). Los artículos que no descuentan stock no reservan ni se controla su disponible: siempre se pueden pedir y nunca quedan "a reponer" (`STOCK-11`). Desde la spec 19 también se resta lo que lleva el preventista: **Disponible = Stock − CantidadReservada − CantidadEnCalle** (`STOCK-1`), calculado solo en `src/lib/stock/disponible.ts`. | ✅ Aprobada · `STOCK-11` y en calle: ✅ aprobada (06/12/2026) |
| D2 | El POS no vende lo reservado | `PROV-D19`: la venta del POS controla contra el **disponible**, no contra el stock. El buscador del POS muestra el disponible y "(N reservadas)" si hay. Con un artículo que permite stock negativo, la venta sigue pasando, como hoy, pero avisa (Q2). El control queda en una función del núcleo, `disponibleParaVenta()`, que la spec 9 usa para que el pedido que se factura cuente con su propia reserva. | ✅ Aprobada |
| D3 | Carrito | Un carrito **por proveedor**, guardado en el navegador del usuario de la tienda (Q4). Cada cambio se valida en el servidor con `POST /api/marketplace/carrito/validar`, que devuelve precios vigentes, disponible, errores por renglón (mínimo, múltiplo, sin stock), total, monto mínimo y lo que falta, y la **percepción estimada** (Q5). | ✅ Aprobada |
| D4 | Cantidades | En la unidad de venta del proveedor (cajas). Cada renglón respeta el **mínimo** y el **múltiplo** de la publicación. Si el pedido supera el disponible, se rechaza el renglón, salvo que la publicación permita pedir sin stock: en ese caso se reserva lo disponible y el resto queda **sin reserva**, marcado "a reponer". | ✅ Aprobada |
| D5 | Monto mínimo | `PerfilProveedor.MontoMinimoPedido` (0 = sin mínimo), uno solo para todas las tiendas (`PROV-D11`). Se compara con el **total del pedido con IVA y sin percepciones**, recalculado en el servidor con los precios del momento del envío. Si no llega, el pedido **no se envía**, sea cual sea su origen (`PROV-D10`), con el código `MONTO_MINIMO_NO_ALCANZADO`, el mínimo y lo que falta. El pedido guarda el mínimo aplicado. | ✅ Aprobada |
| D6 | Condición de pago | `CTA_CTE` (si el cliente tiene la cuenta corriente activa), `CONTRA_ENTREGA` (si el proveedor la acepta, por defecto sí) o `ANTICIPADO` (si el proveedor la acepta, por defecto no). Lo que acepta el proveedor va en su perfil; lo del cliente, en su ficha (como decidió la spec 6). El pedido guarda la elegida (Q1). Desde 1.3.0: `CONTRA_ENTREGA` **no exige** la cuenta corriente activa; la deuda queda igual en la cuenta del cliente y vence el día de la entrega (`CTA-2`, `CTA-4`). | ✅ Aprobada |
| D7 | Cuándo entra en revisión | El pedido de una tienda con vínculo `APROBADO` queda `PENDIENTE` y reserva al enviarse, salvo que se cumpla alguno de estos motivos, que lo dejan `EN_REVISION` sin reserva: `VINCULO_SUSPENDIDO`; `DEUDA_VENCIDA` (días de atraso mayores a `PerfilProveedor.DiasToleranciaDeudaVencida`, por defecto 0, con el cálculo de la spec 3; incluye un contra entrega entregado y sin pagar, que vence el día de la entrega y cuenta desde el día siguiente, `CTA-8`); `SUPERA_CREDITO` (solo en cuenta corriente y si el cliente tiene límite: total mayor a límite − saldo − pedidos en curso a cuenta corriente, que son los `PENDIENTE` sin facturar; los facturados ya están en el saldo); `REVISION_MANUAL` (el proveedor activó "Revisar todos los pedidos"). Se guarda el primero según ese orden y un detalle con todos ("Debe $85.000 vencidos hace 12 días"). Con vínculo `BLOQUEADO`, `PENDIENTE`, `RECHAZADO` o `CANCELADO` no se puede pedir. Desde 1.3.0 (`VINC-3`): cambiar el estado del vínculo **no cambia los pedidos ya enviados** (R10). | ✅ Aprobada |
| D8 | Aceptar y rechazar | El proveedor **acepta** un pedido `EN_REVISION`: reserva lo disponible de cada renglón y lo que falta queda sin reserva y marcado (Q6); el pedido pasa a `PENDIENTE`. **Rechaza** un pedido `EN_REVISION` o `PENDIENTE` con motivo, y libera lo reservado. Con las specs 19 y 20: un pedido entregado en el momento y sin facturar **no se rechaza** (spec 19, D9), y rechazar un pedido con cobros que esperan su factura los libera (spec 20, D14). | ✅ Aprobada · notas de las specs 19 y 20: ✅ aprobada (06/12/2026) |
| D9 | Cancelar | La tienda cancela un pedido `EN_REVISION` o `PENDIENTE`, y se libera lo reservado. No puede editar un pedido enviado. Con las specs 19 y 20: un pedido entregado en el momento y sin facturar **no se cancela** ("Ya se entregó: se factura o se deshace la entrega", spec 19, D9), y cancelar un pedido con cobros que esperan su factura los libera (spec 20, D14). | ✅ Aprobada · notas de las specs 19 y 20: ✅ aprobada (06/12/2026) |
| D10 | Pedido interno | El proveedor carga un pedido `INTERNO` para **cualquier cliente suyo**, use o no PuntoX (si está vinculado, la tienda lo ve en "Mis pedidos"). Puede usar cualquier artículo activo por unidad, publicado o no; los publicados respetan su mínimo y múltiplo. Respeta el monto mínimo (D5). Queda `PENDIENTE` y reserva al guardarse; si hay un motivo de D7, la pantalla lo **avisa antes de guardar** y el proveedor decide (Q3). | ✅ Aprobada |
| D11 | Precios y renglones | Cada renglón guarda una **foto** del artículo (código, descripción, código de barras, unidad de venta y unidades por bulto) y el **precio unitario con IVA** de la lista del cliente en el momento del envío. El total nunca se toma del navegador (R2). | ✅ Aprobada |
| D12 | Número | Numeración propia por proveedor (`PED-000123`), con `PerfilProveedor.UltimoNumeroPedido` incrementado en la misma transacción. | ✅ Aprobada |
| D13 | Lo que debe la tienda | En la página del proveedor y en el carrito, la tienda ve su **saldo y lo vencido** con ese proveedor (la cuenta de su cliente en el proveedor, con el cálculo de la spec 3). Es un dato de la propia tienda; no ve nada más de la cuenta del proveedor. Desde 1.3.0 (`TIENDA-6`): se rotula **"Según Distribuidora Norte"**, porque es la cuenta del proveedor y puede no coincidir con la que la tienda lleva en su sistema (se concilian con los avisos de la spec 12); incluye los cobros a rendir ya registrados y lo que está "A cuenta de pedidos sin facturar" (spec 3, D10). | ✅ Aprobada |
| D14 | Avisos y permisos | Avisos con `notificarAdministradores()`: al proveedor, pedido nuevo (en revisión, con el motivo) y pedido cancelado; a la tienda, pedido aceptado (y lo que quedó sin reserva), rechazado (con el motivo) y pedido interno cargado a su nombre. Módulo `pedidos_b2b` (proveedor): `:page`, `:get`, `:set`. La tienda pide y cancela con `marketplace:set`. | ✅ Aprobada |
| D15 | Stock por debajo de lo comprometido (1.3.0, `STOCK-10`) | Al editar el stock de un artículo en una sucursal (Productos) y, cuando exista una pantalla de bajas manuales, al registrar una baja a mano, si el stock nuevo queda por debajo de lo **reservado más lo que está en la calle**, la pantalla avisa ("Hay 8 reservadas para pedidos y 18 en la calle: el stock quedaría por debajo") y pide confirmación; la API lo rechaza si no viene `confirmarBajoComprometido: true`. Si se confirma, **los pedidos conservan su reserva** (no se reasigna nada), el disponible queda negativo, el catálogo muestra "Sin stock" y la caja ve el faltante al facturar (spec 9). Las bajas que hacen los flujos (rotura en una entrega, faltante de la carga) no preguntan: ya descuentan lo que corresponde. Es un control del núcleo sobre columnas del núcleo: no pregunta por el tipo de comercio y, sin pedidos, no aparece nunca. | ✅ Aprobada (06/12/2026) |
| D16 | Depósito en uso (1.3.0, `STOCK-12`) | El depósito de pedidos **no se puede cambiar** en el perfil mientras tenga pedidos abiertos (en cualquier estado salvo `CANCELADO`, `RECHAZADO`, `ENTREGADO`, `ENTREGADO_PARCIAL` y `ANULADO`, así los estados que sumen otras specs quedan abiertos sin tocar esta regla) o, con la spec 19, cargas de preventista abiertas: "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito". La pantalla de sucursales **no deja desactivar** la sucursal que es el depósito de pedidos: "Es el depósito de pedidos: cambialo antes en el perfil". Una sola función, `depositoEnUso()` en `src/lib/proveedor/`, que usan las dos pantallas. Cierra la R6 de la spec 2. | ✅ Aprobada (06/12/2026) |
| D17 | Forma de entrega (1.4.0) | Cada pedido tiene su **forma de entrega**: `REPARTO`, como hasta ahora, o `RETIRO`: el cliente lo pasa a buscar por el depósito del pedido. `RETIRO` se ofrece solo si el proveedor prende **"Los clientes pueden retirar en el local"** (`PerfilProveedor.PermiteRetiro`, apagado por defecto). La tienda la elige en el carrito ("Que me lo traigan" o "Lo retiro en Casa Central", con la dirección de esa sucursal); en el pedido interno y en el del preventista, la elige quien lo carga. No cambia nada más: el mismo monto mínimo, la misma reserva, los mismos motivos de revisión y la misma condición de pago. Después de enviado, la tienda no la cambia (D9); el proveedor sí, mientras el pedido no esté en una carga ni entregado ("Cambiar a retiro" o "Cambiar a reparto"), y la tienda recibe el aviso. La entrega en el local es de la spec 11 (D18) y la fecha para retirar, de la spec 10 (D11). | ✅ Aprobada (06/12/2026) |
| D18 | Ciclo de vida único (1.6.0, `SIS-5`) | **Decisión del usuario (06/12/2026): una sola tabla de estados del pedido.** Las transiciones válidas son **solo** las de la tabla de [flujo-y-reglas §4.1](../flujo-y-reglas.md) (T1 a T18), que reemplaza a las listas sueltas de esta spec (R3), de la 9 (R2) y de la 11 (R2). En código viven en un solo lugar, `src/lib/pedidos/estado.ts`:<br>• `TRANSICIONES`: la tabla, como datos (desde, acción, hacia, condición);<br>• `transicionarPedido(tx, { pedidoId, accion, usuarioId, datos? })`: busca la fila de la tabla para el estado actual y la acción; si no existe, **409** con el estado actual en texto de pantalla ("El pedido está facturado: no se puede cancelar", 1.7.3); si la acción es del otro lado (la tienda rechazando), **403** (1.7.3). Si existe, hace la **actualización condicional** (`where: { Id, Estado: desde }`): si otro usuario lo cambió antes, 409 y no hace nada. En la misma transacción registra el evento (D19).<br>**Ninguna ruta ni función cambia `PedidoB2B.Estado` directo**: las specs 9, 11, 19, 20 y 22 llaman a `transicionarPedido()` dentro de su propia transacción. Un test recorre el código y falla si encuentra una escritura de `Estado` fuera de `estado.ts`. | ✅ Aprobada (06/12/2026) |
| D19 | Historial del pedido (1.6.0, `SIS-5`) | `PedidoB2BEvento`: **cada cambio de estado y cada hecho importante** del pedido, con fecha, acción, estado anterior y nuevo (si cambió), usuario (vacío = tarea automática), comprobante o carga relacionados y un detalle corto. Los hechos que no cambian el estado se registran con `registrarEventoPedido()` (la lista está en flujo-y-reglas §4.1). Se ve como **línea de tiempo**:<br>• el **proveedor**, en el detalle del pedido: todo, con el nombre de cada usuario;<br>• la **tienda**, en "Mis pedidos": solo los eventos marcados `VisibleTienda` (enviado, con el motivo de la revisión si la hubo (1.7.4), creado por el proveedor, aceptado, rechazado, cancelado (1.7.3), facturado, fecha de entrega, en reparto, entregado, no entregado, anulado, cobro registrado) y sin nombres de empleados: "Distribuidora Norte".<br>El historial **no se edita ni se borra**: corregir algo es otro evento. Los detalles de los GET de pedidos (proveedor y tienda) lo devuelven. | ✅ Aprobada (06/12/2026) |
| D20 | Tres estados, no uno (1.6.0) | El estado del pedido sigue **la mercadería**. **El pago no es un estado del pedido**: se lee de la factura (sin factura, pendiente, pago parcial, pagada, vencida; spec 3 y spec 11, D10) y **la plata de la calle**, de la rendición (a rendir o rendida; spec 20). `resumenPedido()` en `estado.ts` arma los tres para las pantallas: "Entregado · Pagada · Rendido". Así se pueden ver sin combinar estados: entregado y sin cobrar, cobrado y sin rendir, pagado por anticipado y sin entregar. | ✅ Aprobada (06/12/2026) |
| D21 | Repetir pedido (1.7.0, FUN-01) | En **Mis pedidos** y en el detalle de un pedido, **"Repetir pedido"** suma al carrito de ese proveedor los renglones del pedido, con **lo pedido** de cada uno:<br>• no copia precios: el carrito se valida con `POST /api/marketplace/carrito/validar` (D3), así que valen el precio, el disponible, el mínimo y el múltiplo **de hoy**;<br>• una cantidad que ya no cumple el mínimo o el múltiplo se sube a la siguiente válida, con el aviso "Ajustado al múltiplo de 6";<br>• un artículo que ya no está publicado, o un proveedor con el vínculo que ya no permite pedir, no se suma: "2 artículos ya no están disponibles" con su nombre;<br>• si el carrito de ese proveedor ya tiene renglones, pregunta "Sumar al carrito" o "Reemplazar el carrito" (Q10).<br>No envía nada: la tienda revisa y toca "Enviar pedido". Sirve con pedidos en cualquier estado (Q11). Sin ruta nueva: usa el detalle (`GET ?Id=`) y la validación del carrito. | ✅ Aprobada (09/12/2026) |
| D22 | Percepción estimada (1.7.2) | Mientras la spec 4 esté pospuesta (`FISC-3`), el carrito **no muestra percepción**: `validar` devuelve `percepcionEstimada: null`. La spec 4 la suma en ese campo. El mínimo nunca la cuenta (D5). | ✅ Aprobada (16/12/2026) |
| D23 | Stock que no alcanza (1.7.2, `TIENDA-1`) | Con `MostrarStock` `EXACTO`: "Quedan N cajas de Coca-Cola"; con `RANGO`: "No hay stock suficiente de Coca-Cola para esa cantidad", sin número. En el carrito, al enviar y al repetir. | ✅ Aprobada (16/12/2026) |
| D24 | Test de concurrencia (1.7.2, R1) | `src/lib/pedidos/pedidos.concurrent.test.ts`, como el de caja: solo con `PEDIDOS_DB_TESTS=1`, sobre la base de prueba, con un proveedor y una tienda propios y aislados; prueba el último stock con dos pedidos, la venta del POS contra un pedido, liberar al cancelar y rechazar y que la reserva nunca sea negativa. | ✅ Aprobada (16/12/2026) |
| D25 | Aviso de stock negativo en el POS (1.7.2, Q2) | La venta de un artículo que permite stock negativo y tiene reservas responde `avisosStock` ("Hay 8 reservadas para pedidos de Coca-Cola") y el POS lo muestra como aviso, sin frenar la venta. | ✅ Aprobada (16/12/2026) |
| D26 | Carrito en el navegador (1.7.2, Q4) | Almacenamiento local, separado por comercio y usuario; cada renglón guarda solo artículo, cantidad y proveedor; el resto se pide a `validar`. | ✅ Aprobada (16/12/2026) |
| D27 | E2E (1.7.2) | La fase 14 suma pedir → reserva → cancelar, un pedido aceptado desde la bandeja, uno rechazado con motivo y el POS del proveedor que no vende lo reservado. Facturar y entregar siguen en la spec 9. | ✅ Aprobada (16/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  EN_REVISION
  PENDIENTE
  CANCELADO
  RECHAZADO
  // FACTURADO: spec 9 · EN_REPARTO, ENTREGADO, ENTREGADO_PARCIAL, NO_ENTREGADO, ANULADO: spec 11
}

/// 1.6.0 (D19): lo que puede pasarle a un pedido. Las que cambian el estado son las de
/// la tabla de flujo-y-reglas §4.1; las demás son hechos sin cambio de estado.
enum AccionPedidoB2B {
  // cambian el estado (T1 a T19)
  ENVIAR
  CREAR_INTERNO
  AUTOVENTA
  ENVIAR_A_ENTREGAS
  ACEPTAR
  RECHAZAR
  CANCELAR
  FACTURAR
  DESHACER_ENTREGA
  ARMAR_CARGA
  QUITAR_DE_CARGA
  ENTREGAR
  ENTREGAR_PARCIAL
  NO_ENTREGAR
  ENTREGAR_EN_LOCAL
  ANULAR
  ENTREGAR_SIN_SENAL // T19 (flujo-y-reglas 1.4.0), 1.7.2
  // hechos sin cambio de estado
  ENTREGADO_EN_CALLE
  AGREGAR
  CAMBIAR_FORMA_ENTREGA
  FECHA_ENTREGA
  RESERVA_VENCIDA
  VOLVER_A_RESERVAR
  AVISO_FACTURA
  COBRO_REGISTRADO
  NC_POR_EMITIR
  NC_EMITIDA
  PAPELES_ENTREGADOS
  RECEPCION_CONFIRMADA
}

/// 1.6.0 (D19): historial del pedido. No se edita ni se borra.
model PedidoB2BEvento {
  Id             BigInt           @id @default(autoincrement())
  TenantId       BigInt           // el proveedor
  PedidoId       BigInt
  Fecha          DateTime         @default(now())
  Accion         AccionPedidoB2B
  EstadoAnterior EstadoPedidoB2B?
  EstadoNuevo    EstadoPedidoB2B?
  UsuarioId      BigInt?          // vacío: tarea automática
  ComprobanteId  BigInt?          // factura, NC, devolución, remito o recibo
  RepartoId      BigInt?          // la carga (spec 11) o CargaPreventistaId (spec 19)
  Detalle        String?          @db.VarChar(300)
  VisibleTienda  Boolean          @default(false)

  @@index([TenantId, PedidoId, Fecha])
}

enum OrigenPedidoB2B {
  MARKETPLACE
  INTERNO
  PREVENTISTA       // 1.2.0, SPEC-CALLE-002 (spec 19)
  AUTOVENTA         // 1.5.0, SPEC-CALLE-004 (spec 22): nace entregado desde la carga
}

enum FormaEntregaPedido { // 1.4.0 (D17)
  REPARTO
  RETIRO
}

enum CondicionPagoPedido {
  CTA_CTE
  CONTRA_ENTREGA
  ANTICIPADO
}

enum MotivoRevisionPedido {
  VINCULO_SUSPENDIDO
  DEUDA_VENCIDA
  SUPERA_CREDITO
  REVISION_MANUAL
  // SIN_VINCULO: spec 14
}

model ArticuloStock {
  // ...campos actuales
  /// Comprometido por pedidos B2B pendientes de facturar (SPEC-PROV-005 D1).
  /// Disponible = Stock - CantidadReservada - CantidadEnCalle (la última, spec 19)
  CantidadReservada Decimal @default(0) @db.Decimal(18, 2)
}

model PerfilProveedor {
  // ...campos de la spec 2
  MontoMinimoPedido          Decimal @default(0) @db.Decimal(18, 2)
  AceptaContraEntrega        Boolean @default(true)
  AceptaAnticipado           Boolean @default(false)
  DiasToleranciaDeudaVencida Int     @default(0)
  RevisarTodosLosPedidos     Boolean @default(false)
  UltimoNumeroPedido         Int     @default(0)
  PermiteRetiro              Boolean @default(false) // 1.4.0: los clientes pueden retirar en el local (D17)
}

/// Pedido de una tienda a un proveedor (SPEC-PROV-005)
model PedidoB2B {
  Id                  BigInt                @id @default(autoincrement())
  ProveedorTenantId   BigInt
  PersonaClienteId    BigInt                // cliente en el proveedor (siempre)
  TiendaTenantId      BigInt?               // vacío si el cliente no usa PuntoX
  SucursalEntregaId   BigInt?               // sucursal de la tienda
  NumeroPedido        Int
  Origen              OrigenPedidoB2B
  Estado              EstadoPedidoB2B
  DepositoId          BigInt                // donde reserva (y factura, spec 9)
  CondicionPago       CondicionPagoPedido
  FormaEntrega        FormaEntregaPedido    @default(REPARTO) // 1.4.0: reparto o retiro en el local (D17)
  Total               Decimal               @db.Decimal(18, 2) // con IVA, sin percepciones
  MontoMinimoAplicado Decimal               @db.Decimal(18, 2)
  NotasTienda         String?               @db.VarChar(500)
  NotasProveedor      String?               @db.VarChar(500)
  MotivoRevision      MotivoRevisionPedido?
  DetalleRevision     String?               @db.VarChar(500)
  MotivoRechazo       String?               @db.VarChar(500)
  FechaReserva        DateTime?
  FechaAceptacion     DateTime?
  UsuarioAceptacionId BigInt?
  UsuarioCreadorId    BigInt                // de la tienda o del proveedor, según el origen
  FechaCreacion       DateTime              @default(now())
  FechaActualizacion  DateTime              @updatedAt

  @@unique([ProveedorTenantId, NumeroPedido])
  @@index([ProveedorTenantId, Estado])
  @@index([TiendaTenantId, Estado])
  @@index([PersonaClienteId])
}

model DetallePedidoB2B {
  Id                        BigInt  @id @default(autoincrement())
  PedidoId                  BigInt
  ArticuloId                BigInt  // del proveedor
  CodigoSnapshot            Int
  DescripcionSnapshot       String  @db.VarChar(250)
  CodigoBarraSnapshot       String  @db.VarChar(100)
  NombreUnidadVentaSnapshot String  @db.VarChar(30)
  UnidadesPorBultoSnapshot  Int
  CantidadPedida            Decimal @db.Decimal(18, 2) // en la unidad de venta
  CantidadReservada         Decimal @default(0) @db.Decimal(18, 2)
  PrecioUnitario            Decimal @db.Decimal(18, 2) // con IVA
  Subtotal                  Decimal @db.Decimal(18, 2)

  @@index([PedidoId])
}
```

Relaciones con `Tenant` (las dos), `Persona_Cliente`, `Sucursal` y `Articulo`. La migración deja `CantidadReservada` en 0: nada cambia hasta el primer pedido.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Tipo | Para qué |
|---|---|---|---|---|
| `/api/marketplace/carrito/validar` | POST | `marketplace:get` | Tienda | `{ proveedorId, renglones: [{ articuloId, cantidad }] }` → precios, disponible, errores, total, mínimo, percepción estimada y lo que debe (D3, D13). No guarda nada. |
| `/api/marketplace/pedidos` | GET · POST | `marketplace:get` / `marketplace:set` | Tienda | Mis pedidos (paginado, `?estado=&proveedorId=`, `?Id=` el detalle). `POST { proveedorId, renglones, condicionPago, sucursalEntregaId, notas, formaEntrega }` (`formaEntrega` desde 1.4.0) envía (D4 a D7, D11). |
| `/api/marketplace/pedidos` | PATCH | `marketplace:set` | Tienda | `{ id, accion: CANCELAR }` (D9). |
| `/api/portal-proveedor/pedidos` | GET | `pedidos_b2b:get` | Proveedor | Bandeja paginada (`?estado=&origen=&q=&clienteId=`); `?Id=` el detalle con renglones, reservas y motivo. |
| `/api/portal-proveedor/pedidos` | POST | `pedidos_b2b:set` | Proveedor | Pedido `INTERNO` (D10). `?validar=true` devuelve los avisos sin guardar. |
| `/api/portal-proveedor/pedidos` | PATCH | `pedidos_b2b:set` | Proveedor | `{ id, accion: ACEPTAR \| RECHAZAR, motivo? }` (D8). |
| `/api/portal-proveedor/pedidos` (1.4.0) | PATCH | `pedidos_b2b:set` | Proveedor | `{ id, accion: CAMBIAR_FORMA_ENTREGA, formaEntrega }` (D17); el POST del pedido interno también recibe `formaEntrega`. |
| `/api/portal-proveedor/perfil` (de la spec 2) | — | Administrador | Proveedor | Suma los campos de pedidos de `PerfilProveedor`. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Reserva atómica:** reservar y liberar son actualizaciones condicionales dentro de la transacción que cambia el pedido. La reserva nunca queda desfasada del pedido; `CantidadReservada` nunca baja de 0.
2. **R2 — El servidor calcula:** precios, total, mínimo, motivos de revisión y disponible se calculan en el servidor al enviar; nunca se toman del body.
3. **R3 — Transiciones válidas:** solo las de la tabla única de [flujo-y-reglas §4.1](../flujo-y-reglas.md), con `transicionarPedido()` (D18); otra responde 409 con el estado actual, sin cambiar nada ni registrar eventos. Desde 1.6.0 reemplaza a la lista de §3.7 del borrador.
4. **R4 — Cada lado filtra por su tenant:** la tienda ve y cancela solo sus pedidos (`TiendaTenantId = sesión`); el proveedor, solo los suyos (`ProveedorTenantId = sesión`). La tienda solo pide a un proveedor con el que tiene un vínculo que lo permite (D7).
5. **R5 — El crédito se calcula en la transacción:** el saldo, lo vencido y los pedidos en curso se leen dentro de la misma transacción que crea el pedido (regla 8 de §8.3).
6. **R6 — Disponible único:** el catálogo, el carrito, el POS y la pantalla de stock usan la misma definición (D1). El catálogo de la spec 7 pasa a restar lo reservado (y, con la spec 19, lo que está en la calle).
7. **R7 — El POS no vende lo reservado:** `disponibleParaVenta()` en `crearVenta()` (D2).
8. **R8 — Fotos inmutables:** los datos guardados en el renglón no cambian si después cambian el artículo, el precio o la publicación.
9. **R9 — Lo que no participa no cambia:** sin pedidos, el POS, el stock y las ventas se comportan igual que hoy.
10. **R10 — Lo enviado no depende del vínculo (1.3.0, `VINC-3`):** suspender, bloquear o cancelar el vínculo no cambia el estado de los pedidos ya enviados. La tienda los sigue viendo y puede cancelar los `EN_REVISION` o `PENDIENTE`; el proveedor decide si los factura o los rechaza; lo facturado sigue su camino.
11. **R11 — Retiro solo si el proveedor lo ofrece (1.4.0):** un pedido `RETIRO` a un proveedor con `PermiteRetiro` apagado responde 400 "Este proveedor no ofrece retiro en el local". La forma de entrega no cambia con el pedido en una carga o entregado (409).

### 5.4 Interfaz

**Tienda**
- **Catálogo y página del proveedor (spec 7):** en cada tarjeta, cantidad (de a múltiplo, desde el mínimo) y "Agregar". Un ícono de carrito con el total de renglones.
- **`/compras/marketplace/carrito`**: una sección por proveedor con sus renglones, errores por renglón, total, la **barra hacia el mínimo** ("Te faltan $12.400 para el mínimo de $100.000"), la percepción estimada ("más $3.630 de percepción estimada, se calcula en la factura"), lo que debe y lo vencido; condición de pago, sucursal de entrega y notas; **"Enviar pedido"**, deshabilitado con el motivo mientras no llegue al mínimo o haya errores.
- **`/compras/marketplace/pedidos`** y **`/[id]`**: estado ("En revisión del proveedor", "Pendiente", "Rechazado: …"), renglones con lo reservado y lo que quedó "a reponer", y "Cancelar pedido".
- **Repetir pedido (1.7.0, D21):** el botón "Repetir pedido" en cada fila y en el detalle; lleva al carrito con los avisos de lo ajustado y lo que ya no está.
- **Carrito y Mis pedidos (1.4.0, D17):** si el proveedor ofrece retiro, "¿Cómo lo recibís?": "Que me lo traigan" o "Lo retiro en Casa Central", con la dirección. El pedido muestra su forma de entrega.

**Proveedor**
- **Menú Proveedor → "Pedidos"**, con un número de pedidos en revisión.
- **`/portal-proveedor/pedidos`**: pestañas En revisión (destacada, con el motivo), Pendientes, Rechazados y Cancelados; filtros por origen y cliente.
- **`/portal-proveedor/pedidos/[id]`**: cliente, tienda y sucursal de entrega, condición de pago, renglones (pedido, reservado, a reponer), motivo y detalle de la revisión; "Aceptar" y "Rechazar". El botón "Generar venta" llega con la spec 9.
- **`/portal-proveedor/pedidos/new`**: elegir cliente y artículos, con los mismos controles que el carrito y los avisos de D7 antes de guardar.
- **Perfil comercial:** sección "Pedidos": monto mínimo, condiciones aceptadas, tolerancia de deuda vencida y "Revisar todos los pedidos".
- **Forma de entrega (1.4.0, D17):** en el perfil, "Los clientes pueden retirar en el local"; en la bandeja y el detalle, la columna "Entrega" (reparto o retiro) y "Cambiar a retiro" o "Cambiar a reparto"; en el pedido interno, la forma de entrega.

**Núcleo**
- **POS:** el buscador muestra el disponible y "(N reservadas)"; el mensaje de stock insuficiente habla del disponible.
- **Stock por sucursal:** columna "Reservado" cuando hay algo reservado.
- **Productos (D15):** el aviso "Hay 8 reservadas para pedidos y 18 en la calle" con "Confirmar".
- **Sucursales y perfil (D16):** los mensajes de depósito en uso.

---

## 6. Criterios de aceptación

```gherkin
Feature: Pedidos B2B con reserva

  Scenario: Pedido de un cliente aprobado
    Given "Almacén Don Pepe" con vínculo APROBADO, cuenta corriente sin límite y sin deuda vencida
    When envía un pedido de 5 cajas de Coca-Cola a cuenta corriente
    Then el pedido queda PENDIENTE con número PED-000123
    And se reservan 5 cajas en el depósito de pedidos
    And el proveedor recibe el aviso

  Scenario: Monto mínimo
    Given un mínimo de $100.000
    When el carrito suma $87.600
    Then ve "Te faltan $12.400 para el mínimo de $100.000" y no puede enviar
    And si lo envía igual por la API, recibe MONTO_MINIMO_NO_ALCANZADO con el mínimo y el faltante

  Scenario: El mínimo no cuenta las percepciones
    Given un mínimo de $100.000
    When el carrito suma $99.000 más $3.000 de percepción estimada
    Then el botón "Enviar pedido" sigue deshabilitado

  Scenario: Mínimo y múltiplo
    Given una publicación con mínimo 2 y múltiplo 2
    When pide 3 cajas
    Then el renglón muestra "Se vende de a 2 cajas"

  Scenario: El último stock
    Given quedan 5 cajas disponibles
    When dos tiendas envían a la vez pedidos de 5 cajas
    Then una reserva las 5
    And la otra recibe "Quedan 0 cajas de Coca-Cola" y su pedido no se crea

  Scenario: Pedir sin stock
    Given una publicación que permite pedir sin stock y 3 cajas disponibles
    When pide 5
    Then se reservan 3 y 2 quedan "a reponer"

  Scenario: Deuda vencida
    Given la tolerancia es 0 y el cliente debe $85.000 vencidos hace 12 días
    When envía un pedido
    Then queda EN_REVISION con el motivo DEUDA_VENCIDA y "Debe $85.000 vencidos hace 12 días"
    And no reserva stock

  Scenario: Supera el crédito
    Given límite $500.000, saldo $420.000 y un pedido en curso a cuenta corriente de $50.000
    When envía $60.000 a cuenta corriente
    Then queda EN_REVISION con SUPERA_CREDITO
    And el mismo pedido contra entrega queda PENDIENTE

  Scenario: Vínculo suspendido o bloqueado
    Given el vínculo está SUSPENDIDO
    Then su pedido queda EN_REVISION con VINCULO_SUSPENDIDO
    And con el vínculo BLOQUEADO no puede enviar

  Scenario: Aceptar con menos stock
    Given un pedido EN_REVISION de 10 cajas y 6 disponibles
    When el proveedor lo acepta
    Then pasa a PENDIENTE con 6 reservadas y 4 a reponer
    And la tienda recibe el aviso con lo que quedó sin reserva

  Scenario: Rechazar
    When el proveedor rechaza un pedido PENDIENTE con el motivo "Sin reparto esa semana"
    Then se libera lo reservado y la tienda ve el motivo

  Scenario: Cancelar
    When la tienda cancela un pedido PENDIENTE
    Then se libera lo reservado y el proveedor recibe el aviso

  Scenario: El POS no vende lo reservado
    Given 10 cajas en el depósito de pedidos y 8 reservadas
    When el cajero vende 3 en esa sucursal
    Then la venta se rechaza con "Stock insuficiente para Coca-Cola. Requerido: 3, Disponible: 2"
    And en otra sucursal sin reservas, el control es el de hoy

  Scenario: Pedido interno
    Given un cliente sin PuntoX con deuda vencida
    When el proveedor carga un pedido interno
    Then antes de guardar ve "Debe $85.000 vencidos hace 12 días"
    And al confirmar, el pedido queda PENDIENTE y reserva

  Scenario: La tienda ve el pedido interno
    Given un pedido interno para un cliente vinculado
    Then aparece en "Mis pedidos" de esa tienda

  Scenario: Precios del momento del envío
    Given el precio cambió mientras la tienda armaba el carrito
    When envía
    Then el pedido se guarda con el precio nuevo, y si no llega al mínimo, ve el nuevo faltante

  Scenario: Multi-tenant
    Given otra tienda y otro proveedor con pedidos
    Then ninguno ve ni cancela pedidos que no son suyos

  Scenario: Sin pedidos, nada cambia
    Given un comercio sin pedidos B2B
    Then el POS y el stock funcionan igual que hoy

  Scenario: Contra entrega sin pagar cuenta como deuda vencida (1.3.0)
    Given la tolerancia es 0 y un pedido contra entrega de $40.000 entregado el 03/12 sin pagar
    When la tienda envía otro pedido el 04/12
    Then queda EN_REVISION con DEUDA_VENCIDA y "Debe $40.000 vencidos hace 1 día"
    And si lo envía el mismo 03/12, no entra en revisión por esa deuda

  Scenario: Contra entrega sin cuenta corriente activa
    Given un cliente sin la cuenta corriente activa y un proveedor que acepta contra entrega
    Then puede enviar el pedido contra entrega pero no a cuenta corriente

  Scenario: Artículo que no descuenta stock
    Given un artículo publicado con DescuentaStock en falso
    When la tienda pide 50
    Then el pedido queda PENDIENTE sin reserva para ese renglón y sin "a reponer"

  Scenario: Editar el stock por debajo de lo comprometido
    Given 30 cajas en el depósito, 8 reservadas y 18 en la calle
    When alguien edita el stock a 20
    Then ve "Hay 8 reservadas para pedidos y 18 en la calle: el stock quedaría por debajo"
    And si confirma, el stock queda en 20, las reservas no cambian y el catálogo muestra "Sin stock"

  Scenario: Depósito en uso
    Given 3 pedidos facturados sin entregar en Casa Central, el depósito de pedidos
    When el administrador quiere cambiar el depósito a Depósito Sur
    Then ve "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito"
    And no puede desactivar Casa Central en Sucursales

  Scenario: Pedido pendiente con el vínculo bloqueado
    Given un pedido PENDIENTE de "Almacén Don Pepe"
    When el proveedor bloquea el vínculo
    Then el pedido sigue PENDIENTE con su reserva
    And la tienda lo ve y lo puede cancelar, y el proveedor lo puede facturar o rechazar

  Scenario: Pedido para retirar en el local (1.4.0)
    Given el proveedor ofrece retiro en el local
    When la tienda envía un pedido con "Lo retiro en Casa Central"
    Then el pedido queda para retirar y reserva igual que uno con reparto
    And respeta el mismo monto mínimo

  Scenario: El proveedor no ofrece retiro (1.4.0)
    Given el proveedor no ofrece retiro en el local
    Then el carrito no muestra la opción
    And un pedido para retirar responde 400 "Este proveedor no ofrece retiro en el local"

  Scenario: Cambiar la forma de entrega (1.4.0)
    Given un pedido PENDIENTE con reparto
    When el proveedor lo cambia a retiro
    Then el pedido queda para retirar y la tienda recibe el aviso

  Scenario: Transición que no está en la tabla (1.6.0)
    Given un pedido FACTURADO
    When la tienda intenta cancelarlo
    Then la ruta responde 409 con "El pedido está facturado: no se puede cancelar"
    And el estado no cambia y no se registra ningún evento

  Scenario: Repetir un pedido (1.7.0, D21)
    Given "Almacén Don Pepe" pidió la semana pasada 5 cajas de Coca-Cola a $10.000 y 2 de Sprite
    And hoy la Coca-Cola está a $10.500 y la Sprite ya no está publicada
    When toca "Repetir pedido" con el carrito vacío
    Then el carrito tiene 5 cajas de Coca-Cola a $10.500
    And ve "1 artículo ya no está disponible: Sprite"
    And no se envió ningún pedido

  Scenario: Dos usuarios a la vez (1.6.0)
    Given un pedido EN_REVISION
    When el proveedor lo acepta y la tienda lo cancela al mismo tiempo
    Then gana el primero y el segundo recibe 409 con el estado nuevo

  Scenario: Línea de tiempo (1.6.0)
    Given el pedido PED-000123 se envió, se aceptó, se facturó, salió en la carga N.º 15 y se entregó
    Then el proveedor ve los cinco eventos con fecha, hora y usuario
    And la tienda ve los mismos eventos sin nombres de empleados, y no ve los internos
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/pedidos/estado.test.ts`, 1.6.0) | Cada fila de la tabla (T1 a T19) y cada transición que no está (409); la actualización condicional con dos usuarios; el evento en la misma transacción; `VisibleTienda`; `resumenPedido()`. Un test que busca escrituras de `Estado` fuera de `estado.ts`. |
| Unitario (`src/lib/pedidos/revision.test.ts`) | D7: cada motivo, el orden, el detalle, crédito con pedidos en curso (solo los `PENDIENTE`), contra entrega sin control de crédito, contra entrega entregado y sin pagar como deuda vencida desde el día siguiente (`CTA-8`). |
| Unitario (`src/lib/pedidos/carrito.test.ts`) | Mínimo y múltiplo, monto mínimo y faltante, pedir sin stock, total sin percepciones. |
| API (1.4.0) | Forma de entrega: retiro con y sin `PermiteRetiro` (R11), cambio por el proveedor (en una carga o entregado, 409), aviso a la tienda, pedido interno con retiro. |
| Unitario (`src/lib/stock/disponible.test.ts`) | Disponible, `disponibleParaVenta()` con y sin pedido propio, stock negativo permitido (D2), artículo que no descuenta stock (`STOCK-11`). |
| Unitario (`src/lib/proveedor/depositoEnUso.test.ts`) | D16: pedidos en cada estado (abiertos y cerrados), otro depósito, multi-tenant. |
| API (`productos`, `sucursales`, `portal-proveedor/perfil`, se amplían) | D15: sin confirmación → 400 con lo comprometido; con confirmación, guarda; sin pedidos, igual que hoy. D16: cambiar el depósito o desactivar la sucursal en uso → 400. |
| Integración (base de prueba) | Reserva condicional con dos pedidos concurrentes por el último stock; liberar en cancelar y rechazar; `CantidadReservada` nunca negativa (R1). |
| API (`marketplace/carrito/validar`, `marketplace/pedidos`, `portal-proveedor/pedidos`) | Cada camino de §6, 409 de R3, multi-tenant (R4), permisos y tipo de comercio. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| API (`comprobantes/route.test.ts`, se amplía) | El POS controla contra el disponible (R7) y, sin reservas, igual que hoy (R9). |
| Componente | Carrito con barra de mínimo y errores; Mis pedidos; bandeja y detalle; pedido interno con avisos; POS con reservadas. |
| E2E | La fase de la etapa 1 llega con la spec 9; esta spec suma el recorrido pedir → reserva → cancelar. Toca el schema y el POS: suite completa al cerrar (fases 7 y 8 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/pedidos src/lib/stock src/lib/ventas src/app/api/marketplace src/app/api/portal-proveedor src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # CantidadReservada, PerfilProveedor y pedidos (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_pedidos_b2b` | §5.1. |
| `src/lib/stock/disponible.ts` (nuevo) | Disponible, reservar y liberar (D1), `disponibleParaVenta()` (D2), lo comprometido para el aviso de D15. |
| `src/lib/proveedor/depositoEnUso.ts` (nuevo), `src/app/api/portal-proveedor/perfil`, `src/app/api/sucursales/route.ts` (`DELETE`) | D16. |
| `src/app/api/productos/route.ts` y su formulario | El aviso de D15. |
| `src/lib/pedidos/carrito.ts`, `revision.ts`, `crearPedido.ts`, `numero.ts` (nuevos) | D3 a D12. |
| `src/lib/ventas/crearVenta.ts` | Control contra el disponible (R7). |
| `src/lib/marketplace/catalogo.ts` | Resta lo reservado (R6). |
| `src/lib/validations/pedido.schema.ts` (nuevo) | Zod. |
| `src/app/api/marketplace/carrito/validar`, `.../pedidos`, `src/app/api/portal-proveedor/pedidos` (nuevos) | §5.2. |
| `src/store/useCarritoB2BStore.ts` (nuevo) | Carrito por proveedor en el navegador (D3). |
| `src/app/(dashboard)/compras/marketplace/carrito`, `.../pedidos`, `src/app/(dashboard)/portal-proveedor/pedidos` (lista, `[id]` y `new`) (nuevos) | Pantallas. |
| Buscador del POS, pantalla de stock por sucursal, perfil del proveedor | Disponible, reservadas y configuración. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `pedidos_b2b` y menús. |
| `docs/API.md`, `docs/modules/ventas.md`, `docs/modules/productos.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La reserva condicional se escribe como una sola sentencia atómica (el plan define si es `$executeRaw` o una función de la base). Importes con `Number()` antes de sumar. Los textos en lenguaje simple ("Te faltan $12.400 para el mínimo", "a reponer", "En revisión del proveedor").

---

## 11. Límites

- **Siempre:** la reserva dentro de la transacción del pedido (R1); el test de concurrencia por el último stock; tests de que sin pedidos el POS no cambia (R9); la suite completa de E2E al cerrar.
- **Preguntar antes:** bloquear la venta del POS con stock negativo permitido; dejar enviar un pedido debajo del mínimo; mostrarle a la tienda algo de la cuenta del proveedor que no sea su propio saldo.
- **Nunca:** tomar precios, totales o el disponible del body; reservar fuera de la transacción; dejar `CantidadReservada` negativa o desfasada.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Qué condiciones de pago hay y quién las habilita? | **Cuenta corriente** si el cliente la tiene activa (ficha del cliente, con su límite); **contra entrega** y **anticipado** según lo que acepte el proveedor en su perfil (contra entrega sí y anticipado no, por defecto). No se configuran por tienda: si hace falta, se suma después. |
| Q2 | Con un artículo que **permite stock negativo**, ¿el POS puede vender lo reservado? | **Sí, como hoy, pero con aviso** ("Hay 8 reservadas para pedidos"). El stock negativo es una decisión explícita del comercio de vender sin stock; bloquearlo cambiaría el POS de las tiendas que lo usan. `PROV-D19` vale para todos los demás artículos. |
| Q3 | El pedido **interno** de un cliente con deuda o sin crédito, ¿entra en revisión? | **No**: lo carga el mismo proveedor, así que la pantalla le **avisa antes de guardar** y él decide. Entrar en revisión para aceptarlo él mismo sería un paso de más. |
| Q4 | ¿El carrito se guarda en el navegador o en la base? | **En el navegador**, por usuario y proveedor, como el carrito del POS. Es más simple y alcanza para la etapa 1. Si las tiendas piden seguir el carrito en otro dispositivo, se pasa a la base. |
| Q5 | ¿El carrito muestra la **percepción**? | **Sí, estimada**, con el mismo cálculo de la spec 4 y los datos del proveedor, y aclarando que se calcula en la factura. No suma al mínimo. Así la tienda no se sorprende con el total de la factura. |
| Q6 | Al **aceptar** un pedido en revisión sin stock suficiente, ¿qué pasa? | **Reserva lo disponible** y lo que falta queda "a reponer", visible para los dos. Al facturar (spec 9) el proveedor factura lo que tenga. Es más simple que obligarlo a editar cantidades antes de aceptar. |

### 12.2 Preguntas de la 1.4.0 (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿El retiro en el local viene prendido? | **Apagado**: lo prende el proveedor que tiene un local o un depósito donde atender. |
| Q8 | ¿El pedido para retirar tiene otro monto mínimo? | **No**: el mismo mínimo para los dos. |
| Q9 | ¿Se puede retirar en otra sucursal que no sea el depósito del pedido? | **No**: se retira donde está la mercadería (`STOCK-4`). Varios depósitos de salida siguen fuera del alcance. |

### 12.3 Preguntas de la 1.7.0 (09/12/2026)

El usuario las **aprobó el 09/12/2026** tal como se propusieron.

| # | Pregunta | Propuesta |
|---|---|---|
| Q10 | Si el carrito de ese proveedor ya tiene renglones, ¿"Repetir pedido" suma o reemplaza? | **Pregunta**: "Sumar al carrito" o "Reemplazar el carrito". Pisarlo sin avisar haría perder lo que la tienda estaba armando. |
| Q11 | ¿Se puede repetir un pedido rechazado o cancelado? | **Sí**: lo que se repite es la lista de artículos, no el pedido. Muchas veces se cancela para volver a pedir. |
