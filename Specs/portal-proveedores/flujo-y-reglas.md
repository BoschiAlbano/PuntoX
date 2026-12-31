# 🔁 Portal de Proveedores — flujo completo y reglas transversales

| Metadato | Detalle |
|---|---|
| **Versión** | `1.6.4` |
| **Estado** | 🟢 Reglas de caja aprobadas funcionalmente en conjunto (09/12/2026) y `CAJA-4` por sucursal aprobada por Albano (10/12/2026); SPEC-CAJA-001 (núcleo de caja, spec 26) implementada en DEV el 10–11/12/2026, con `COMPARTIDA` y `POR_USUARIO` bloqueadas en producción hasta el gate FISC-003. El resto conserva la aprobación del usuario de la 1.4.1 (06/12/2026 y 09/12/2026) |
| **Fecha de actualización** | 2026-12-30 |
| **Mapa** | [Portal de Proveedores](README.md) |
| **Ejemplos** | [docs/negocio/portal-proveedores-ejemplos.md](../../docs/negocio/portal-proveedores-ejemplos.md): un caso con nombres y montos |

### Historial de cambios

Las descripciones de aprobación o revisión de las versiones anteriores reflejan el estado documental de entonces. La versión vigente y su aprobación se indican en los metadatos; las reglas CAJA vigentes están en §5.1.

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Propuesta, después de revisar el flujo completo contra las 22 specs y el código. Decisiones del usuario (05/12/2026): **carga del preventista** (lo que lleva sale del disponible y se concilia a la vuelta); **todo lo que se cobra en la calle es un cobro a rendir**; **en un pedido, factura, presupuesto o remito descuentan stock**, con una **devolución no fiscal** nueva en el núcleo (spec 25); **el contra entrega vence el día de la entrega**. Las specs que cambian están en §8. Las demás reglas son **propuestas de la revisión** para cerrar los problemas que encontró, sin decisión del usuario todavía; entre ellas: la caja de la sucursal de cada operación (`CAJA-3`); los pendientes para la caja de quien no la tiene (`CAJA-6`); `registrarBaja()` en el núcleo, porque hoy no hay código que registre bajas (`STOCK-6`); la recepción de la tienda en dos pasos (`TIENDA-2`); el remito de entrega como tipo propio, porque el Remito cuenta como venta (`COMP-4`); deshacer una entrega en el momento y que la administración registre la salida y la vuelta de la carga (spec 19); cada medio confirmado en la rendición y anular un cobro a rendir (`CALLE-6`, spec 20); y no cerrar sesión con cobros o entregas sin enviar (`CALLE-7`). Falta que el usuario apruebe el texto. |
| 1.1.0 | 2026-12-06 | Propuesta a pedido del usuario, después de revisar el día completo de un proveedor con local (mostrador, Marketplace, preventistas y repartidores en la misma sucursal). Suma la **caja compartida** (spec 26, nueva; `CAJA-8`) y el **retiro en el local** (specs 8, 10 y 11); casos nuevos en §6.3 y §6.8. Falta que el usuario apruebe el texto. |
| 1.1.1 | 2026-12-06 | **Decisiones del usuario (06/12/2026):** aprobó las preguntas abiertas de las specs 8 (Q7–Q9), 10 (Q6–Q7), 11 (Q7–Q9), 19 (Q11–Q14), 20 (Q8–Q11), 21 (Q7), 24 (Q8–Q10), 25 (Q1–Q3) y 26 (Q1–Q4), y las reglas propuestas sin pregunta propia: `CAJA-3`, `CAJA-6`, `STOCK-6` (`registrarBaja()` en el núcleo) y `TIENDA-2`. **Por ahora no se usan percepciones** (`FISC-3`): las specs 4 y 5 quedan para más adelante. Falta que apruebe el texto completo de las specs en revisión. |
| 1.2.0 | 2026-12-06 | **Decisiones del usuario (06/12/2026):** la **rendición se hace siempre al cajero de turno**, quien abrió la caja, también con la caja compartida; **sin caja abierta no se rinde**, y los pedidos siguen entrando por todos los canales (`CAJA-1`, `CAJA-7`, §6.8). **Vuelve la autoventa** (spec 22, reescrita): factura la caja, se vende a clientes del comercio y a altas rápidas, y con deuda vencida o sin crédito solo al contado (`CALLE-1`, `CALLE-4`, nueva `CALLE-9`, §6.9). Falta que el usuario apruebe el texto. |
| 1.3.0 | 2026-12-06 | **Decisiones del usuario (06/12/2026):** aprobó las preguntas Q1 a Q5 de la spec 22; **una tabla única de estados del pedido** (§4.1, T1 a T18) con su **historial** (`PedidoB2BEvento`) y la regla nueva `SIS-5`, que es de la spec 8; el **aviso de facturado dice siempre el día de entrega** (specs 9, 10 y 11). Falta que el usuario apruebe el texto. |
| 1.3.1 | 2026-12-06 | **Aprobado por el usuario** (06/12/2026), junto con todas las specs del portal. Sin cambios de contenido. |
| 1.4.0 | 2026-12-09 | Propuesta desde las [propuestas de evolución v0.4](../../docs/Propuestas-Bugs/PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md) (DIS-01); falta que el usuario apruebe el texto. **Entrega sin señal de un pedido facturado:** la spec 24 (D18) lo pasa a `ENTREGADO`, pero la tabla no tenía esa transición (T16 pide `entregas:set` y es en el local). Se suma **T19** (`ENTREGAR_SIN_SENAL`). **T5:** aceptar un pedido en revisión que ya está entregado en la calle no vuelve a reservar. |
| 1.4.1 | 2026-12-09 | **Aprobada por el usuario** (09/12/2026): aprobó el texto completo y las preguntas tal como se propusieron. Sin cambios de contenido. |
| 1.5.0 | 2026-12-09 | Adenda transversal de caja para SPEC-CAJA-001 v2 y SPEC-CAJA-002: actualiza CAJA-1/3/4, modalidades por etapa, cierre responsable/supervisado, arqueo y controles financieros. Pendiente de aprobación conjunta; no se atribuye aprobación de Albano. |
| 1.5.1 | 2026-12-09 | Aprobación conjunta confirmada por el usuario con autorización de Albano para las reglas de caja transversales y ambas specs. No autoriza por sí sola la implementación; siguen aplicando aprobación de plan/tareas y restricciones de entorno. |
| 1.5.2 | 2026-12-09 | Alineación editorial de la terminología de modalidades y de los ejemplos con reglas vigentes; se aclara que §8 es historial y se actualiza la aprobación técnica PLAN-01/tareas. Sin cambio funcional. |
| 1.6.0 | 2026-12-10 | **Decisión de Albano:** `CAJA-4` pasa de "una caja abierta por usuario en todo el tenant" a "una caja abierta por usuario en cada sucursal": un usuario puede tener cajas abiertas en distintas sucursales a la vez. |
| 1.6.1 | 2026-12-11 | Actualización editorial por la implementación de SPEC-CAJA-001 (v2.2.1): se corrigen las referencias de versión y de estado. Sin cambio de reglas. Con `CAJA-4` por sucursal, la venta ya no avisa "tu caja está abierta en otra sucursal": responde que no hay caja abierta en esta sucursal. |
| 1.6.4 | 2026-12-30 | **Decisiones de Albano (PQ1 a PQ3 del plan de la parte 2 de la spec 19):** el pedido del preventista cuenta también lo que lleva en su carga (`STOCK-8`); un anticipado se entrega solo si se cobra el total (`CALLE-4`); lo entregado se factura sin cambiar artículos, cantidades ni precios (T9). |
| 1.6.3 | 2026-12-17 | **Decisión de Albano (17/12/2026, PQ3 del plan de la spec 11):** nueva fila **T13b**: con la carga `EN_CURSO`, una parada `ENTREGADO` o `NO_ENTREGADO` que no generó NC, devolución, cobro, baja ni pendiente se deshace (`DESHACER_ENTREGA`) y el pedido vuelve a `EN_REPARTO`. |
| 1.6.2 | 2026-12-16 | **Decisión de Albano (16/12/2026, PQ1 del plan de la spec 9):** T8 también desde `EN_REVISION`: facturar un pedido en revisión cuenta como aceptado (spec 9, D1 y D5). |

---

## 1. Para qué sirve

Este documento define **cómo trabaja el portal de punta a punta** y **cómo toca el resto de PuntoX**: caja, stock, cuenta corriente, comprobantes, la tienda y la calle.

- **Cada regla tiene una spec dueña**, que la implementa y la prueba. Si una spec y este documento no coinciden, es un error.
- **Para cambiar una regla:** se cambia primero acá y en la spec dueña, con su historial, y recién después el código. Las demás specs la citan por su código (por ejemplo, `CAJA-3`).
- Los [ejemplos](../../docs/negocio/portal-proveedores-ejemplos.md) cuentan un caso de punta a punta; este documento da las reglas y todos los casos (§6).

---

## 2. Alcance

### 2.1 Incluye

| Parte | Qué hace el portal | Specs |
|---|---|---|
| Comercio proveedor | Tipo de comercio inmutable, Plan Proveedor, perfil comercial y depósito de pedidos. | 2 |
| Clientes | Vínculo con cada tienda (invitación o solicitud) y catálogo con el precio de su lista. | 6, 7 |
| Pedidos | Pedido de la tienda, del preventista, de autoventa o interno; revisión; reserva; condición de pago. | 8, 22 |
| Venta | La caja factura el pedido con `crearVenta()`: factura, presupuesto o remito. | 9 |
| Entrega | Zonas y fecha; cargas, paradas, parciales, no entregados y cobro al entregar; retiro en el local. | 8, 10, 11 |
| Tienda | Recepción que crea la compra, factores de conversión, diferencias y devoluciones. | 12, 13 |
| Marketplace abierto | Directorio, seguir, comunicados, promociones y precios programados. | 14 a 17 |
| Calle (opcional) | Preventa y cartera; pedido y entrega en el momento con la carga; autoventa desde la carga; reparto desde el teléfono; cobros a rendir; trabajo sin señal. | 18 a 20, 22, 24 |
| Núcleo que se toca | Orquestación de venta y compra, caja compartida, cuenta corriente con plazo, percepciones, transferencias y devolución no fiscal. Lo usan también las tiendas. | 1, 3, 4, 5, 21, 25, 26 |

### 2.2 No incluye

Nada de esto se hace sin una spec nueva aprobada:
- Vender o facturar en la calle, el camión como sucursal y el CAEA (specs 22 y 23, descartadas).
- Una caja por usuario de la calle: la calle cobra a rendir (spec 20).
- Que un comercio sea tienda y proveedor a la vez (`PROV-D1`).
- Varios depósitos de salida para un mismo pedido.
- Topes de efectivo en la calle, comisiones de preventistas y COT.

### 2.3 Después, fuera del portal

- **Historial de movimientos de stock**, que hoy no existe: serviría para auditar reservas, cargas, NC, bajas, transferencias y recepciones.
- **Pantalla de bajas manuales** (rotura o vencimiento en el depósito, fuera de un pedido): hoy no existe; cuando llegue usa `registrarBaja()` y el aviso de `STOCK-10`.
- **Anular recibos de la oficina**: hoy no existe; la spec 20 anula solo cobros a rendir antes de recibir la rendición.
- Los "Posteriores" del [mapa](README.md): pedido sugerido, comunicados por email y WhatsApp, bonificaciones, catálogo por link y comisión por venta.

---

## 3. Quién hace qué

| Quién | Comercio | Dónde | Qué hace |
|---|---|---|---|
| Administración | Proveedor | Oficina | Publica, revisa pedidos, arma cargas, aprueba devoluciones, registra la salida y la vuelta de la carga del preventista. |
| Caja | Proveedor | Oficina o mostrador, con la caja habilitada de la sucursal: responsable en `TURNO_UNICO`, personal autorizado en `COMPARTIDA` | Factura pedidos, emite NC y devoluciones, registra cobros, entrega lo que se retira en el local, recibe rendiciones, da cambio y resuelve pendientes bajo las reglas comunes del núcleo. |
| Mostrador | Proveedor | POS de la sucursal | Vende como cualquier comercio, solo lo disponible (`STOCK-1`); sus interruptores de stock no tocan los pedidos (`STOCK-3`). |
| Preventista | Proveedor | `/calle` | Visita su cartera, toma pedidos, entrega en el momento lo que lleva en su carga, cobra a rendir y rinde. |
| Repartidor | Proveedor | `/calle` | Marca paradas, cobra a rendir, carga gastos y rinde. |
| Encargado o repositor | Tienda | Mis pedidos | Cuenta lo recibido y asocia los artículos. |
| Cajero de la tienda | Tienda | Mis pedidos, con su caja abierta | Confirma la recepción (crea la compra y el pago) y registra pagos y NC de proveedor. |
| Superadmin | PuntoX | Panel | Da de alta comercios y verifica proveedores. |

---

## 4. El flujo completo

### 4.1 Estados del pedido

| Estado | Qué significa | Stock del depósito | Plata |
|---|---|---|---|
| `EN_REVISION` | Tiene un motivo de revisión (`CTA-8`); el proveedor lo acepta o lo rechaza. | Sin reserva. | — |
| `PENDIENTE` | Listo para facturar. | Reservado lo que alcanzó; el resto, "a reponer". | — |
| `RECHAZADO` · `CANCELADO` | Lo rechazó el proveedor o lo canceló la tienda. | Se libera la reserva. | — |
| `FACTURADO` | La caja lo facturó y espera la carga, o que el cliente lo retire en el local. | Baja el stock y se libera la reserva (`STOCK-3`). | Según la condición (`CTA-4`). |
| `EN_REPARTO` | Salió en una carga. | — | — |
| `ENTREGADO` | Llegó completo, o se retiró completo en el local (spec 11, D18). | — | Cobro al entregar o deuda; el contra entrega vence ese día. |
| `ENTREGADO_PARCIAL` | Llegó una parte. | La NC o la devolución devuelve lo no entregado; lo roto se da de baja. | Igual que entregado, sobre lo que llegó. |
| `NO_ENTREGADO` | No se pudo entregar: vuelve a "Para entregar" o se anula. | — | El contra entrega no vence mientras no se entregue. |
| `ANULADO` | Se acreditó entero con NC o devolución. | Vuelve todo al depósito. | Se cancela la deuda o queda saldo a favor. |

**Autoventa** (spec 22): el pedido nace entregado en la calle desde la carga, con origen `AUTOVENTA`, y sigue igual que un entregado en la calle.

**Entregado en la calle:** el preventista entregó en el momento un pedido `PENDIENTE` (spec 19). El pedido sigue `PENDIENTE`, con la marca "Entregado", hasta que la caja lo factura; entonces pasa directo a `ENTREGADO`.

#### Transiciones: la tabla única

**Decisión del usuario (06/12/2026).** Son las únicas transiciones válidas del pedido. En código, `TRANSICIONES` y `transicionarPedido()` de la spec 8 (D18); cualquier otra responde 409 con el estado actual (`SIS-5`).

| # | Desde | Acción | Hacia | Quién | Condición | Spec |
|---|---|---|---|---|---|---|
| T1 | — | `ENVIAR` | `EN_REVISION` | Tienda o preventista | Con un motivo de revisión (`CTA-8`). | 8, 19 |
| T2 | — | `ENVIAR` · `CREAR_INTERNO` | `PENDIENTE` | Tienda, preventista o administración | Sin motivo de revisión; el interno avisa antes de guardar. | 8, 19 |
| T3 | — | `AUTOVENTA` | `PENDIENTE`, entregado en la calle | Vendedor de la calle | Cumple `CALLE-9`; nunca en revisión. | 22 |
| T4 | — | `ENVIAR_A_ENTREGAS` | `FACTURADO` | Caja | Una factura del POS que sale en el reparto (spec 11, D13). | 11 |
| T5 | `EN_REVISION` | `ACEPTAR` | `PENDIENTE` | Proveedor | Reserva lo disponible. Si está **entregado en la calle** (spec 24, D18), no reserva: la mercadería ya salió de la carga; queda `PENDIENTE`, entregado en la calle, y sigue por T9 (1.4.0). | 8, 24 |
| T6 | `EN_REVISION` · `PENDIENTE` | `RECHAZAR` | `RECHAZADO` | Proveedor | Con motivo; no si está entregado en la calle. | 8 |
| T7 | `EN_REVISION` · `PENDIENTE` | `CANCELAR` | `CANCELADO` | Tienda | No si está entregado en la calle. | 8 |
| T8 | `PENDIENTE`, `EN_REVISION` | `FACTURAR` | `FACTURADO` | Caja | Sin entrega en la calle. Desde `EN_REVISION` cuenta como aceptado (1.6.2). | 9 |
| T9 | `PENDIENTE`, entregado en la calle | `FACTURAR` | `ENTREGADO` | Caja | Con los artículos, las cantidades y los precios de lo entregado, sin cambios (1.6.4); en cuenta corriente, y aplica los recibos a rendir. | 9, 19, 22 |
| T10 | `PENDIENTE`, entregado en la calle | `DESHACER_ENTREGA` | `PENDIENTE` sin la marca (pedido del preventista) o `CANCELADO` (autoventa) | Administración | Sin facturar y con la carga abierta. | 19, 22 |
| T11 | `FACTURADO` · `NO_ENTREGADO` | `ARMAR_CARGA` | `EN_REPARTO` | Administración | Forma de entrega reparto (`R13` de la spec 11). | 11 |
| T12 | `EN_REPARTO` | `QUITAR_DE_CARGA` | El estado anterior (`FACTURADO` o `NO_ENTREGADO`) | Administración | Con la carga armada, antes de "Salió". | 11 |
| T13 | `EN_REPARTO` | `ENTREGAR` | `ENTREGADO` | Repartidor o administración | — | 11, 20 |
| T13b | `ENTREGADO` · `NO_ENTREGADO` | `DESHACER_ENTREGA` | `EN_REPARTO` | Administración | Solo con la carga `EN_CURSO` y si la parada no generó NC, devolución, cobro, baja ni pendiente (spec 11, D21). | 11 |
| T14 | `EN_REPARTO` | `ENTREGAR_PARCIAL` | `ENTREGADO_PARCIAL` | Repartidor o administración | Con motivo; NC o devolución por la diferencia. | 11, 20 |
| T15 | `EN_REPARTO` | `NO_ENTREGAR` | `NO_ENTREGADO` | Repartidor o administración | No si la tienda ya confirmó la recepción. | 11, 20 |
| T16 | `FACTURADO` · `NO_ENTREGADO` | `ENTREGAR_EN_LOCAL` | `ENTREGADO` · `ENTREGADO_PARCIAL` | Con `entregas:set` | Fuera de una carga (spec 11, D18). | 11 |
| T17 | `FACTURADO` · `NO_ENTREGADO` | `ANULAR` | `ANULADO` | Caja | NC o devolución por el total. | 11 |
| T18 | `ENTREGADO` · `ENTREGADO_PARCIAL` · `RECHAZADO` · `CANCELADO` · `ANULADO` | — | — | — | **Estados finales.** Después de entregado, lo que se corrige va por NC o devolución (spec 13) y no cambia el estado. | — |
| T19 | `FACTURADO` | `ENTREGAR_SIN_SENAL` | `ENTREGADO` · `ENTREGADO_PARCIAL` | Preventista o vendedor de la calle, al sincronizar | **1.4.0.** Entrega sin señal de un pedido facturado que no salió en una carga (spec 24, D18): sale de su carga, fija el vencimiento del contra entrega (`CTA-4`) y el cobro se aplica a la factura. El stock no se toca: bajó al facturar. Con menos de lo facturado, parcial con NC por emitir, como T14 (spec 24, Q11). | 24 |

**Hechos sin cambio de estado** (`registrarEventoPedido()`, spec 8, D19): entregado en la calle, agregar renglones, cambiar la forma de entrega, fecha de entrega calculada o cambiada, reserva vencida, volver a reservar, aviso de la factura, cobro registrado, NC por emitir y emitida, papeles entregados y recepción confirmada por la tienda. Cada uno queda en el historial.

**Tres estados, no uno** (spec 8, D20): el estado del pedido sigue la mercadería. El **pago** se lee de la factura (sin factura, pendiente, pago parcial, pagada, vencida) y la **plata de la calle**, de la rendición (a rendir o rendida). La pantalla los muestra juntos: "Entregado · Pagada · Rendido".

**Historial:** cada transición y cada hecho queda en `PedidoB2BEvento` y se ve como línea de tiempo: el proveedor ve todo; la tienda, lo que le corresponde y sin nombres de empleados.

### 4.2 Paso a paso

| # | Paso | Quién | Comprobante | Stock | Caja | Cuenta corriente | Tienda |
|---|---|---|---|---|---|---|---|
| 1 | Pedido | Tienda, preventista o administración | — | Reserva (`STOCK-2`), salvo en revisión | — | Se evalúan los motivos de revisión (`CTA-8`) | Ve "Pendiente" o "En revisión" |
| 2 | Factura | Caja, con la sucursal activa en el depósito | Factura A, B o C, presupuesto o remito | Baja el stock y libera la reserva | Entra lo cobrado (anticipado); el resto, a cuenta corriente | Deuda con su vencimiento (`CTA-4`) | Aviso con el día de entrega y el link (`COMP-3`) |
| 3 | Carga o retiro | Administración (carga); el cliente pasa por el depósito (retiro) | Hoja de carga | — | — | — | "En reparto" o "Para retirar" |
| 4 | Entrega y cobro | Repartidor, o la caja si se retira en el local | NC o devolución si hay parcial; recibo si cobra | Lo no entregado vuelve; lo roto se da de baja | Cobro a rendir (calle) o en la caja (oficina) | Cobro aplicado a la factura; el contra entrega vence ese día | "Entregado" o "Entregado parcial" |
| 5 | Rendición | Repartidor o preventista, y la caja | — | — | Entra la plata de la calle (`CAJA-7`) | — | — |
| 6 | Recepción | Tienda: cuenta y confirma | Compra y NC de proveedor | Entra lo recibido × factor en su sucursal | Pago de la compra con su caja | Deuda con el proveedor | Precios de venta nuevos |
| 7 | Devolución | La tienda pide, el proveedor aprueba y retira | NC o devolución por cada comprobante de origen | Vuelve o se da de baja | — | Baja la deuda o deja saldo a favor (`CTA-9`) | "Registrar nota de crédito" |

### 4.3 El camino de la mercadería

**Disponible = Stock − Reservado − En calle**, por artículo, en el depósito de pedidos (`STOCK-1`).

| Evento | Stock | Reservado | En calle |
|---|---|---|---|
| Se envía o se acepta un pedido | — | + lo que alcanza | — |
| Se rechaza, se cancela o vence la reserva | — | − lo del pedido | — |
| Se factura el pedido | − lo facturado | − lo del pedido | — |
| Sale la carga del preventista | — | — | + lo que lleva |
| Entrega en el momento | — | pasa a ser lo entregado (reemplaza la reserva que el pedido tenía en el depósito) | − lo entregado |
| Se deshace una entrega en el momento | — | se vuelve a reservar lo disponible | + lo entregado |
| Vuelve la carga | − el faltante (baja) | — | − lo que vuelve y el faltante |
| NC o devolución de lo no entregado | + (si el comprobante lo había descontado) | — | — |
| Baja por rotura o vencido | − | — | — |
| Transferencia enviada o recibida (spec 21) | − en el origen, + en el destino | — | — |

Ejemplo: Juan sale con 20 cajas de gaseosa (en calle: 20) y entrega 2 en el momento, de un pedido que tenía 2 reservadas. Después de la entrega: reservado 2 (lo entregado) y en calle 18. Al facturar: stock −2 y reservado 0. A la vuelta trae 17: en calle 0, y la caja que falta sale por una baja "Faltante en calle" a nombre de Juan.

### 4.4 El camino de la plata

| Evento | Comprobante | Caja | Cuenta corriente del cliente |
|---|---|---|---|
| Factura a cuenta corriente o contra entrega | Factura (cuenta corriente) | Entrada a cuenta corriente | Debe, con su vencimiento (`CTA-4`) |
| Factura anticipada | Factura (efectivo, transferencia…) | Entrada del medio | — |
| Cobro en la oficina | Recibo (tipo 7) | Entrada en la caja de la sucursal (`CAJA-3`) | Haber, aplicado a la factura elegida |
| Cobro en la calle | Recibo (tipo 7) a rendir | Nada hasta la rendición | Haber al instante |
| Cobro al entregar en el momento | Recibo a rendir que espera la factura del pedido | Nada hasta la rendición | Haber reservado para esa factura (`CTA-3`) |
| Rendición recibida | — | Entran los cobros y los gastos, con el faltante o el sobrante | — |
| NC o devolución | NC (de una factura) o devolución (de un presupuesto o remito) | Salida solo si se devuelve plata | Haber aplicado a su comprobante (`CTA-3`) |
| Recepción en la tienda | Compra y NC de proveedor (en la tienda) | Salida de lo que pagó, de su caja | Deuda con el proveedor, en su cuenta |

---

## 5. Reglas transversales

### 5.1 Caja

Las reglas `CAJA-1` a `CAJA-8` siguientes son las reglas transversales vigentes. Las modalidades, cierre, supervisión, arqueo, pendientes, clasificación financiera e integridad detalladas en [SPEC-CAJA-001 v2](caja-compartida/spec.md) aplican al núcleo general; `POR_USUARIO` y sus consolidados son de [SPEC-CAJA-002](caja-por-usuario/spec.md). No hay una regla de precedencia entre anexos y tabla: ante inconsistencia documental se corrige la fila o spec correspondiente antes de su aprobación.

| Código | Regla | Spec dueña |
|---|---|---|
| `CAJA-1` | En etapas `TURNO_UNICO`/`COMPARTIDA`, una caja abierta por sucursal; en `POR_USUARIO` (spec 27), una caja propia abierta por usuario y puede haber varias por sucursal. La rendición de calle conserva su cajero de turno (`CAJA-7`); la calle cobra a rendir. | 20, 26, 27 |
| `CAJA-2` | Toda operación que mueve plata, también a cuenta corriente, necesita una caja abierta (R8 de la spec 1). | 1 |
| `CAJA-3` | La caja de una operación es la caja autorizada de la sucursal de operación: responsable en `TURNO_UNICO`, compartida autorizada en `COMPARTIDA`, propia del usuario actuante en `POR_USUARIO`. Nunca usar una caja de otra sucursal; si ya tiene caja propia abierta allí, informar dónde está. | 1, 26, 27 |
| `CAJA-4` | Un usuario puede tener como máximo **una caja propia abierta por sucursal**; puede tener cajas abiertas en distintas sucursales a la vez (decisión de Albano, 10/12/2026). La regla de apertura se serializa. No limita a otros usuarios a abrir su propia caja en esa misma sucursal. | 1, 27 |
| `CAJA-5` | La sucursal de una operación es la del encabezado `x-sucursal-id`, o la por defecto del usuario si no viene, en ventas, compras, cobros de cuenta corriente, pagos a proveedores, gastos, NC, ND y devoluciones. | 1 (D8), 25 |
| `CAJA-6` | Quien no puede usar una caja abierta en esa sucursal **no carga datos falsos**: lo que necesita caja queda **pendiente para la caja** en Caja › Cobros ("NC por emitir", "Cobro por registrar"), y lo confirma quien tiene la caja. | 11 (la usa la 20) |
| `CAJA-7` | La plata de la calle entra en la caja del local una sola vez, al **recibir la rendición**, con el usuario de la calle en cada movimiento. La rendición la recibe solo el **cajero de turno**, quien abrió la caja de la sucursal, también con la caja compartida; con caja por usuario, cualquier cajero con su propia caja abierta en el depósito (29/12/2026). **Sin caja abierta no se rinde**: la plata sigue a rendir y la calle sigue tomando pedidos, entregando y cobrando (decisión del usuario, 06/12/2026). | 20 |
| `CAJA-8` | Cada movimiento y cada gasto de la caja guardan **quién lo hizo**, no quién la abrió. Con la caja compartida, la caja se cierra una vez y con un solo arqueo: la diferencia es de la caja. | 26 |

### 5.2 Stock

| Código | Regla | Spec dueña |
|---|---|---|
| `STOCK-1` | **Disponible = Stock − Reservado − En calle**, por artículo y sucursal. El POS, el Marketplace, los pedidos y las transferencias usan solo lo disponible. | 8 (reservado), 19 (en calle) |
| `STOCK-2` | El pedido reserva al enviarse o al aceptarse, con actualización condicional; lo que no alcanza queda "a reponer". | 8 |
| `STOCK-3` | La mercadería de un pedido baja el stock **una sola vez, al facturar**, en el depósito del pedido, con **cualquier comprobante** (factura, presupuesto o remito) y **sin importar** los interruptores "descuenta stock" de la configuración, que siguen valiendo para el mostrador. La misma transacción libera la reserva. | 9 (con `descuentaStock` de `crearVenta()`, spec 1) |
| `STOCK-4` | Todo lo de un pedido se hace **en su depósito**: factura, NC, devolución, baja y cobro, con la sucursal activa en el depósito (como D1 de la spec 9). | 9, 11, 13 |
| `STOCK-5` | Una NC o una devolución **devuelve stock solo si el comprobante que corrige lo descontó**, a la sucursal donde vuelve la mercadería (en un pedido, su depósito). | 25 |
| `STOCK-6` | Lo que vuelve roto o vencido entra por la NC y sale por una baja con motivo, en el mismo paso; con faltante o rechazo, vuelve al depósito. Las bajas se registran con `registrarBaja()`, una función del núcleo que hoy no existe (solo está la tabla `BajaArticulo`): la crea la spec 11 y la usan la 13 y la 19. | 11 (Q3 y `registrarBaja()`), 13 |
| `STOCK-7` | La tarea de reservas **no libera** la reserva de un pedido entregado en la calle que todavía no se facturó: lo muestra como "Entregado sin facturar hace N días". | 9 |
| `STOCK-8` | **Carga del preventista:** la administración registra la salida, que lleva solo lo disponible y lo saca del disponible (no del stock); al entregar en el momento, lo entregado pasa de la carga a la reserva del pedido, que reemplaza a la que tenía en el depósito; a la vuelta, lo que vuelve se libera y lo que falta sale por una baja "Faltante en calle" a nombre del preventista. Una carga abierta por preventista. Los pedidos que toma cuentan también lo que le queda en ella (1.6.4). | 19 (D16, D17) |
| `STOCK-9` | Un pedido entregado en el momento no queda "a reponer" por lo que se entregó: lo entregado sale de la carga. | 19, 24 |
| `STOCK-10` | Editar el stock a mano por debajo de lo reservado más lo en calle avisa y pide confirmación; los pedidos conservan su reserva y la caja ve el faltante al facturar. Las bajas de los flujos no preguntan. | 8 (D15) |
| `STOCK-11` | Un artículo que no descuenta stock (`DescuentaStock = false`) se puede publicar: no reserva, no muestra stock y siempre figura "Disponible". | 7, 8 |
| `STOCK-12` | El depósito de pedidos no se puede cambiar mientras tenga pedidos abiertos o cargas de preventista abiertas, y la sucursal que es el depósito no se puede desactivar. | 8 (D16; cierra la R6 de la spec 2) |
| `STOCK-13` | Una transferencia envía solo lo disponible (`STOCK-1`) y nunca deja stock negativo. | 21 |

### 5.3 Cuenta corriente

| Código | Regla | Spec dueña |
|---|---|---|
| `CTA-1` | Un solo cálculo de saldo, vencido y estado de pago (`src/lib/cuentaCorriente/`) para todas las pantallas, el POS, el resumen diario, los pedidos y la tienda. | 3 |
| `CTA-2` | La **cuenta corriente activa** (`ActivarCtaCte`) habilita **comprar a plazo** (condición `CTA_CTE`). **No** es condición para la deuda contra entrega, los cobros, las NC, las devoluciones ni el saldo a favor de un cliente identificado. El Consumidor Final genérico nunca tiene cuenta corriente. | 3 |
| `CTA-3` | **Imputación**, en este orden: (1) cada cobro con factura elegida, a esa factura; (2) cada NC o devolución, a su comprobante de origen; (3) los cobros que **esperan la factura** de un pedido no se imputan hasta que el pedido se factura, y entonces van a esa factura; (4) lo que sobra de todo eso, del comprobante más viejo al más nuevo. | 3 |
| `CTA-4` | **Vencimiento por condición:** `CTA_CTE`, el plazo del cliente; `CONTRA_ENTREGA`, **sin vencimiento hasta la entrega y vence el día en que se entrega** (hora Argentina); `ANTICIPADO`, se cobra al facturar. | 3 (opciones de `crearVenta()`), 9, 11, 19 |
| `CTA-5` | Lo que queda sin pagar de un pedido ya entregado vence el día de la entrega, salvo con condición `CTA_CTE`, que usa el plazo del cliente. | 9, 11, 19 |
| `CTA-6` | El estado de pago (Pagada, Pago parcial, Pendiente) se calcula, no se guarda. | 3 |
| `CTA-7` | En la entrega, lo aplicado a la factura no supera su pendiente (en la entrega en el momento, lo vinculado al pedido no supera el monto a cobrar); si el cliente paga de más (por ejemplo, deuda vieja), es otro cobro sin factura, que sigue `CTA-3`. | 11, 19 |
| `CTA-8` | **Motivos de revisión** de un pedido nuevo: `DEUDA_VENCIDA` (incluye el contra entrega entregado y sin pagar, vencido desde el día siguiente a la entrega), `SUPERA_CREDITO`, `VINCULO_SUSPENDIDO` y `REVISION_MANUAL`. | 8 |
| `CTA-9` | La forma de devolución de una NC o devolución de un pedido es **a cuenta corriente**: baja la deuda o deja saldo a favor. La caja puede elegir devolver la plata. | 11, 13 |

### 5.4 Comprobantes

| Código | Regla | Spec dueña |
|---|---|---|
| `COMP-1` | Un pedido se factura con factura A, B o C (según el cliente), presupuesto o remito, y siempre lo emite la caja: la calle no emite comprobantes fiscales. | 9 |
| `COMP-2` | Para corregir: la factura, con **NC** (fiscal, va a ARCA); el presupuesto o el remito de venta, con **devolución** no fiscal. Las dos acreditan su comprobante de origen por renglones y nunca más de lo que tiene. | 25 |
| `COMP-3` | Una factura que ARCA todavía no autorizó no admite NC: en la entrega, la NC queda **por emitir** hasta que se autorice (`CAJA-6`). Con ARCA habilitado, el aviso a la tienda con el link sale cuando la factura está autorizada. | 9, 11 |
| `COMP-4` | El **remito de entrega** (spec 19) es un tipo de comprobante propio (`REMITO_ENTREGA`), distinto del Remito de venta, que cuenta como venta. Documenta la entrega y no es una venta: no lleva formas de pago, no usa caja, no toca la cuenta corriente, no mueve stock, no admite NC ni devolución y no cuenta en ventas, ganancia, productos más vendidos ni indicadores. | 19 (D14) |
| `COMP-5` | El **recibo** (tipo 7) de un cobro a rendir sale en el momento y se comparte por link. | 20 |
| `COMP-6` | Cada comprobante de un pedido queda vinculado al pedido: factura, NC, devolución, remito de entrega y recibos. | 9, 11, 19, 20 |

### 5.5 Tienda

| Código | Regla | Spec dueña |
|---|---|---|
| `TIENDA-1` | Cada comercio ve solo lo suyo: la tienda nunca ve stock, ventas, costos ni clientes del proveedor (listas cerradas de campos). | 7, 8, 12 |
| `TIENDA-2` | La recepción tiene dos pasos: **contar** (cualquier usuario con permiso de compras: guarda lo recibido y las asociaciones) y **confirmar** (quien puede usar la caja abierta de la sucursal de entrega: crea la compra con `crearCompra()`). | 12 |
| `TIENDA-3` | Se confirma desde `EN_REPARTO`, `ENTREGADO` o `ENTREGADO_PARCIAL` (Q1 de la spec 12). Lo que la tienda confirma le llega al proveedor: la parada muestra "La tienda confirmó 4 de 5" y lo precarga al marcarla. Con la recepción confirmada, la parada ya no se puede marcar "No entregado". | 11, 12 |
| `TIENDA-4` | Una diferencia se informa solo por lo que no cubre una NC o devolución del proveedor: si el proveedor ya emitió la NC del parcial, no hay diferencia por lo mismo. | 12 |
| `TIENDA-5` | El pago de la compra se sugiere con el estado de pago de la factura al confirmar. Si después el proveedor registra un cobro de esa factura, la tienda recibe **"Registrar pago"**; si emite una NC o una devolución, **"Registrar nota de crédito"**. | 12, 13 |
| `TIENDA-6` | El saldo con el proveedor que la tienda ve en el Marketplace es **el del proveedor** ("Según Distribuidora Norte"). La cuenta corriente con el proveedor de la tienda se concilia con los avisos de `TIENDA-5`. | 8, 12 |
| `TIENDA-7` | Un pedido facturado con presupuesto o remito se recibe como compra **sin datos de factura fiscal**, y su devolución, como NC de proveedor no fiscal. | 12 |

### 5.6 Clientes y vínculos

| Código | Regla | Spec dueña |
|---|---|---|
| `VINC-1` | Un vínculo por par de tienda y proveedor. La invitación sale de un cliente con CUIT. | 6 |
| `VINC-2` | "Invitar a ser cliente" desde los seguidores le manda a la tienda la sugerencia **"Pedí ser cliente"**, que abre la solicitud de la spec 6 con sus datos fiscales. | 15 |
| `VINC-3` | Con el vínculo suspendido, los pedidos nuevos van a revisión; bloqueado o cancelado, no se puede pedir. **Lo ya facturado sigue su camino**: se entrega, se cobra, y la tienda confirma la recepción y registra pagos y NC. | 6, 8, 12 |

### 5.7 Calle

| Código | Regla | Spec dueña |
|---|---|---|
| `CALLE-1` | La calle toma pedidos, vende por autoventa desde la carga, entrega con remito de entrega y cobra con recibo. No factura ni emite NC. | 19, 20, 22 |
| `CALLE-2` | **Todo lo que se cobra en la calle es un cobro a rendir**: el recibo sale en el momento y la plata entra en la caja al recibir la rendición. Lo cobrado al entregar en el momento queda vinculado al pedido y **espera su factura** (`CTA-3`). | 20 (la usa la 19) |
| `CALLE-3` | El monto a cobrar de un pedido en la calle incluye las percepciones estimadas (spec 4); si la factura da distinto, la diferencia queda en la cuenta corriente. | 19, 20 |
| `CALLE-4` | Se entrega en el momento o se vende por autoventa solo lo que hay en la carga del usuario (`STOCK-8`); los artículos que no descuentan stock no la necesitan (`STOCK-11`). Un pedido anticipado se entrega en el momento solo si se cobra el total (1.6.4). | 19, 22 |
| `CALLE-5` | Una parada, una entrega o un cobro se registra una sola vez: actualización condicional y gana el primero, y cada envío desde `/calle` lleva una clave que no se aplica dos veces. El segundo recibe "Ya estaba marcada", o va a "Para revisar" si se hizo sin señal. | 11, 19, 20, 24 |
| `CALLE-6` | En la rendición se confirma cada medio: el efectivo, con faltante o sobrante; cada cheque, recibido o **"no entregado"** (faltante a nombre de quien cobró, y la deuda del cliente sigue pagada); cada transferencia, acreditada o **"no acreditada"** (se anula el recibo y la deuda vuelve). | 20 |
| `CALLE-7` | Sin señal, las operaciones se aplican al volver la señal con las reglas del servidor en ese momento. No se puede cerrar sesión con cobros, gastos, entregas o paradas sin enviar. Una entrega que llega con la carga ya cerrada se aplica contra su faltante. | 24 |
| `CALLE-8` | El preventista y el repartidor tienen asignado el depósito de pedidos (`UsuarioSucursal`), porque todo lo de la calle pasa ahí: la pantalla de preventistas lo muestra y lo asigna, y `/calle` no deja trabajar sin él. | 18 (D13) |
| `CALLE-9` | **Autoventa** (decisiones del usuario, 06/12/2026): se vende a cualquier cliente activo del comercio o a un **alta rápida**, que la administración revisa. **Cuenta corriente** solo a un cliente con la cuenta activa, sin deuda vencida fuera de la tolerancia, con crédito para el total y el vínculo sin suspender; si no (o si el alta no se revisó), **solo al contado**, cobrando el total con cobro a rendir. Una autoventa **nunca queda en revisión** y **no necesita caja**: la factura la emite la caja después. | 22 |

### 5.8 Fiscal

| Código | Regla | Spec dueña |
|---|---|---|
| `FISC-1` | Las percepciones son opcionales y van solo en facturas a clientes con CUIT, nunca al Consumidor Final. Presupuesto, remito y devolución no llevan percepciones. | 4 |
| `FISC-2` | Las percepciones sufridas no van al costo. | 5 |
| `FISC-3` | **Por ahora no se usan percepciones** (decisión del usuario, 06/12/2026): las specs 9, 12, 19 y 20 se implementan **sin percepciones** y las specs 4 y 5 quedan para más adelante, cuando el usuario lo decida y valide el contador (V1 a V10 de la spec 4, V1 a V4 de la 5). | este mapa |

### 5.9 Sistema

| Código | Regla | Spec dueña |
|---|---|---|
| `SIS-1` | Días y meses en hora Argentina (`rangoFechas.ts`). | todas |
| `SIS-2` | Tareas programadas idempotentes, una vez por día, con la lógica en `src/lib` y la ruta fina. Hoy hay 3 (sesiones, resumen diario, suscripciones); el portal suma reservas, precios programados, recepciones pendientes y comunicados: 7 de las 100 que permite Vercel Hobby. | 9, 12, 15, 17 |
| `SIS-3` | Cada parada, cada operación de la calle y cada acreditación van en su transacción; la factura se bloquea (`FOR UPDATE`) al acreditarla o al cobrar contra ella. | 11, 20, 24, 25 |
| `SIS-5` | **El estado del pedido cambia solo con `transicionarPedido()`**, según la tabla única de §4.1, con una actualización condicional; cada cambio y cada hecho importante queda en el historial `PedidoB2BEvento`, que no se edita ni se borra. El pago y la plata de la calle no son estados del pedido. | 8 (D18 a D20) |
| `SIS-4` | El núcleo no conoce al portal: no importa `src/lib/marketplace/*` ni pregunta por el tipo de comercio. El portal usa ganchos (`alConfirmar`) y funciones del núcleo (`fijarVencimientoPago()`, cobros que esperan su factura). | 1 y todas |

---

## 6. Casos

### 6.1 Pedido y revisión

| Caso | Qué pasa | Specs |
|---|---|---|
| Cliente con deuda vencida, también un contra entrega que no pagó al recibir | `EN_REVISION` con `DEUDA_VENCIDA` ("Debe $85.000 vencidos hace 12 días") si los días de atraso superan la tolerancia (0 por defecto). Sin reserva hasta que el proveedor lo acepte. | 3, 8 |
| Pedido a cuenta corriente que supera el crédito | `EN_REVISION` con `SUPERA_CREDITO`, solo si el cliente tiene límite. | 8 |
| No alcanza el stock | Reserva lo disponible; el resto queda "a reponer" y se ve al facturar. | 8 |
| Vence la reserva | La tarea de las 6:00 la libera y avisa; "Volver a reservar" toma lo que haya. Nunca libera un pedido entregado en la calle (`STOCK-7`). | 9 |
| Vínculo suspendido, bloqueado o cancelado | Suspendido: pedidos nuevos en revisión. Bloqueado o cancelado: no puede pedir. Lo facturado sigue (`VINC-3`). | 6, 8 |
| Alguien edita el stock por debajo de lo reservado | Aviso con confirmación; los pedidos conservan su reserva y la caja ve el faltante al facturar (`STOCK-10`). | 8 |

### 6.2 Facturación

| Caso | Qué pasa | Specs |
|---|---|---|
| Cliente con plazo, a cuenta corriente | Factura con vencimiento a la fecha más el plazo. | 3, 9 |
| Contra entrega | Factura a cuenta corriente **sin vencimiento**; vence el día que se entrega. Vale aunque el cliente no tenga la cuenta corriente activa (`CTA-2`). | 3, 9, 11 |
| Anticipado | Se cobra al facturar, en la caja. | 9 |
| Con presupuesto o remito | Descuenta stock igual que la factura (`STOCK-3`), sin percepciones; se corrige con devolución no fiscal. | 9, 25 |
| "La factura descuenta stock" apagado en la configuración | No afecta a los pedidos (`STOCK-3`). | 9 |
| El usuario tiene la caja abierta en otra sucursal | No usa esa caja (`CAJA-3`): en esta sucursal no tiene caja abierta, así que puede abrir una acá (`CAJA-4` por sucursal, 1.6.0) o cambiar a la otra sucursal. | 1, 9 |
| La sucursal activa no es el depósito | El POS no deja seguir (D1 de la spec 9). | 9 |
| ARCA rechaza la factura | El pedido queda `FACTURADO` y la factura se corrige como hoy; no admite NC hasta que se autorice, y la tienda recibe el aviso cuando está autorizada (`COMP-3`). | 9, 11 |
| Hay que anular la factura de un pedido | No se anula: se acredita entera con NC o devolución, el pedido pasa a `ANULADO` y la mercadería vuelve al depósito. | 11, 25 |

### 6.3 Entrega y cobro

| Caso | Qué pasa | Specs |
|---|---|---|
| Entregado y pagado en la puerta | Cobro aplicado a la factura: en la caja si lo registra la oficina, a rendir si lo marca el repartidor. La factura queda Pagada. | 11, 20 |
| Entregado y sin pagar | Queda en la cuenta corriente; el contra entrega vence ese día (`CTA-4`). | 3, 11 |
| Paga más que la factura | Lo aplicado a la factura no supera su pendiente; el resto es otro cobro sin factura (`CTA-7`). | 3, 11 |
| Entregado parcial con rotura | NC (o devolución) por la diferencia, en el depósito; baja la deuda de esa misma factura (`CTA-3`); la baja por rotura va en el mismo paso; se cobra lo entregado. | 11, 25 |
| Parcial marcado por alguien sin caja | La NC queda por emitir y el cobro por registrar en Caja › Cobros (`CAJA-6`). | 11, 20 |
| Parcial de una factura sin autorizar en ARCA | La NC queda por emitir hasta que se autorice (`COMP-3`). | 11 |
| No entregado | Vuelve a "Para entregar" y el contra entrega sigue sin vencer; o se anula con NC o devolución total. | 11 |
| El teléfono y la oficina marcan la misma parada | Gana la primera; la segunda recibe "Ya estaba marcada" (`CALLE-5`). | 11, 20 |
| La tienda ya confirmó la recepción | La parada se precarga con lo que contó la tienda y no se puede marcar "No entregado" (`TIENDA-3`). | 11, 12 |
| El cliente pasa a retirar su pedido | "Entregar en el local": sin carga y con las reglas de una parada. El cobro entra en la caja del depósito como un cobro en la oficina y el contra entrega vence ese día. | 8, 10, 11 |
| Entrega en el local alguien sin la caja | El pedido queda entregado; el cobro o la NC quedan pendientes para la caja (`CAJA-6`). | 11 |
| Un pedido para retirar se quiere mandar con el reparto | El proveedor lo cambia a reparto y entra en "Para entregar". | 8, 11 |
| Una tienda compra en el mostrador y quiere la compra en su PuntoX | Factura en el POS, "Enviar a entregas" y "Entregar en el local": a la tienda le llega la recepción. | 11 |

### 6.4 Calle

| Caso | Qué pasa | Specs |
|---|---|---|
| Entregar en el momento | Solo con lo de su carga (`CALLE-4`); lo entregado pasa a la reserva del pedido (`STOCK-8`); remito de entrega, que no es venta (`COMP-4`); cobro a rendir que espera la factura (`CALLE-2`); el pedido va a "Pedidos para facturar" con la marca "Entregado". | 19, 20 |
| La caja factura un pedido entregado en la calle | Con las cantidades entregadas y a cuenta corriente; los recibos del pedido se aplican a la factura. Lo no cobrado vence el día de la entrega, salvo con condición `CTA_CTE` (`CTA-5`). | 9, 19, 20 |
| Nadie factura un pedido entregado | La reserva no vence; "Entregado sin facturar hace N días" en Caja › Cobros y en el panel (`STOCK-7`). | 9 |
| El preventista vuelve con mercadería | La vuelta libera lo que trae; lo que falta sale por una baja "Faltante en calle" a su nombre, con su costo en el panel. | 19 |
| Vuelve más mercadería de la esperada | Aviso. Si una entrega no se hizo, se deshace antes de cerrar la vuelta, o se corrige con NC o devolución si ya se facturó (`STOCK-5`). | 19 |
| Una entrega en el momento se marcó por error | La administración la deshace mientras el pedido no esté facturado y la carga siga abierta: vuelve a la carga, se anula el remito y el pedido vuelve a reservar. Después, NC o devolución. | 19 |
| La tienda quiere cancelar un pedido ya entregado en el momento | No se puede: se factura o se deshace la entrega. | 19 |
| Cobra de más al entregar en el momento | Lo vinculado al pedido llega hasta el monto a cobrar; el resto es otro cobro a rendir, que va a lo más viejo (`CTA-7`). | 19, 20 |
| Cobro de deuda en la ficha | Cobro a rendir aplicado a la factura elegida; recibo por WhatsApp. | 20 |
| Falta efectivo en la rendición | Se registra la salida "Faltante de rendición (Pedro)". | 20 |
| Un cheque no llega | "Cheque no entregado": faltante a nombre de quien cobró; la deuda del cliente sigue pagada (`CALLE-6`). | 20 |
| Una transferencia no se acredita | "Transferencia no acreditada": se anula el recibo, la deuda vuelve y se avisa (`CALLE-6`). | 20 |
| Sin señal | Las operaciones esperan en el teléfono y se aplican al volver la señal con las reglas del servidor; lo entregado en el momento no queda "a reponer" (`STOCK-9`). | 24 |
| Cerrar sesión con cobros, gastos, entregas o paradas sin enviar | No se puede: primero hay que enviarlos. Con visitas o pedidos sin enviar, avisa (`CALLE-7`). | 24 |
| Una entrega sin señal llega con la carga ya cerrada | Se aplica contra el faltante: la baja baja y el stock vuelve (`CALLE-7`). | 24 |
| Un cobro a rendir se cargó por error | El cajero de turno lo anula antes de recibir la rendición y la deuda vuelve. | 20 |
| Doble toque o reintento | La clave del envío evita registrarlo dos veces (`CALLE-5`). | 20, 24 |

### 6.5 Tienda

| Caso | Qué pasa | Specs |
|---|---|---|
| Confirma antes de que el proveedor registre el cobro | Se sugiere cuenta corriente; cuando el proveedor registra el cobro, la tienda recibe "Registrar pago" (`TIENDA-5`). | 12 |
| Recibe menos de lo facturado y el proveedor no marcó la parada | La parada se precarga con lo que contó la tienda y la NC del parcial cubre la diferencia; no hay una diferencia aparte (`TIENDA-3`, `TIENDA-4`). | 11, 12 |
| Recibe menos y el proveedor ya emitió la NC | Solo informa diferencias por lo que esa NC no cubre. | 12 |
| Quien recibe no tiene la caja | Cuenta y guarda; confirma quien tiene la caja (`TIENDA-2`). | 12 |
| Pedido facturado con presupuesto o remito | Compra sin datos de factura fiscal; la devolución entra como NC de proveedor no fiscal (`TIENDA-7`). | 12, 25 |
| Se bloquea o cancela el vínculo con un pedido en camino | Igual confirma la recepción y registra pagos y NC (`VINC-3`). | 6, 12 |

### 6.6 Devoluciones

| Caso | Qué pasa | Specs |
|---|---|---|
| Devolución de una factura pagada | NC a cuenta corriente: queda saldo a favor; la caja puede devolver la plata (`CTA-9`). | 13 |
| Devolución de una factura con deuda | La NC baja la deuda de esa factura (`CTA-3`). | 3, 13 |
| Devolución de algo facturado con presupuesto o remito | Devolución no fiscal (`COMP-2`). | 13, 25 |
| El renglón de la factura más reciente ya está acreditado | Se asigna la factura anterior del mismo artículo que todavía tenga algo para acreditar. | 13 |
| Cambio | Mercadería por mercadería, sin comprobantes. | 13 |

### 6.7 Configuración y datos

| Caso | Qué pasa | Specs |
|---|---|---|
| Cambiar o desactivar el depósito de pedidos | Bloqueado con pedidos sin facturar o sin entregar, o cargas abiertas, en ese depósito (`STOCK-12`). | 2, 8 |
| Artículo que no descuenta stock | Se publica sin stock visible, sin reserva y siempre "Disponible" (`STOCK-11`). | 7, 8 |
| Transferencia con reservas o carga en la calle | Solo se envía lo disponible (`STOCK-13`). | 21 |
| Termina una promoción o se aplica un precio programado | El pedido ya enviado conserva su precio. | 16, 17 |
| Precio programado sobre el costo | Se aplica igual aunque una compra o recepción haya cambiado el costo en el medio (D7 de la spec 17); el historial lo marca. | 17 |

### 6.8 Caja y mostrador

| Caso | Qué pasa | Specs |
|---|---|---|
| El local y el depósito de pedidos son la misma sucursal | Comparten el disponible (`STOCK-1`): el mostrador no vende lo reservado ni lo que está en la calle. Comparten la caja (`CAJA-1`). | 8, 19, 26 |
| Varias personas tienen que cobrar a la vez | En `COMPARTIDA`, usuarios asignados y autorizados con `caja:set` operan la sesión de la sucursal; cada movimiento conserva su actor (`CAJA-8`), salvo rendiciones (`CAJA-7`). En `TURNO_UNICO`, opera el responsable; las demás operaciones siguen los flujos diferidos aprobados. | 26 |
| Quien abrió la caja sale a almorzar | En `COMPARTIDA`, la caja sigue operando bajo permisos comunes; las rendiciones esperan al cajero de turno (`CAJA-7`). En `TURNO_UNICO`, la caja conserva la responsabilidad del usuario que la abrió, con cierre excepcional sólo por supervisión autorizada. | 26 |
| No hay caja abierta | No se rinde: la plata sigue a rendir en cada usuario de la calle. Siguen entrando pedidos por el Marketplace, el preventista y la autoventa, y la calle sigue entregando y cobrando a rendir. Se factura y se rinde cuando el cajero abre la caja. | 20, 22, 26 |
| La configuración dice que el presupuesto no descuenta stock | Vale para el mostrador; en un pedido descuenta igual (`STOCK-3`). | 9 |
| El local necesita su propio stock y su propia caja | Se lo arma como otra sucursal y se repone con transferencias. | 21 |

### 6.9 Autoventa

| Caso | Qué pasa | Specs |
|---|---|---|
| El repartidor quiere vender además de repartir | Lleva su hoja de carga (pedidos facturados) y una carga de autoventa (mercadería del disponible); vende solo de la carga (`CALLE-4`). | 11, 19, 22 |
| Venta a un cliente con deuda vencida, sin crédito o sin cuenta corriente | Solo al contado, cobrando el total (`CALLE-9`). | 22 |
| Venta a un negocio que no es cliente | Alta rápida con nombre, dirección, localidad y teléfono; solo al contado hasta que la administración lo revise. Un CUIT o DNI repetido no se da de alta. | 22 |
| Autoventa sin caja abierta | Se vende igual: espera en "Pedidos para facturar" y la plata en la rendición (`CAJA-7`). | 22 |
| La caja factura una autoventa | Como un pedido entregado en la calle: cantidades vendidas, recibos aplicados, pasa a entregado y el stock baja una vez (`STOCK-3`). | 9, 22 |
| Una autoventa se cargó por error | La administración la deshace sin facturar y con la carga abierta: el pedido se cancela y la mercadería vuelve a la carga. | 19, 22 |

---

## 7. Pendientes externos

- **Contador:** V1 de la spec 19 (si alcanza el remito X o hace falta remito R con CAI). Las V1 a V10 de la spec 4 y V1 a V4 de la 5 quedan para cuando se retomen las percepciones (`FISC-3`: por ahora no se usan).

---

## 8. Cambios que genera esta revisión

**Registro histórico de cambios:** las filas de esta sección describen versiones pasadas y no son instrucciones vigentes. La modalidad actual se expresa como `TURNO_UNICO`/`COMPARTIDA`/`POR_USUARIO`; el interruptor y la redacción “con la opción prendida” pertenecen a la propuesta histórica. Las reglas vigentes están en §5.1 y en [SPEC-CAJA-001 v2.2.1](caja-compartida/spec.md).

Cada spec de la lista subió de versión con el cambio en su historial. El usuario aprobó todas el 06/12/2026.

| Spec | Versión | Qué cambia |
|---|---|---|
| 1 · [orquestacion-venta-compra](orquestacion-venta-compra/spec.md) | 1.2.0 | `CAJA-3`, `CAJA-4` y `CAJA-5`; `descuentaStock` en `crearVenta()`. |
| 2 · [tenant-proveedor](tenant-proveedor/spec.md) | 1.1.2 | R6 apunta a `STOCK-12`. |
| 3 · [plazo-pago-deuda-vencida](plazo-pago-deuda-vencida/spec.md) | 1.3.0 | `CTA-2`, `CTA-3` y `CTA-4`: opciones de vencimiento en `crearVenta()`, `fijarVencimientoPago()` y cobros que esperan su factura; referencias. |
| 4 · [percepciones-venta](percepciones-venta/spec.md) | 1.2.1 | `FISC-1` y `FISC-3`; la calle usa el cálculo (`CALLE-3`). |
| 6 · [vinculos-comerciales](vinculos-comerciales/spec.md) | 1.2.0 | `VINC-3`. |
| 7 · [publicaciones-proveedor](publicaciones-proveedor/spec.md) | 1.2.0 | `STOCK-11`. |
| 8 · [pedidos-b2b-reserva](pedidos-b2b-reserva/spec.md) | 1.3.0 a 1.6.0 · 1.7.0 (repetir pedido, T19) | `STOCK-1` (con lo en calle), `STOCK-10`, `STOCK-11` y `STOCK-12` (`depositoEnUso()`); `CTA-8`; `VINC-3`; notas de las specs 19 y 20 en cancelar y rechazar. 1.4.0 (1.1.0 del mapa): forma de entrega, reparto o retiro en el local. 1.5.0: origen `AUTOVENTA` (spec 22). 1.6.0: tabla única de estados, historial y `SIS-5`. |
| 9 · [pedidos-b2b-venta](pedidos-b2b-venta/spec.md) | 1.4.0 y 1.5.0 | `STOCK-3`, `STOCK-7`, `CTA-4`, `CTA-5` y `COMP-3`; el pedido entregado en la calle se factura con sus recibos; dependencias. 1.5.0: el aviso de facturado dice el día de entrega; facturar con `transicionarPedido()`. |
| 10 · [fecha-entrega-zonas](fecha-entrega-zonas/spec.md) | 1.2.0 y 1.3.0 | 1.1.0 del mapa: la fecha para retirar en el local (D11). 1.3.0: la fecha va siempre en el aviso y cambia con la carga. |
| 11 · [entregas-hoja-carga](entregas-hoja-carga/spec.md) | 1.3.0 a 1.5.0 | `CAJA-6`, `STOCK-4`, `STOCK-6`, `CTA-4`, `CTA-7`, `CTA-9`, `CALLE-5`, `COMP-3` y `TIENDA-3`: pendientes para la caja (`PendienteCaja`), `registrarBaja()` del núcleo, anular con NC o devolución y la recepción confirmada en la parada; referencias. 1.4.0 (1.1.0 del mapa): entregar en el local. 1.5.0: transiciones de la tabla única y aviso de la fecha de la carga. |
| 12 · [recepcion-tienda](recepcion-tienda/spec.md) | 1.3.0 · 1.4.0 (avisos de costo) | `TIENDA-2` a `TIENDA-7`: contar y confirmar, "Registrar pago" y "Registrar nota de crédito", y la compra sin factura fiscal de un presupuesto o remito; dependencias. |
| 13 · [devoluciones-cambios](devoluciones-cambios/spec.md) | 1.3.0 | `COMP-2`, `CTA-9` y la asignación del comprobante de origen (también presupuesto o remito, por renglón); la NC o la devolución en el depósito, con `crearNotaCredito()` o `crearDevolucion()`. |
| 15 · [seguir-comunicados](seguir-comunicados/spec.md) | 1.2.0 | `VINC-2`. |
| 16 · [promociones-proveedor](promociones-proveedor/spec.md) | 1.1.1 | Referencias. |
| 18 · [preventa-cartera](preventa-cartera/spec.md) | 1.2.0 | `CALLE-8`; panel con cargas y faltantes de mercadería; referencias. |
| 19 · [calle-preventista](calle-preventista/spec.md) | 1.5.0 y 1.6.0 | `STOCK-8`, `STOCK-9`, `CALLE-2`, `CALLE-3`, `CALLE-4`, `CTA-7` y `COMP-4`: carga del preventista (salida y vuelta), cobro a rendir al entregar, remito de entrega con tipo propio (el Remito cuenta como venta), deshacer la entrega e implementación en dos partes (la entrega en el momento, después de la spec 20). 1.6.0: la carga también para la autoventa. |
| 20 · [calle-reparto-caja](calle-reparto-caja/spec.md) | 1.4.0 y 1.5.0 · 1.6.0 (permiso de autoventa) | `CALLE-2`, `CALLE-5` y `CALLE-6`: cobros que esperan la factura del pedido, cada medio en la rendición, anular un cobro a rendir, clave por envío y la NC por emitir con el `PendienteCaja` de la spec 11. 1.5.0: la rendición solo al cajero de turno; sin caja abierta no se rinde (`CAJA-7`). |
| 21 · [transferencias-stock](transferencias-stock/spec.md) | 1.2.0 | `STOCK-13`: no se envía lo que está en la calle, con la fórmula de `disponible.ts`. |
| 22 · [autoventa](autoventa/spec.md) | 1.0.0 (reescrita) · 1.1.0 (tolerancia, vínculo suspendido, sin mínima ni múltiplo) | 1.2.0 del mapa: `CALLE-9`; pedido `AUTOVENTA` desde la carga, alta rápida, solo contado con deuda; factura la caja. |
| 24 · [calle-sin-conexion](calle-sin-conexion/spec.md) | 1.2.0 · 1.3.0 (autoventa sin señal) | `STOCK-9` y `CALLE-7`: la carga sin señal (en revisión, ya facturado, carga cerrada), no cerrar sesión con plata o mercadería sin enviar y la clave de la spec 20. |
| 25 · [devolucion-no-fiscal](devolucion-no-fiscal/spec.md) | 1.0.0 (nueva) | `COMP-2` y `STOCK-5`. |
| 26 · [caja-compartida](caja-compartida/spec.md) | 1.1.0 (histórico); vigente 2.2.1 | Antecedente de `CAJA-3`/`CAJA-8`; el interruptor descrito allí fue sustituido por modalidad efectiva tenant/sucursal. Reglas actuales y cierre se describen en SPEC-CAJA-001 v2.2.1. |
