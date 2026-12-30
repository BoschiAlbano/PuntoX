# 📱 Especificación Técnica (SDD): El preventista en la calle

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-002` |
| **Versión** | `1.8.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El [plan](plan.md) y las [tareas](task.md) de la **parte 1** (D20) se aprobaron el 28/12/2026; implementada y cerrada ese día, salvo la devolución (D10); el [plan](plan-parte-2.md) y las [tareas](task-parte-2.md) de la **parte 2** se aprobaron, implementaron y cerraron el 30/12/2026 |
| **Fecha de actualización** | 2026-12-30 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Cartera y ruta, Pedidos B2B, Ventas (factura desde el pedido), Devoluciones, Comunicados, Cuenta corriente |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 19, etapa 4 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `STOCK-8`, `CALLE-4`, `COMP-4` y de lo en calle de `STOCK-1`; comparte `STOCK-9`, `CALLE-1`, `CALLE-3`, `CALLE-5`, `CTA-5`, `CTA-7` y `COMP-6`; usa `CALLE-2` (spec 20), `CTA-3` (spec 3), `STOCK-3` (spec 9), `STOCK-6` (spec 11) y `CALLE-8` (spec 18) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §5.3 (ruta del día, comunicado `VISITA`, pedido previo), §5.4 (visitas), §5.5 (pedidos y ventas en la calle; conectividad, primera fase), §3.9 (devolución desde el preventista), §2.6.5 (`/calle`, `/calle/clientes/[id]`), §8.2 (`Visita`), §9.3 (día de un preventista) · `PROV-D3` (primero online) |
| **Depende de** | [SPEC-CALLE-001](../preventa-cartera/spec.md) (módulo, permisos, cartera y ruta); usa [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) y [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (pedido y factura), [SPEC-PROV-010](../devoluciones-cambios/spec.md) (devoluciones), [SPEC-PROV-012](../seguir-comunicados/spec.md) (comunicado `VISITA`), [SPEC-PROV-013](../promociones-proveedor/spec.md) (promociones) y [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (deuda y cobros que esperan su factura). Desde 1.5.0, la entrega en el momento usa además [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (`registrarBaja()`) y [SPEC-CALLE-003](../calle-reparto-caja/spec.md) (cobros a rendir), y se implementa **después de la spec 20** (D20) |
| **Habilita** | Repartidor y cobros a rendir (spec 20), autoventa (spec 22), trabajo sin señal (spec 24) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (factura desde el teléfono con permiso de ventas y caja abierta, sin cobro; devoluciones pendientes salvo permiso; la distancia avisa y no bloquea; solo su cartera; aviso de visita opcional; sin seguimiento de ubicación). Se anota el origen `PREVENTISTA` en las specs 8 (1.2.0) y 13 (1.2.0). |
| 1.2.0 | 2026-12-05 | Por la spec 20 (D2, aprobada): la factura desde el teléfono usa la **caja abierta del depósito** del pedido, la haya abierto quien la haya abierto, con el preventista como usuario del movimiento; sin caja abierta en el depósito no se factura. Cambian D9, R5, el escenario de §6 y Q1. |
| 1.3.0 | 2026-12-05 | **Decisión del usuario: el preventista no factura**, solo toma pedidos. La autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron. D9 pasa a ser **"Entregado en el momento"**: si lleva mercadería, entrega el pedido y anota lo que cobró; la caja lo factura y cobra (spec 9, 1.2.0), y el pedido queda entregado sin pasar por el reparto. Cambian el objetivo, el alcance, D9, el modelo, las rutas, R5, la interfaz, §6, §7 y Q1; se suman Q7, Q8 y V1 para revisar. |
| 1.4.0 | 2026-12-05 | **Aprobada por el usuario** con Q7 y Q8 como se propusieron. **V1 resuelto por el usuario:** la entrega en el momento lleva **remito de entrega**, y después la factura; los dos se mandan **por link** al cliente, y si hace falta el papel se lleva en la misma vuelta, otro día o en la próxima visita. Se suma D14 (remito de entrega) y D15 (papeles para entregar). |
| 1.5.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con dos decisiones del usuario del 05/12/2026: la **carga del preventista** y **todo lo que se cobra en la calle es un cobro a rendir**. Falta que el usuario apruebe el texto. **Carga** (`STOCK-8`, nuevas D16 y D17): la administración registra la salida, que sale del disponible y no del stock, y la vuelta, donde lo que falta es una baja "Faltante en calle" a nombre del preventista (`registrarBaja()`, spec 11). **Entrega en el momento** (D9): solo con lo de la carga (`CALLE-4`); lo entregado pasa a la reserva del pedido y libera la del depósito (`STOCK-9`); el monto a cobrar suma las percepciones estimadas (`CALLE-3`); un pedido entregado no se cancela, no se rechaza ni admite agregados. **Cobro al entregar** (nueva D18, `CALLE-2`): cobro a rendir con recibo, vinculado al pedido y esperando su factura; reemplaza a la anotación de 1.3.0 (se quita `CobroAnotadoPedido`; la Q8 pasa a la Q10). **Remito de entrega** (D14, `COMP-4`): tipo propio `REMITO_ENTREGA = 12`, porque el Remito (tipo 5) cuenta como venta (E7). **Deshacer la entrega** (nueva D19) y **orden de implementación** en dos partes (nueva D20). También D1 (`CALLE-8`) y D13 (cargas y faltantes en el panel). Cambian el objetivo, el estado actual, el alcance, el modelo, las rutas, las reglas, la interfaz, §6, §7, §8, §9, §11 y §12 (nueva 12.3). |
| 1.6.0 | 2026-12-06 | Por la spec 22 (autoventa, que volvió por decisión del usuario del 06/12/2026): la **carga** (D16) también se le registra a un usuario con `calle_autoventa` aunque no sea preventista, por ejemplo un repartidor, y lo vendido por autoventa cuenta como **entregado de la carga**, así que la vuelta (D17) lo descuenta de lo esperado. "Deshacer entrega" (D19) sobre una autoventa cancela el pedido (spec 22, D10). La entrega en el momento y deshacerla quedan en el historial del pedido (spec 8, D19: `ENTREGADO_EN_CALLE` y `DESHACER_ENTREGA`). Falta que el usuario apruebe el texto. |
| 1.6.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.6.2 | 2026-12-22 | Las cantidades pasan a `Decimal(18, 3)`, por [SPEC-STOCK-002](../../stock-tres-decimales/spec.md) D7 (aprobada por Albano). Sin otros cambios. |
| 1.7.0 | 2026-12-28 | **Decisiones del plan de la parte 1, aprobadas por Albano** (PQ1 a PQ5) y correcciones al compararla con el código ([plan](plan.md)). La **devolución** desde la calle espera la spec 13 y se suma después (D10, D20). Los pedidos llevan una **clave por envío** (`OperacionCalle`, que se adelanta de la spec 20) para no duplicarse. Agregar a un pedido aceptado que pasaría a revisión se rechaza y se ofrece un pedido aparte (D12). El panel suma **"Visitas del día"**, y los previstos y no visitados se ven por día (D13). Rutas nuevas para buscar artículos sin costo y ver los pedidos propios (§5.2). Cambian D1, D4 a D7 y D10 a D13, y §12.4. |
| 1.8.0 | 2026-12-30 | **Decisiones del plan de la parte 2, aprobadas por Albano** (PQ1 a PQ3, §12.5) y correcciones al compararla con el código ([plan](plan-parte-2.md)). El pedido del preventista cuenta también **lo que lleva en su carga** (D7). Un pedido **anticipado** se entrega solo si se cobra el total (D9, D18). Al facturar lo entregado **no se cambian precios** ni cantidades (D9). El módulo tampoco se apaga con cargas abiertas, y no se da de baja un artículo que está en la calle (D16). El faltante guarda el costo del día de la vuelta (D17). El link de un remito anulado deja de estar disponible (D19). |

---

## 1. Objetivo

Que el preventista haga su día **desde el teléfono**:
- ve su **ruta**;
- en cada cliente consulta la **ficha** (deuda, último pedido, promociones);
- registra la **visita**;
- **toma el pedido** con las mismas reglas que el Marketplace;
- si el comercio lo permite, **entrega en el momento** lo que lleva en su **carga**, con remito de entrega y, si cobra, recibo **a rendir** (la factura la emite la caja);
- carga las **devoluciones** que encuentra en la góndola.

La víspera, los clientes que usan PuntoX pueden recibir el aviso "Mañana pasa Juan". Esta primera versión **necesita conexión** (`PROV-D3`); el trabajo sin señal es de la spec 24.

**Para quién:**
- El **preventista**, que hoy anota en un talonario o en el WhatsApp y después lo pasa (o lo pasa otro).
- La **administración**, que recibe los pedidos al instante y ve cómo va la ruta.
- La **tienda** con PuntoX, que ve el pedido en "Mis pedidos" como cualquier otro.

**Éxito:** el lunes, Juan abre `/calle` y ve sus 41 clientes del día.
1. En "Almacén Don Pepe" registra la visita (la ubicación queda guardada). En la ficha ve que debe $85.000, vencidos hace 12 días, y que la yerba está en promoción.
2. Toca "Repetir último pedido", agrega 2 cajas de yerba y envía. Como el cliente está pasado de su crédito, el pedido queda **en revisión** para la administración.
3. En "Kiosco Sur" anota "Sin pedido: tiene stock" y carga 6 yogures vencidos para devolver.
4. Al mediodía, la administración ve en el panel: 18 de 41 visitados, 11 pedidos, $1.120.000.

---

## 2. Estado actual del código

Relevado el 04/12/2026; E7 a E9, el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Con la spec 18:<br>• el módulo de preventa;<br>• los permisos `calle_preventa` y `calle_reparto`;<br>• el perfil "Preventista";<br>• la cartera y `rutaDelDia()`;<br>• el panel con cartera, ventas y deuda. | [SPEC-CALLE-001](../preventa-cartera/spec.md) |
| E2 | Con la spec 8:<br>• el pedido (`OrigenPedidoB2B`: `MARKETPLACE` o `INTERNO`) con reserva atómica;<br>• monto mínimo;<br>• motivos de revisión (crédito, deuda vencida);<br>• el pedido `INTERNO`, que usa cualquier artículo activo por unidad, con aviso antes de guardar. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) D7, D10 |
| E3 | Con la spec 9: la factura desde el pedido con `crearVenta()` y `facturarPedido()`, en la sucursal del depósito del pedido. Con la spec 1, la caja abierta es obligatoria para cualquier venta. | specs 1 y 9 |
| E4 | Con la spec 13: la solicitud de devolución, con origen `TIENDA` o `PROVEEDOR`. | [SPEC-PROV-010](../devoluciones-cambios/spec.md) D1 |
| E5 | Con la spec 15: el tipo de comunicado `VISITA` ya existe, sin uso, y la tarea diaria de comunicados corre a las 8:00. | [SPEC-PROV-012](../seguir-comunicados/spec.md) |
| E6 | El dashboard (`(dashboard)`) está pensado para escritorio, con menú lateral. No hay pantallas móviles propias. El link público de la factura (SPEC-COMP-002) se comparte por WhatsApp. | `src/app/(dashboard)/layout.tsx`, SPEC-COMP-002 |
| E7 | **El Remito (tipo 5) cuenta como venta:** está en las ventas netas (`TIPOS_VENTA`), las ganancias de la caja, los productos más vendidos, los indicadores de Analíticas y las compras por cliente. Un remito de entrega con el tipo 5 contaría la venta dos veces: el remito y la factura. | `src/lib/analiticas/ventas.ts:16-22`, `src/lib/caja/ganancias.ts:16`, `api/dashboard/top-products/route.ts:43`, `api/analiticas/kpis/route.ts:12-17`, `api/ventas/clientes/route.ts:105` |
| E8 | No se sabe qué mercadería lleva el preventista: `ArticuloStock` solo tiene `Stock` (y, con la spec 8, `CantidadReservada`). Tampoco hay código que registre bajas: `BajaArticulo` y `MotivoBajas` son solo tablas, y `registrarBaja()` la crea la spec 11 (D16). | `prisma/schema.prisma`, [SPEC-PROV-008](../entregas-hoja-carga/spec.md) |
| E9 | Con la spec 20: el cobro a rendir (recibo en el momento, `RendicionCalle`) y `registrarPagoCuentaCorriente()` en dos pasos. Con la spec 3: `EsperaFactura` y `resolverCobrosEnEspera()`. | [SPEC-CALLE-003](../calle-reparto-caja/spec.md) D3, [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) D10 |

---

## 3. Alcance

**Incluye:**
- La vista móvil **`/calle`** con su propio diseño (sin menú lateral): ruta del día, búsqueda en la cartera y ficha del cliente.
- **Visitas** (`Visita`): check-in con ubicación, resultado, motivo, notas, foto y "fuera de ruta".
- **Pedido del preventista** (origen `PREVENTISTA`), con "Repetir último pedido".
- La **carga del preventista** (`STOCK-8`): salida y vuelta que registra la administración, con el faltante como baja a su nombre.
- **Entregar en el momento** lo que lleva en la carga (`CALLE-4`), con el **remito de entrega** (tipo propio, `COMP-4`) y, si cobra, un **cobro a rendir** que espera la factura del pedido (`CALLE-2`, spec 20); la factura la emite la caja (spec 9). Si fue un error, la administración **deshace la entrega**.
- **Devolución desde la calle** (origen `PREVENTISTA`).
- **"Guardar ubicación"** del cliente y "Invitar a PuntoX".
- El **aviso de visita** (comunicado `VISITA`) la víspera, opcional.
- El **pedido previo**: lo que la tienda pidió por el Marketplace desde la última visita.
- Lo que el panel de preventa suma: visitas, no visitados, pedidos tomados.

**No incluye:**
- Los cobros a rendir, el recibo y la rendición (spec 20): esta spec los usa al entregar en el momento (D18).
- El repartidor en el teléfono (spec 20).
- **Facturar desde el teléfono**: se sacó en 1.3.0; la factura la emite la caja.
- Trabajar sin señal (spec 24).
- El historial de movimientos de stock y una pantalla de bajas manuales (posteriores, [flujo-y-reglas §2.3](../flujo-y-reglas.md)): la carga guarda solo su salida, lo entregado y la vuelta.

**Se implementa en dos partes** (D20): primero la vista, las visitas, el pedido, la devolución, el aviso de visita y el panel; **después de la spec 20**, la carga, la entrega en el momento, el remito de entrega, los papeles y el cobro al entregar.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | La vista `/calle` | Una sección con diseño **para teléfono**: botones grandes, una columna y la barra de abajo con "Ruta", "Clientes" y "Más". Entra quien tenga `calle_preventa` (o `calle_reparto`, spec 20) con el módulo activo. La **sucursal activa es el depósito de pedidos** del proveedor, sin elegirla. Un usuario solo de calle entra directo a `/calle` al iniciar sesión. Desde 1.5.0 (`CALLE-8`): si el usuario no tiene asignado el depósito, `/calle` muestra "Pedile al administrador que te dé acceso a Casa Central" y no deja trabajar (spec 18, D13).<br>Desde 1.7.0: entra directo quien tiene **solo** permisos de calle. Con el módulo apagado ve un mensaje y puede cerrar sesión. El doble factor obligatorio y la suscripción vencida rigen igual que en el resto del sistema. Un administrador puede abrirla, pero solo ve clientes si tiene cartera propia. | ✅ Confirmada (05/12/2026) · `CALLE-8`: ✅ aprobado (06/12/2026) |
| D2 | Ruta del día | `rutaDelDia()` (spec 18) del preventista para hoy. Cada cliente aparece con:<br>• su estado: **por visitar**, **con pedido**, **sin pedido**, **cerrado** o **no atendió**;<br>• la marca **"Pedido previo"** si la tienda pidió por el Marketplace desde la última visita;<br>• "Deuda vencida" si la tiene.<br>Arriba, el avance: "18 de 41". "Fuera de ruta" busca en **toda su cartera**. | ✅ Confirmada (05/12/2026) |
| D3 | Solo su cartera | El preventista ve y opera **solo los clientes de su cartera** (spec 18, D12). Un cliente de otro preventista o sin cartera no aparece y sus rutas responden 404 (Q4). | ✅ Confirmada (05/12/2026) |
| D4 | Ficha del cliente | Muestra:<br>• **datos:** nombre, dirección (con "Abrir en Google Maps"), teléfono (con "Llamar" y "WhatsApp"), horario y observaciones;<br>• **cuenta:** saldo, **vencido** y días de atraso, **crédito disponible** (límite − saldo) y condiciones de pago;<br>• **historial:** último pedido con su estado, las últimas 5 visitas y los pedidos previos;<br>• **promociones vigentes** para ese cliente.<br>Acciones: **Registrar visita**, **Tomar pedido**, **Devolución**, **Guardar ubicación** e **Invitar a PuntoX** (si no usa PuntoX).<br>Desde 1.7.0: el **crédito disponible** descuenta también los pedidos sin facturar, igual que el control de revisión (spec 8). "Guardar ubicación" pregunta antes de reemplazar una que ya existe. "Devolución" se suma con D10. | ✅ Confirmada (05/12/2026) |
| D5 | La visita | `Visita` con:<br>• fecha y hora;<br>• **ubicación del teléfono** (si el preventista da permiso) y su **distancia** a la del cliente;<br>• **resultado**: `CON_PEDIDO`, `SIN_PEDIDO` (motivo: `TIENE_STOCK`, `SIN_DINERO`, `COMPRA_A_OTRO`, `PRECIO`, `OTRO`), `CERRADO` o `NO_ATENDIO`;<br>• notas y una foto opcional (bucket privado, como en la spec 13);<br>• "fuera de ruta".<br>Una visita por cliente, preventista y día: registrar de nuevo la actualiza. Enviar un pedido en la ficha la crea o la pasa a `CON_PEDIDO` sola.<br>Desde 1.7.0: `CON_PEDIDO` lo pone **solo el envío de un pedido**; registrar después otro resultado el mismo día no lo borra, pero sí se pueden cambiar las notas y la foto. La foto se achica en el teléfono, queda en el espacio privado `visitas` y se ve con un link que vence. | ✅ Confirmada (05/12/2026) |
| D6 | Lejos del cliente | Si el cliente tiene ubicación y el teléfono está a **más de 300 m**, se avisa ("Estás a 1,2 km de Almacén Don Pepe") pero **no se bloquea**; la distancia queda guardada y el panel la muestra. Sin permiso de ubicación, la visita se guarda "sin ubicación" (Q3). Desde 1.7.0: la distancia la calcula el servidor; si el teléfono informa un error mayor a 300 m, no se avisa. | ✅ Confirmada (05/12/2026) |
| D7 | El pedido | Origen nuevo **`PREVENTISTA`**, con el **preventista** que lo tomó. Se arma como el pedido `INTERNO` (spec 8):<br>• artículos activos por unidad, publicados o no (los publicados respetan mínimo y múltiplo);<br>• la **lista del cliente** y las **promociones** (spec 16);<br>• **disponible** de cada artículo;<br>• **monto mínimo** (sin llegar, no se envía);<br>• condición de pago entre las habilitadas para el cliente.<br>Diferencia con el `INTERNO`: el preventista **no decide la revisión**. Si hay un motivo (crédito, deuda vencida), el pedido queda **`EN_REVISION`** y decide la administración. La tienda con PuntoX recibe el aviso.<br>Desde 1.7.0: solo acepta las condiciones de pago **habilitadas para el cliente**; si el total cambió desde que lo vio, avisa y no envía (SPEC-PROV-013); y cada envío lleva una **clave** (`OperacionCalle`): un reintento devuelve el pedido ya creado. | ✅ Confirmada (05/12/2026) |
| D8 | Repetir último pedido | Copia los artículos y cantidades del último pedido facturado del cliente, con los **precios de hoy**. Los artículos inactivos o sin stock se marcan para revisar. El borrador del pedido se guarda en el teléfono (como el carrito, spec 8) para no perderlo si se corta la señal. | ✅ Confirmada (05/12/2026) |
| D9 | Entregar en el momento | Con **"Los preventistas pueden entregar en el momento"** prendido (`PerfilProveedor.EntregaEnCalle`, apagado por defecto), en un pedido `PENDIENTE` de su cartera el preventista toca **"Entregado en el momento"**. Desde 1.5.0:<br>• necesita su **carga abierta** (D16) y entrega **solo lo que hay en ella** (`CALLE-4`): si no alcanza, "Te quedan 3 en la carga". Puede bajar cantidades; para entregar algo que no está en el pedido, primero lo agrega (`AGREGAR`, como en D12);<br>• en una transacción: cada renglón guarda su `CantidadEntregada` (campo de la spec 11); lo entregado **sale de la carga** y **pasa a la reserva del pedido**, que reemplaza a la que tenía en el depósito: lo que el depósito guardaba se libera y no queda nada "a reponer" (`STOCK-8`, `STOCK-9`); se emite el **remito de entrega** (D14);<br>• muestra el **monto a cobrar**: lo entregado a los precios del pedido más las percepciones estimadas (`CALLE-3`; en cero mientras rija `FISC-3`);<br>• si cobra, el **cobro a rendir** (D18) sale con su recibo, que espera la factura;<br>• comparte por WhatsApp el **link del remito** y, si cobró, el del recibo.<br>**No factura** (decisión del usuario, 05/12/2026): el pedido queda **para facturar en la caja** (spec 9, D14 y D15) con la marca "Entregado", y la caja lo factura con las cantidades entregadas; lo no entregado no se factura y el pedido se cierra con lo entregado (como D7 de la spec 9). Al facturarlo pasa directo a `ENTREGADO`, con `FechaEntrega` y `UsuarioEntregaId` (spec 11) de esta entrega. Hasta entonces la reserva sigue y la tarea de reservas no la libera (`STOCK-7`); el stock baja al facturar, una sola vez (`STOCK-3`). Un pedido entregado **no se cancela, no se rechaza ni admite `AGREGAR`**: se factura, o la administración deshace la entrega (D19). La entrega se registra una sola vez (`CALLE-5`) y queda en el historial del pedido (`ENTREGADO_EN_CALLE`, spec 8, D19; 1.6.0). Un pedido `EN_REVISION` no se puede entregar (Q7). | ✅ Confirmada (05/12/2026) · carga, reserva, cobro a rendir y bloqueos: ✅ aprobado (06/12/2026) |
| D10 | Devolución desde la calle | Origen nuevo **`PREVENTISTA`** en la solicitud (spec 13). Se carga en la ficha, con los artículos que se le facturaron, la cantidad, el motivo y la foto. Nace **`PENDIENTE`** para que la administración la apruebe; si el preventista tiene `devoluciones:set`, nace **`APROBADA`** (Q2). **Desde 1.7.0:** se implementa cuando la spec 13 esté en `master`; hasta entonces no se muestra el botón. | ✅ Confirmada (05/12/2026) |
| D11 | Aviso de visita | `PerfilProveedor.AvisarVisita` (apagado por defecto). Con él prendido, la tarea de comunicados de las 8:00 (spec 15) manda a los clientes con PuntoX que están en la **ruta de mañana** un comunicado `VISITA`: "Mañana pasa Juan de Distribuidora Norte. Si querés, dejá tu pedido armado", con link al catálogo. Es automático: no cuenta para el límite. Se puede silenciar como cualquier tipo (Q5). Desde 1.7.0: llega solo a clientes que no silenciaron las visitas, uno por tienda y día. | ✅ Confirmada (05/12/2026) |
| D12 | Pedido previo | Un pedido del Marketplace del cliente, enviado desde la última visita y sin facturar, aparece en la ruta y en la ficha. El preventista puede **"Agregar a este pedido"**: suma artículos o cantidades antes de que se facture, con las mismas reglas de reserva. **Desde 1.7.0:** lo agregado va con el precio de hoy y lo anterior conserva el suyo. Si el pedido ya estaba aceptado y con el agregado tendría un motivo de revisión, responde 409 "Con esto supera el crédito" y ofrece cargarlo como **un pedido aparte**, que queda en revisión. | ✅ Confirmada (05/12/2026) |
| D13 | Panel | El panel de la spec 18 suma, por preventista y día:<br>• visitados sobre previstos;<br>• visitas por resultado y motivo;<br>• pedidos tomados y su monto;<br>• **no visitados** (en ruta y sin visita al terminar el día);<br>• clientes **sin pedido en las últimas 3 visitas**;<br>• visitas lejos del cliente (D6).<br>Desde 1.5.0 también: las **cargas abiertas** con su antigüedad, lo que llevan y lo entregado (D16), y los **faltantes de mercadería** con su costo (D17), que la spec 18 muestra (D11).<br>**Desde 1.7.0:** suma la lista **"Visitas del día"** (cliente, hora, resultado, motivo, notas, foto y si fue lejos), con filtro por preventista. Previstos y no visitados se ven **por día**, hasta 30 días atrás, "según la cartera actual"; semana y mes muestran solo lo que ocurrió. | ✅ Confirmada (05/12/2026) · cargas y faltantes: ✅ aprobado (06/12/2026) |
| D14 | Remito de entrega | Decisión del usuario (V1): "Entregado en el momento" emite en la misma transacción un **remito de entrega** del cliente, con lo entregado a los precios del pedido, en el depósito del pedido. Desde 1.5.0 (`COMP-4`) es un **tipo de comprobante propio**, `TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA = 12` ("Remito de entrega"), no fiscal y con numeración propia por sucursal (`Contador`), y no el Remito (tipo 5), que cuenta como venta (E7). Lo crea `crearRemitoEntrega()`, una función del núcleo que no sabe de pedidos (§5.1, `SIS-4`):<br>• **no es una venta**: sin formas de pago, sin caja, sin cuenta corriente, **sin mover stock** (`DescontoStock = false`, spec 25) y sin NC ni devolución;<br>• **no cuenta** en ventas, ganancia, productos más vendidos ni indicadores: no entra en `TIPOS_VENTA` ni en las otras listas de E7;<br>• el pedido lo guarda (`RemitoComprobanteId`, `COMP-6`);<br>• **"Compartir remito"** por WhatsApp con el link público (SPEC-COMP-002, al que esta spec le suma el tipo, en el link y en el PDF A4), con la leyenda "Documento no válido como factura".<br>El stock baja una sola vez, al facturar (spec 9, D6). Cuando la caja factura el pedido, el preventista recibe el aviso "La factura del pedido N.º 123 está lista" y la comparte desde la ficha con **"Compartir factura"**. | ✅ Confirmada (05/12/2026) · tipo propio: ✅ aprobado (06/12/2026) |
| D15 | Papeles para entregar | Al entregar, **"El cliente quiere los papeles impresos"** (apagado por defecto) marca el pedido. Hasta que se entreguen, la ficha del cliente muestra **"Llevar en papel: remito N.º 45 y factura A 0003-00001234"** (la factura, cuando exista), con el PDF A4 para imprimir. Se llevan en la misma vuelta, otro día o en la próxima visita, y el preventista toca **"Papeles entregados"**. El panel muestra los papeles pendientes por preventista. | ✅ Confirmada (05/12/2026) |
| D16 | Carga del preventista (1.5.0, `STOCK-8`) | Decisión del usuario (05/12/2026): lo que el preventista lleva para entregar en el momento es su **carga** (`CargaPreventista`), en el depósito de pedidos:<br>• la **salida** la registra la administración (`preventa:set`) con la sucursal activa en el depósito: artículos y cantidades, **solo lo disponible** (`STOCK-1`; si no alcanza, "Hay 20 disponibles"). Lo que lleva **sale del disponible, no del stock** (`ArticuloStock.CantidadEnCalle`): el POS, el Marketplace, los pedidos y las transferencias ya no lo cuentan;<br>• **una carga abierta por preventista**; mientras está abierta se le puede **sumar** mercadería con las mismas reglas, y puede quedar abierta varios días (la mercadería sigue en el vehículo);<br>• el preventista ve **"Mi carga"** en `/calle`: lo que salió, lo entregado y lo que le queda;<br>• los artículos que no descuentan stock (`STOCK-11`) no entran en la carga ni la necesitan para entregarse.<br>`EntregaEnCalle` no se puede apagar con cargas abiertas: "Juan tiene una carga abierta: registrá la vuelta".<br>**Desde 1.6.0:** la carga también se le registra a un usuario con `calle_autoventa` (spec 22), aunque no sea preventista; lo que vende por autoventa cuenta como entregado de la carga. | ✅ Aprobada (06/12/2026) |
| D17 | Vuelta de la carga (1.5.0, `STOCK-8`) | La administración registra la **vuelta** (`preventa:set`, en el depósito): por artículo, lo **esperado** (salió − entregado) y lo que **vuelve**, contado. En una transacción:<br>• lo que vuelve **se libera** (deja de estar en calle);<br>• lo que **falta** (esperado − vuelve) sale por una **baja "Faltante en calle"** con `registrarBaja()` (spec 11, D16; `STOCK-6`) a nombre del preventista (`ResponsableUsuarioId`), y también deja de estar en calle;<br>• si vuelve **más** de lo esperado, avisa "Vuelve más de lo esperado: revisá las entregas". Una entrega que no se hizo se corrige antes: sin facturar, con D19; facturada, con NC o devolución, que devuelve el stock (`STOCK-5`). Si se registra igual, lo de más queda en la observación y no mueve stock, porque nunca salió del disponible;<br>• la carga queda **`CERRADA`**.<br>El faltante de mercadería **no** se descuenta de la rendición, que es de plata (spec 20): queda a nombre del preventista y el panel lo muestra con su costo. | ✅ Aprobada (06/12/2026) |
| D18 | Cobro al entregar (1.5.0, `CALLE-2`) | Decisión del usuario (05/12/2026): **lo que el preventista cobra al entregar es un cobro a rendir** (spec 20, D3), no una anotación:<br>• el recibo (tipo 7) sale en el momento, con sus medios (efectivo, transferencia o cheque con sus datos), queda en la **rendición abierta** del preventista y se comparte por link (`COMP-5`);<br>• queda **vinculado al pedido** (`Comprobante_CuentaCorriente.PedidoB2BId`, spec 20, D14) y **espera su factura** (`EsperaFactura`, spec 3, D10): baja el saldo del cliente al instante y no se aplica a otra factura (`CTA-3`);<br>• lo vinculado al pedido **no supera el monto a cobrar** (D9); si el cliente paga de más (por ejemplo, deuda vieja), el resto es **otro cobro a rendir sin pedido**, que sigue `CTA-3` (`CTA-7`);<br>• cobra solo con **"Los preventistas pueden cobrar"** prendido (spec 20, D7); si está apagado, entrega sin cobrar.<br>Al facturar, `alConfirmar` (spec 9, D15) aplica esos recibos a la factura con `resolverCobrosEnEspera()`; si la factura da distinto (por las percepciones), la diferencia queda en la cuenta corriente (`CALLE-3`). Lo que no cobró vence el día de la entrega, salvo con condición `CTA_CTE` (`CTA-5`). La plata entra en la caja al recibir la rendición (`CAJA-7`). | ✅ Aprobada (06/12/2026) |
| D19 | Deshacer la entrega (1.5.0) | Si "Entregado en el momento" se marcó por error o el cliente no se quedó con la mercadería, la **administración** (`preventa:set`) toca **"Deshacer entrega"** en la carga, solo si el pedido **no está facturado** y la **carga sigue abierta**. En una transacción:<br>• lo entregado **vuelve a la carga** (vuelve a estar en calle);<br>• el pedido vuelve a `PENDIENTE` sin la marca "Entregado", con sus renglones como quedaron, y **vuelve a reservar** lo disponible del depósito (como "Volver a reservar", spec 9, D13; lo que falta queda "a reponer");<br>• el remito de entrega queda **anulado** y su link deja de estar disponible (1.8.0);<br>• los cobros del pedido **siguen esperando** su factura, porque el pedido sigue en pie; si después se cancela o se rechaza, dejan de esperar (spec 20, D14). Un cobro cargado por error se anula con la spec 20 (D16).<br>Con el pedido facturado o la carga cerrada ya no se deshace: se corrige con NC o devolución (`COMP-2`), que devuelve el stock (`STOCK-5`). | ✅ Aprobada (06/12/2026) |
| D20 | Orden de implementación (1.5.0) | Esta spec se implementa en **dos partes**: (1) la vista, la ruta, la ficha, las visitas, el pedido, la devolución (desde 1.7.0, cuando esté la spec 13), el aviso de visita y el panel (D1 a D8 y D10 a D13), antes de la spec 20; (2) **después de la spec 20**, la carga, la entrega en el momento, el remito de entrega, los papeles, el cobro al entregar, deshacer la entrega y lo de cargas del panel (D9 y D14 a D19), porque usan los cobros a rendir. Hasta la parte 2, el perfil no muestra "Los preventistas pueden entregar en el momento". | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum OrigenPedidoB2B {
  MARKETPLACE
  INTERNO
  PREVENTISTA       // SPEC-CALLE-002
}

enum OrigenDevolucion {
  TIENDA
  PROVEEDOR
  PREVENTISTA       // SPEC-CALLE-002
}

enum ResultadoVisita {
  CON_PEDIDO
  SIN_PEDIDO
  CERRADO
  NO_ATENDIO
}

enum MotivoSinPedido {
  TIENE_STOCK
  SIN_DINERO
  COMPRA_A_OTRO
  PRECIO
  OTRO
}

/// SPEC-CALLE-002 D5
model Visita {
  Id                   BigInt           @id @default(autoincrement())
  TenantId             BigInt
  PersonaClienteId     BigInt
  PreventistaUsuarioId BigInt
  Fecha                DateTime         @db.Date   // día en hora Argentina
  FechaHora            DateTime         @default(now())
  Latitud              Decimal?         @db.Decimal(9, 6)
  Longitud             Decimal?         @db.Decimal(9, 6)
  DistanciaMetros      Int?
  Resultado            ResultadoVisita
  MotivoSinPedido      MotivoSinPedido?
  Notas                String?          @db.VarChar(500)
  FotoPath             String?          @db.VarChar(300)
  FueraDeRuta          Boolean          @default(false)
  PedidoId             BigInt?

  @@unique([TenantId, PersonaClienteId, PreventistaUsuarioId, Fecha])
  @@index([TenantId, PreventistaUsuarioId, Fecha])
}

model PedidoB2B {
  // ...campos anteriores
  PreventistaUsuarioId  BigInt?   // con origen PREVENTISTA
  EntregadoEnCalle      Boolean   @default(false)   // D9 (1.3.0)
  FechaEntregaCalle     DateTime?
  EntregadoPorUsuarioId BigInt?
  CargaPreventistaId    BigInt?   // de qué carga salió lo entregado (D9, D19; 1.5.0)
  RemitoComprobanteId   BigInt?   // remito de entrega, tipo 12 (D14)
  PapelesPendientes     Boolean   @default(false)   // D15
  FechaPapelesEntregados DateTime?
}

// 1.5.0: se quita CobroAnotadoPedido. Lo cobrado al entregar es un cobro a rendir
// (spec 20) con Comprobante_CuentaCorriente.PedidoB2BId y EsperaFactura (D18).

model ArticuloStock {
  // ...campos actuales y de la spec 8
  /// Lo que llevan las cargas abiertas de los preventistas (D16, `STOCK-8`).
  /// Disponible = Stock - CantidadReservada - CantidadEnCalle (`STOCK-1`)
  CantidadEnCalle Decimal @default(0) @db.Decimal(18, 3)
}

enum EstadoCargaPreventista {
  ABIERTA
  CERRADA
}

/// Lo que lleva un preventista para entregar en el momento (D16, D17; 1.5.0)
model CargaPreventista {
  Id                   BigInt                 @id @default(autoincrement())
  TenantId             BigInt
  Numero               Int
  PreventistaUsuarioId BigInt
  SucursalId           BigInt                 // el depósito de pedidos
  Estado               EstadoCargaPreventista @default(ABIERTA)
  UsuarioSalidaId      BigInt
  FechaSalida          DateTime               @default(now())
  UsuarioVueltaId      BigInt?
  FechaVuelta          DateTime?
  Observacion          String?                @db.VarChar(500)

  Renglones CargaPreventistaRenglon[]

  @@unique([TenantId, Numero])
  @@index([TenantId, PreventistaUsuarioId, Estado])
}

model CargaPreventistaRenglon {
  Id                BigInt   @id @default(autoincrement())
  CargaId           BigInt
  ArticuloId        BigInt
  CantidadSalida    Decimal  @db.Decimal(18, 3)              // suma lo que se agrega con la carga abierta
  CantidadEntregada Decimal  @default(0) @db.Decimal(18, 3)  // entregas en el momento (D9)
  CantidadVuelta    Decimal? @db.Decimal(18, 3)              // contada a la vuelta (D17)
  CantidadFaltante  Decimal? @db.Decimal(18, 3)
  CostoUnitario     Decimal? @db.Decimal(18, 2)              // el del día de la vuelta (1.8.0)
  BajaArticuloId    BigInt?                                  // la baja "Faltante en calle"

  @@unique([CargaId, ArticuloId])
}

/// Cada envío desde el teléfono, para no registrarlo dos veces (1.7.0; modelo de la spec 20, D17)
model OperacionCalle {
  Id             BigInt   @id @default(autoincrement())
  TenantId       BigInt
  UsuarioId      BigInt
  Clave          String   @db.VarChar(40)
  Tipo           String   @db.VarChar(30)   // PEDIDO
  FechaRecepcion DateTime @default(now())
  Resultado      Json                       // ids creados y huella de lo enviado

  @@unique([TenantId, UsuarioId, Clave])
}

model SolicitudDevolucion {
  // ...campos de la spec 13
  PreventistaUsuarioId BigInt?
}

model PerfilProveedor {
  // ...campos anteriores
  AvisarVisita                 Boolean @default(false)
  EntregaEnCalle               Boolean @default(false)   // D9 (1.3.0)
  UltimoNumeroCargaPreventista Int     @default(0)       // D16 (1.5.0)
}
```

- **Remito de entrega** (D14): `TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA = 12` en `src/lib/constants/comprobantes.ts`, con su etiqueta y su `Contador` por sucursal; guarda el cliente en `Comprobante_Remito`. No se suma a `TIPOS_VENTA`, a `TIPOS_VENTA_NETA` ni a las listas de E7. Lo crea el núcleo:

  ```ts
  // src/lib/comprobantes/remitoEntrega.ts (núcleo, D14): no sabe de pedidos ni de la calle
  function crearRemitoEntrega(tx, args: {
    tenantId: bigint; usuarioId: bigint; empleadoId: bigint; sucursalId: bigint; clienteId: bigint;
    renglones: { articuloId: bigint; cantidad: number; precioUnitario: number }[];
  }): Promise<{ comprobanteId: bigint; numero: number }>;
  ```

- **Una carga abierta por preventista** (R12): se controla en la transacción de la salida.
- `CantidadEnCalle` cambia solo con actualizaciones condicionales, en la transacción de cada paso (R9, R10). El disponible se calcula solo en `src/lib/stock/disponible.ts` (spec 8, D1).

### 5.2 Rutas

Todas bajo `/api/calle/*`, con `calle_preventa` y el módulo activo. Cada una filtra por **la cartera del usuario** (R1).

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/ruta` | GET | `calle_preventa:get` | Ruta de hoy con estados, pedidos previos y avance (D2). |
| `/api/calle/clientes` | GET | `calle_preventa:get` | Buscar en su cartera (fuera de ruta). |
| `/api/calle/clientes/[id]` | GET | `calle_preventa:get` | Ficha (D4). |
| `/api/calle/clientes/[id]/ubicacion` | PUT | `calle_preventa:set` | Guardar ubicación (spec 18, D9). |
| `/api/calle/visitas` | POST | `calle_preventa:set` | Registrar o actualizar la visita del día (D5, D6), con la foto comprimida. |
| `/api/calle/articulos` | GET | `calle_preventa:get` | Buscar artículos para un cliente (`?clienteId=&q=`): precio, promoción y disponible, **sin costo** (1.7.0). `?repetir=true` trae los del último pedido facturado (D8). |
| `/api/calle/pedidos` | GET · POST | `calle_preventa:get` / `:set` | `GET`: los que tomó en los últimos 30 días, con estado y motivo (1.7.0). `POST`: Pedido `PREVENTISTA` (D7) con el núcleo de pedidos de la spec 8; `?validar=true` devuelve precios, disponible, mínimo y motivos sin guardar. |
| `/api/calle/pedidos/[id]` | GET · PATCH | `calle_preventa:get` / `:set` | Ver; `accion: AGREGAR` sobre un pedido previo (D12); `?validar=true` lo revisa sin guardar. Deja la visita "con pedido" y avisa a la administración y a la tienda. |
| `/api/calle/pedidos/[id]` (`accion: ENTREGAR`) | PATCH | `calle_preventa:set` | D9, D14 y D18: cantidades entregadas (contra su carga), cobro a rendir opcional (`{ medios, monto }`) y papeles; emite el remito y, si cobró, el recibo. |
| `/api/calle/pedidos/[id]` (`accion: PAPELES_ENTREGADOS`) | PATCH | `calle_preventa:set` | D15. |
| `/api/calle/pedidos/[id]/enlace` | POST | `calle_preventa:set` | `{ papel }`: link del remito o de la factura, para compartirlo o imprimirlo (D14, D15). |
| `/api/calle/devoluciones` | POST | `calle_preventa:set` | D10, con el núcleo de la spec 13. |
| `/api/calle/carga` | GET | `calle_preventa:get` | Mi carga: lo que salió, lo entregado y lo que queda (D16). |
| `/api/portal-proveedor/preventa/cargas` | GET · POST · PATCH | `preventa:get` / `preventa:set` | Cargas de los preventistas (`?estado=&preventistaId=`; `?Id=` con sus entregas). `POST { clave, preventistaUsuarioId, renglones }` registra la salida o suma a la abierta (D16). `PATCH { id, accion: VUELTA, renglones: [{ articuloId, cantidadVuelta }], observacion? }` (D17) o `{ id, accion: DESHACER_ENTREGA, pedidoId }` (D19). |
| `/api/portal-proveedor/preventa/panel` (spec 18) | GET | `preventa:get` | Suma D13; `?fecha=` para ver un día, hasta 30 días atrás. |
| `/api/portal-proveedor/preventa/visitas` | GET | `preventa:get` | "Visitas del día" (`?fecha=&preventistaId=`), con el link de la foto (1.7.0). |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Solo su cartera:** toda ruta de `/api/calle/*` verifica que el cliente esté en la cartera del usuario (`PreventistaUsuarioId = usuario`); si no, 404. La administración usa sus propias pantallas.
2. **R2 — Las mismas reglas que el Marketplace:** el pedido del preventista usa el mismo código de precios, promociones, mínimo, disponible y reserva que la spec 8; nunca toma precios del body.
3. **R3 — Revisión sin atajos:** con un motivo de revisión, el pedido queda `EN_REVISION`; el preventista no lo puede aceptar.
4. **R4 — Una visita por día:** `@@unique` por cliente, preventista y día (hora Argentina).
5. **R5 — La calle no factura:** el pedido entregado en el momento se factura en la caja (spec 9), con las cantidades entregadas; lo cobrado al entregar es un cobro a rendir con recibo que espera esa factura (1.5.0, `CALLE-2`; en 1.3.0 era una anotación).
6. **R6 — Ubicación opcional:** no tener ubicación nunca impide registrar una visita o un pedido.
7. **R7 — Módulo activo:** con el módulo apagado, `/calle` y `/api/calle/*` responden 403 (spec 18, R1).
8. **R8 — Online:** sin conexión, la pantalla lo dice y no envía; el borrador del pedido queda guardado en el teléfono (D8).
9. **R9 — Solo lo de la carga, una vez (1.5.0, `CALLE-4`, `CALLE-5`):** "Entregado en el momento" descuenta de la carga abierta del preventista con una actualización condicional en la misma transacción; si un artículo no alcanza, 400 "Te quedan 3 en la carga" y no se registra nada. Una segunda entrega del mismo pedido recibe 409 "Ya estaba entregado".
10. **R10 — La mercadería se mueve una vez (1.5.0, `STOCK-8`, `STOCK-9`):** la salida suma a lo en calle; la entrega lo pasa a la reserva del pedido; la factura baja el stock y la reserva (`STOCK-3`); la vuelta libera lo que vuelve y da de baja lo que falta. En ningún paso el disponible queda negativo ni una unidad se cuenta dos veces.
11. **R11 — El remito de entrega no es venta (1.5.0, `COMP-4`):** no suma en ventas, ganancia, productos más vendidos ni indicadores, y no toca caja, stock ni cuenta corriente.
12. **R12 — La carga la registra la administración (1.5.0):** una carga abierta por preventista; el preventista ve la suya pero no registra la salida ni la vuelta.

### 5.4 Interfaz

**`/calle` (teléfono)**
- **Ruta**: el avance arriba, la lista de clientes con su estado y marcas, y "Fuera de ruta".
- **Ficha** (`/calle/clientes/[id]`): datos con Llamar, WhatsApp y Maps; la tarjeta de cuenta (saldo, vencido en rojo, crédito disponible); el último pedido, las visitas y las promociones; los botones de D4.
- **Registrar visita**: resultado con botones grandes, motivo si es "sin pedido", notas y foto.
- **Pedido** (`/calle/clientes/[id]/pedido`):
  - buscador con código de barras (cámara, si el teléfono lo permite) y "Repetir último pedido";
  - renglones con precio, promoción y disponible;
  - abajo, total, mínimo y lo que falta;
  - condición de pago y "Enviar";
  - si queda en revisión, el aviso "Queda en revisión: supera el crédito".
- **Pedido enviado**: estado y **"Entregado en el momento"** (D9): cantidades contra su carga, el monto a cobrar y el bloque **Cobro** (D18) con "Compartir recibo"; después, "Compartir remito" (D14) y, cuando la caja lo facturó, "Compartir factura".
- **Mi carga** (en "Más", D16): lo que salió, lo entregado y lo que le queda, por artículo.
- **Ficha**: "Llevar en papel" con los PDF y "Papeles entregados" (D15).
- **Devolución**: artículos facturados, cantidad, motivo y foto.

**Oficina**
- Panel de preventa con lo de D13.
- En **Pedidos** (spec 8), el origen "Preventista: Juan" y el filtro por preventista.
- En **Caja › Cobros** (spec 9, D14), los pedidos entregados en la calle, con la marca "Cobró Juan: $24.000, recibo a rendir".
- **Preventa › Cargas** (D16, D17, D19): "Registrar salida", "Sumar a la carga", la vuelta con lo esperado y lo contado, los faltantes y, en cada entrega de la carga, "Deshacer entrega".
- En el perfil, "Los preventistas pueden entregar en el momento".
- En **Devoluciones** (spec 13), el origen "Preventista".
- En el perfil, "Avisar a los clientes la víspera de la visita".

---

## 6. Criterios de aceptación

```gherkin
Feature: El preventista en la calle

  Scenario: Ruta del día
    Given Juan con 41 clientes para visitar el lunes 07/12
    When abre /calle ese día
    Then ve los 41 en orden, con "0 de 41"

  Scenario: Registrar una visita con ubicación
    Given "Almacén Don Pepe" con ubicación guardada
    When Juan registra la visita a 40 m
    Then la visita queda con la ubicación, la distancia y la hora

  Scenario: Visita lejos del cliente
    When Juan registra la visita a 1,2 km
    Then ve "Estás a 1,2 km de Almacén Don Pepe"
    And la visita se guarda igual con la distancia

  Scenario: Sin pedido
    When registra "Sin pedido" con motivo TIENE_STOCK
    Then el cliente queda "sin pedido" en la ruta

  Scenario: Pedido dentro de sus condiciones
    Given un cliente sin deuda vencida y con crédito disponible
    When Juan envía un pedido de $150.000
    Then el pedido queda PENDIENTE con origen PREVENTISTA y reserva el stock
    And la visita pasa a CON_PEDIDO

  Scenario: Pedido en revisión
    Given un cliente pasado de su crédito
    When Juan envía un pedido
    Then queda EN_REVISION con el motivo y Juan no lo puede aceptar

  Scenario: Repetir último pedido
    When Juan toca "Repetir último pedido"
    Then se cargan los artículos del último pedido facturado con los precios de hoy
    And los que no tienen stock aparecen marcados

  Scenario: Cliente de otro preventista
    When Juan pide la ficha de un cliente de la cartera de Ana
    Then responde 404

  Scenario: Entregar en el momento con su carga
    Given "Los preventistas pueden entregar en el momento" prendido
    And Juan salió con una carga de 20 gaseosas
    And su pedido PENDIENTE de 12 gaseosas tiene 2 reservadas en el depósito
    When Juan lo marca "Entregado en el momento" con las 12 y cobra $24.000 en efectivo
    Then se emite el remito de entrega, sin mover stock, y Juan puede compartir su link
    And a su carga le quedan 8 y la reserva del pedido pasa a 12
    And el depósito libera las 2 que tenía reservadas
    And se emite un recibo a rendir de $24.000, vinculado al pedido y esperando su factura
    And el pedido aparece en Caja › Cobros con "Cobró Juan: $24.000, recibo a rendir"
    When la cajera lo factura
    Then el stock baja 12, la reserva queda en 0 y el recibo se aplica a la factura
    And el pedido queda ENTREGADO y no aparece en "Para entregar"

  Scenario: No alcanza la carga
    Given a Juan le quedan 3 gaseosas en la carga
    When intenta entregar 5
    Then responde 400 con "Te quedan 3 en la carga" y no se registra nada

  Scenario: Sin carga abierta
    Given Juan no tiene una carga abierta
    Then no ve "Entregado en el momento" y la ruta responde 400 con "No tenés una carga abierta"

  Scenario: Cobra de más al entregar
    Given lo entregado suma $24.000
    When Juan cobra $30.000
    Then $24.000 quedan esperando la factura del pedido
    And los otros $6.000 son otro cobro a rendir, que va a la deuda más vieja

  Scenario: Entregar sin poder cobrar
    Given "Los preventistas pueden cobrar" apagado
    When Juan entrega en el momento
    Then no ve el bloque Cobro y, al facturar, todo queda en la cuenta corriente con vencimiento el día de la entrega

  Scenario: No se cancela un pedido entregado
    Given un pedido entregado en el momento y sin facturar
    When la tienda intenta cancelarlo o el proveedor rechazarlo
    Then responde 400 con "Ya se entregó: se factura o se deshace la entrega"

  Scenario: Deshacer una entrega
    Given Juan marcó por error "Entregado en el momento" y su carga sigue abierta
    When la administración toca "Deshacer entrega"
    Then lo entregado vuelve a su carga y el remito queda anulado
    And el pedido vuelve a PENDIENTE y reserva lo disponible del depósito

  Scenario: Salida de la carga
    Given el depósito tiene 30 gaseosas y 10 reservadas
    When la administración registra una salida de 25 para Juan
    Then responde 400 con "Hay 20 disponibles"
    When registra 20
    Then el disponible queda en 0 y el stock sigue en 30

  Scenario: Vuelta con faltante
    Given Juan salió con 20 gaseosas y entregó 2
    When la administración registra que vuelven 17
    Then las 17 vuelven al disponible
    And se registra una baja "Faltante en calle" de 1 a nombre de Juan
    And la carga queda CERRADA y el panel muestra el faltante con su costo

  Scenario: El remito de entrega no es venta
    When se emite un remito de entrega de $24.000
    Then las ventas, la ganancia de la caja, los productos más vendidos y los indicadores no cambian
    And no cambian el stock, la caja ni la cuenta corriente del cliente

  Scenario: Entregar sin el permiso del comercio
    Given "Los preventistas pueden entregar en el momento" apagado
    Then Juan no ve "Entregado en el momento" y la ruta responde 403

  Scenario: Pedido en revisión
    Given un pedido EN_REVISION
    Then Juan no lo puede marcar "Entregado en el momento"

  Scenario: Papeles impresos en la próxima visita
    Given Juan entregó en el momento y marcó "El cliente quiere los papeles impresos"
    And la caja ya facturó el pedido
    When Juan abre la ficha en la próxima visita
    Then ve "Llevar en papel" con el remito y la factura
    When toca "Papeles entregados"
    Then el pedido deja de tener papeles pendientes

  Scenario: Devolución desde la calle
    When Juan carga 6 yogures vencidos para devolver
    Then se crea una solicitud PENDIENTE con origen PREVENTISTA

  Scenario: Aviso de visita
    Given el aviso de visita prendido y "Kiosco Central" con PuntoX en la ruta de Juan del martes
    When el lunes a las 8:00 corre la tarea de comunicados
    Then "Kiosco Central" recibe "Mañana pasa Juan de Distribuidora Norte"

  Scenario: Pedido previo
    Given "Kiosco Central" envió un pedido por el Marketplace el domingo
    When Juan abre la ruta el lunes
    Then el cliente aparece con "Pedido previo"
    And Juan puede agregarle artículos antes de que se facture

  Scenario: Sin señal
    Given Juan está armando un pedido y se corta la conexión
    Then la pantalla dice "Sin conexión: no se puede enviar" y el pedido queda guardado en el teléfono
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/*.test.ts`) | Estados de la ruta (D2), distancia (D6, fórmula de Haversine), repetir último pedido (D8), pedido previo (D12), panel (D13). Desde 1.5.0 (`carga.test.ts`, `entrega.test.ts`): salida contra el disponible, entrega contra la carga (R9), la reserva que reemplaza a la del depósito (`STOCK-9`), vuelta con faltante y con sobrante (D17), deshacer (D19) y R10 con los números de §6. |
| Unitario (`src/lib/comprobantes/remitoEntrega.test.ts`, 1.5.0) | Sin formas de pago, caja, cuenta corriente ni stock; numeración propia; el tipo 12 no está en `TIPOS_VENTA` ni en las listas de E7 (R11). |
| API (`calle/**`, `portal-proveedor/preventa/cargas`) | Cada camino de §6; R1 con dos preventistas; R3; R4; R7; permisos (`calle_preventa`) y "Entregado en el momento". El pedido usa el núcleo de la spec 8: los tests de precios y reserva de esa spec siguen pasando. Desde 1.5.0: la carga (salida, sumar, vuelta, deshacer, una abierta por preventista, otro comercio); ENTREGAR con cobro a rendir (recibo vinculado y en espera, cobro de más dividido, sin `PreventistaCobra`); cancelar, rechazar o agregar en un pedido entregado → 400. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Ruta, ficha, registrar visita, pedido (repetir, promo, mínimo, revisión), devolución, con tamaño de teléfono. |
| E2E | La fase de preventa (spec 18) suma, con un viewport de teléfono: el preventista ve la ruta, registra una visita, envía un pedido y la administración lo ve. En la parte 2 (D20): la administración registra la salida de la carga; el preventista entrega otro pedido en el momento y cobra; la caja lo factura; la administración registra la vuelta con un faltante y la cajera recibe la rendición (spec 20). Como toca comprobantes, stock y caja, se corren también las fases de Caja (06), Ventas (07) y Analíticas (11). Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/lib/preventa src/lib/marketplace src/lib/comprobantes src/lib/stock src/lib/analiticas src/app/api/calle src/app/api/portal-proveedor
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # visitas y orígenes PREVENTISTA; en la parte 2, cargas y CantidadEnCalle (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_calle_preventista` | §5.1, con el bucket privado para fotos de visitas. |
| `prisma/schema.prisma` + migración `…_carga_preventista` (parte 2, D20) | `CargaPreventista` y sus renglones, `ArticuloStock.CantidadEnCalle`, `PedidoB2B.CargaPreventistaId` y el número de carga. |
| `src/lib/calle/carga.ts`, `entrega.ts` (nuevos, parte 2) | D9 y D16 a D19. |
| `src/lib/comprobantes/remitoEntrega.ts` (nuevo, núcleo), `src/lib/constants/comprobantes.ts`, `compartible.ts`, `representacion.ts` | El remito de entrega: tipo 12, función, link público y PDF (D14). |
| `src/lib/stock/disponible.ts` (spec 8) | Resta `CantidadEnCalle` (`STOCK-1`). |
| `src/lib/calle/` (nuevo): `ruta.ts`, `ficha.ts`, `visita.ts`, `pedido.ts` | D2 a D8, D12. |
| `src/lib/marketplace/pedido.ts` (spec 8), `src/lib/devoluciones/solicitud.ts` (spec 13), `src/lib/comunicados/automaticos.ts` (spec 15) | Origen `PREVENTISTA` y aviso de visita; en la parte 2, cancelar, rechazar y agregar no valen en un pedido entregado (D9). |
| `src/app/api/calle/**` (nuevo) | §5.2. |
| `src/app/calle/` (nuevo, con su propio `layout.tsx` móvil): `page.tsx`, `clientes/[id]`, `clientes/[id]/pedido`, `clientes/[id]/devolucion` y, en la parte 2, `carga` | Pantallas. |
| `src/app/(dashboard)/portal-proveedor/preventa/cargas` (nuevo, parte 2) | Cargas: salida, vuelta y deshacer entrega (D16, D17, D19). |
| `src/middleware.ts` o el inicio de sesión | Usuario solo de calle → `/calle` (D1). |
| `src/lib/preventa/panel.ts` (spec 18) | D13. |
| `docs/API.md`, `docs/modules/` (preventa), documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las pantallas de `/calle` usan HeroUI con tamaños para el dedo (mínimo 44 px) y la paleta de [DESIGN.md](../../../DESIGN.md). El pedido y la factura usan el núcleo; lo propio de la calle vive en `src/lib/calle/`. Textos en lenguaje simple ("Por visitar", "Sin pedido: tiene stock", "Repetir último pedido", "Queda en revisión").

---

## 11. Límites

- **Siempre:** filtrar por cartera en cada ruta (R1); usar el núcleo de pedidos y ventas (R2, R5); mover la mercadería una sola vez (R10); probar que el remito de entrega no cambia las ventas (R11); probar con viewport de teléfono; la suite completa de E2E al cerrar.
- **Preguntar antes:** dejar que el preventista acepte pedidos en revisión; cobrar sin los cobros a rendir de la spec 20; dejar que el preventista registre su salida o su vuelta; bloquear visitas por distancia; guardar la ubicación del preventista fuera de las visitas.
- **Nunca:** mostrar clientes fuera de su cartera; tomar precios del teléfono; entregar más de lo que hay en la carga; contar el remito de entrega como venta; seguir la ubicación del preventista durante el día.

---

## 12. Preguntas resueltas (05/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿El preventista puede **facturar** desde el teléfono? | **No** (decisión del usuario, 05/12/2026, 1.3.0): solo toma pedidos y, si lleva la mercadería, los entrega en el momento; la factura la emite la caja. Antes (1.1.0 y 1.2.0) podía facturar con permiso de ventas. |
| Q2 | Una **devolución** que carga el preventista, ¿necesita aprobación? | **Sí**, nace pendiente para la administración. Si el preventista tiene permiso de devoluciones, nace aprobada y entra directo en el próximo reparto. |
| Q3 | Si registra la visita **lejos del cliente**, ¿se bloquea? | **No**: se avisa y se guarda la distancia, para verla en el panel. Bloquear trae problemas con el GPS de los teléfonos y con clientes mal ubicados. |
| Q4 | ¿Puede tomar pedidos de clientes **fuera de su cartera**? | **No**: si hace falta, la administración pasa el cliente a su cartera. Así cada uno ve solo lo suyo. |
| Q5 | ¿Mandamos el **aviso de visita** la víspera? | **Opcional, apagado por defecto**: a las 8:00 del día anterior, a los clientes con PuntoX que están en la ruta de mañana. El cliente lo puede silenciar. |
| Q6 | ¿Se **sigue la ubicación** del preventista durante el día? | **No**: solo se guarda la ubicación en cada visita. Seguirlo todo el día es invasivo y gasta batería. |

### 12.1 Resueltas en 1.3.0 y 1.4.0 (05/12/2026)

El usuario aprobó Q7 y Q8 como se propusieron. La Q8 cambió en 1.5.0 (Q10).

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿Quién decide si el preventista puede **entregar en el momento**? | El comercio, con **"Los preventistas pueden entregar en el momento"**, apagado por defecto. Un pedido en revisión no se entrega: primero lo aprueba la administración. |
| Q8 | Lo que el preventista cobra al entregar, ¿es un recibo? | **Reemplazada por la Q10 (1.5.0): sí, un cobro a rendir.** Antes: **no, una anotación** en el pedido. Al volver entrega la plata, y la caja factura de contado con esos medios ya cargados. Si no cobró, la caja factura según la condición del pedido. El panel muestra "entregados sin facturar" y "cobrado sin facturar" por preventista. |

### 12.2 Validación fiscal

| # | Pregunta | Decisión |
|---|---|---|
| V1 | Entregar la mercadería sin factura y facturarla en la caja el mismo día, al volver: ¿alcanza con el detalle de lo entregado o hace falta un **remito**? (ARCA pide comprobante para trasladar mercadería y factura al entregar). | **Decisión del usuario:** hace falta **remito de entrega y factura**; los dos se mandan por link al cliente y, si hace falta, el papel se lleva en la misma vuelta, otro día o en la próxima visita (D14, D15). Queda para confirmar con el contador si alcanza el remito de PuntoX ("no válido como factura") o hace falta un remito "R" con CAI; si hace falta, se suma después. |

### 12.3 De la revisión del flujo completo (05/12/2026)

Q9 y Q10 las decidió el usuario el 05/12/2026; Q11 a Q14 eran propuestas de esta revisión y el usuario las **aprobó el 06/12/2026**.

| # | Pregunta | Decisión |
|---|---|---|
| Q9 | ¿Con qué mercadería entrega el preventista en el momento? La 1.4.0 no lo decía: lo entregado seguía reservado en el depósito y no se sabía qué llevaba. | **Con su carga** (decisión del usuario): lo que lleva sale del disponible, entrega solo eso y a la vuelta lo que falta es una baja a su nombre (D16, D17; `STOCK-8`). |
| Q10 | Lo que cobra al entregar, ¿es un recibo? (reemplaza la Q8) | **Sí, un cobro a rendir** (decisión del usuario): el recibo sale en el momento y espera la factura del pedido (D18; `CALLE-2`). |
| Q11 | ¿El remito de entrega usa el Remito (tipo 5)? | **Propuesta: no, un tipo propio** (`REMITO_ENTREGA = 12`), porque el tipo 5 cuenta como venta en cinco lugares y la venta se contaría dos veces (E7, D14; `COMP-4`). |
| Q12 | ¿Se puede deshacer una entrega en el momento marcada por error? | **Propuesta: sí, la administración**, mientras el pedido no esté facturado y la carga siga abierta; después, NC o devolución (D19). |
| Q13 | ¿Quién registra la salida y la vuelta de la carga? | **Propuesta: la administración**, en el depósito; el preventista ve su carga pero no la registra (D16, D17; R12). |
| Q14 | Con "Los preventistas pueden cobrar" apagado, ¿el preventista cobra lo que entrega? | **Propuesta: no**: entrega sin cobrar y todo queda en la cuenta corriente, con vencimiento el día de la entrega (D18; `CTA-5`). |

### 12.4 Del plan de la parte 1 (28/12/2026)

Aprobadas por Albano el 28/12/2026.

| # | Pregunta | Decisión |
|---|---|---|
| PQ1 | ¿Se espera la spec 13 para la devolución desde la calle? | **No:** la parte 1 sale sin devolución y se suma después (D10). |
| PQ2 | ¿Cómo se evita un pedido duplicado si se corta la señal? | Con una **clave por envío** (`OperacionCalle`), adelantada de la spec 20 (D7). |
| PQ3 | ¿Qué pasa si agregar a un pedido aceptado supera el crédito? | **No se agrega:** se ofrece un pedido aparte, que queda en revisión (D12). |
| PQ4 | ¿Dónde ve la oficina las notas, la foto y la distancia? | En **"Visitas del día"**, en el panel (D13). |
| PQ5 | ¿Cómo se cuentan los no visitados si la cartera cambia? | **Por día**, hasta 30 días atrás y según la cartera actual (D13). |

### 12.5 Del plan de la parte 2 (30/12/2026)

Aprobadas por Albano el 30/12/2026.

| # | Pregunta | Decisión |
|---|---|---|
| PQ1 | Si en el depósito no queda, ¿el preventista puede tomar un pedido de lo que lleva encima? | **Sí:** su pedido cuenta el disponible del depósito más lo que le queda en la carga. En el depósito se reserva lo que haya; el resto queda "a reponer" hasta que lo entregue. Los demás pedidos no cambian. |
| PQ2 | ¿Un pedido **anticipado** se puede entregar sin cobrar? | **No:** se cobra el total de lo entregado. Si los preventistas no pueden cobrar, ese pedido no se entrega en el momento. |
| PQ3 | ¿La caja puede cambiar el **precio** al facturar lo ya entregado? | **No:** ni precios ni cantidades. Se corrige con NC o deshaciendo la entrega. |
