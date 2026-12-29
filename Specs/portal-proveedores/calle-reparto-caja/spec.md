# 🚚 Especificación Técnica (SDD): Repartidor y cobros a rendir

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-003` |
| **Versión** | `1.7.0` |
| **Estado** | 🟢 **IMPLEMENTADA** el 29/12/2026, salvo los retiros (esperan la spec 13): el usuario aprobó el texto el 06/12/2026 y el [plan](plan.md), con PQ1 a PQ6 y sus correcciones, el 29/12/2026 |
| **Fecha de actualización** | 2026-12-29 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Entregas y cargas, Caja (la del local), Cobros de cuenta corriente, Cheques, Gastos, Notas de Crédito |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 20, etapa 4 · incluye la nota del usuario "Cobro de lo entregado" (cobro desde la calle) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CAJA-1`, `CAJA-7`, `CALLE-2`, `CALLE-6` y `COMP-5`; comparte `CALLE-1`, `CALLE-3`, `CALLE-5` y `COMP-6`; usa `CAJA-6` (spec 11), `CTA-3` (spec 3) y `CALLE-8` (spec 18) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §5.6 (repartidor, cobranza y rendición; la "caja de calle" del borrador se reemplaza por los cobros a rendir), §5.7 (panel: cobros y lo sin rendir), §2.6.5 (`/calle/carga`, rendición en caja), §7.2 (perfil Repartidor) |
| **Depende de** | [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (cargas, paradas, cobro al entregar y pendientes para la caja), [SPEC-CALLE-002](../calle-preventista/spec.md) (vista `/calle`); usa [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (cobro aplicado a una factura y cobros que esperan su factura) y [SPEC-PROV-010](../devoluciones-cambios/spec.md) (retiros) |
| **Habilita** | El trabajo sin señal (spec 24) y la entrega en el momento con cobro (parte 2 de la spec 19, D20) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Borrador con una "caja de calle" por usuario. |
| 1.1.0 | 2026-12-05 | **Reescrita a pedido del usuario: sin otra caja.** La caja sigue siendo **una por sucursal**. Lo cobrado en la calle es un **cobro a rendir**: el recibo sale en el momento (la factura queda pagada) y la plata entra en la caja del local cuando la administración **recibe la rendición**. Lo que la calle registra sin plata (factura, NC) usa la caja abierta del depósito. Decisiones D1 a D13 y preguntas Q1 a Q6 nuevas. |
| 1.2.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (factura y NC desde la calle con la caja del depósito; NC del parcial sin permiso de ventas; el preventista cobra salvo que se apague; faltante como salida a nombre del usuario; foto o firma opcional; cambio registrado). La spec 19 pasa a 1.2.0 por D2. Que varios empleados usen la misma caja abierta de la sucursal queda anotado en el ROADMAP como mejora aparte del núcleo de caja. |
| 1.3.0 | 2026-12-05 | **Decisión del usuario: la calle no emite comprobantes fiscales.** La factura del pedido la emite la caja (spec 19, 1.3.0; spec 9, 1.2.0) y la **NC de una entrega parcial** queda **por emitir** en Caja › Cobros, donde la emite quien tiene la caja abierta. La autoventa (spec 22) se descartó. Cambian D2, D5, D13, el modelo, las rutas, R6, la interfaz, §6, §7, §9, §11, Q1 y Q2. |
| 1.4.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con la decisión del usuario del 05/12/2026 de que **todo lo que se cobra en la calle es un cobro a rendir**. Falta que el usuario apruebe el texto. **Cobros que esperan la factura del pedido** (nueva D14, `CALLE-2`): lo que el preventista cobra al entregar en el momento (spec 19, D18) queda vinculado al pedido (`Comprobante_CuentaCorriente.PedidoB2BId`) y espera su factura (spec 3, D10); si el pedido se cancela o se rechaza sin facturar, deja de esperar. **Cada medio en la rendición** (nueva D15, `CALLE-6`): cheque "no entregado" (faltante de quien cobró; la deuda sigue pagada) y transferencia "no acreditada" (se anula el recibo y la deuda vuelve). **Anular un cobro a rendir** cargado por error, antes de recibir la rendición (nueva D16): hoy no se puede anular un recibo (E7). **Nada dos veces** (nueva D17, `CALLE-5`): actualización condicional en las paradas y una clave por envío (`OperacionCalle`, que la spec 24 amplía). **NC por emitir** (D2): pasa a ser un `PendienteCaja` de la spec 11 (`CAJA-6`), en lugar de `ParadaReparto.NotaCreditoPendiente` y de una ruta propia. En una parada, el monto a cobrar es lo pendiente de la factura (D5, `CALLE-3`). Cambian el objetivo, el estado actual, el alcance, el modelo, las rutas, las reglas, la interfaz, §6, §7, §8, §9, §11 y §12 (nueva 12.2). |
| 1.5.0 | 2026-12-06 | **Decisión del usuario: la rendición se hace siempre al cajero de turno**, quien abrió la caja del depósito, también con la caja compartida (spec 26). Recibir la rendición, dar cambio y anular un cobro a rendir quedan para él (D10, D12, D13, D16). **Sin caja abierta no se rinde** (D11): la plata sigue a rendir y la calle sigue tomando pedidos, entregando y cobrando. Dos escenarios nuevos. Falta que el usuario apruebe el texto. |
| 1.5.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.6.0 | 2026-12-09 | Propuesta desde las [propuestas de evolución v0.4](../../../docs/Propuestas-Bugs/PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md) (DIS-02); falta que el usuario apruebe el texto. **El vendedor de autoventa rinde y registra gastos:** la spec 22 le da cobros a rendir a quien tiene `calle_autoventa`, aunque no sea preventista ni repartidor, pero `/api/calle/gastos` y `/api/calle/rendicion` no aceptaban ese permiso. Cambian D13 y §5.2. |
| 1.6.1 | 2026-12-09 | **Aprobada por el usuario** (09/12/2026): aprobó el texto completo y las preguntas tal como se propusieron. Sin cambios de contenido. |
| 1.7.0 | 2026-12-29 | **Aprobada con el plan** (29/12/2026). Donde este texto diga otra cosa, valen las [correcciones del plan](plan.md#correcciones-a-la-spec) y estas respuestas: **sin retiros** hasta que esté la spec 13 (PQ1); con **caja por usuario**, recibe cualquier cajero con su propia caja abierta en el depósito, y con las otras modalidades, solo quien la abrió (PQ2); el cajero puede recibir una rendición **sin rendir**, con un motivo (PQ3); un gasto no puede superar el efectivo que tiene (PQ4); cerrar la caja con rendiciones sin recibir **solo avisa** (PQ5); el **chofer** se elige de los repartidores o se escribe un nombre, y se cambia hasta cerrar la carga (PQ6). |

---

## 1. Objetivo

Que el **repartidor** haga su carga **desde el teléfono**:
- marca cada parada como entregada, parcial, no entregada o retirada;
- **cobra** en la puerta, con recibo, y la factura queda **pagada** al instante.

El **preventista** también puede cobrar deudas en sus visitas y lo que entrega en el momento (spec 19).

**Sin abrir otra caja:** lo cobrado queda **"en poder de"** quien lo cobró hasta que vuelve. Ahí la administración **recibe la rendición**, cuenta la plata y todo entra en la **caja del local**, la única de la sucursal. Las diferencias quedan registradas.

Es la nota del usuario del 04/12/2026, llevada a la calle: "el proveedor entrega los pedidos con su factura y los cobra… debe actualizar el sistema: factura pagada y el método de pago".

**Para quién:**
- El **repartidor** y el **preventista**, que hoy vuelven con un papel de cobros y la plata en una bolsa.
- La **administración**, que hoy reconstruye a mano quién cobró qué.
- La **tienda**, que ve su factura pagada en el momento.

**Éxito:**
1. El martes, Pedro (repartidor) ve la carga N.º 15 con 8 paradas. Antes de salir, la cajera le da $20.000 de cambio y lo registra.
2. En "Almacén Don Pepe" marca "Entregado", cobra $124.630 en efectivo y le manda el recibo por WhatsApp. La factura queda **Pagada** y la tienda lo ve enseguida.
3. En "Kiosco Sur" marca 2 cajas rotas; la NC queda para que la emita la caja.
4. Carga $8.000 de nafta.
5. A la tarde toca "Rendir": declara $636.630 en efectivo y un cheque.
6. La cajera cuenta $636.000 y recibe la rendición. Los cobros y la nafta entran en su caja; el faltante de $630 queda a nombre de Pedro.

---

## 2. Estado actual del código

Relevado el 05/12/2026 (E7 y E8, en la revisión del flujo completo):

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | **La caja es de quien la abre**, y hay **una abierta por sucursal**. Ventas, NC, ND, cobros, gastos y compras buscan la caja abierta **del propio usuario** (`UsuarioAperturaId`); si no la tiene, "No tienes una caja abierta". A otro usuario que entra a Caja le llega el aviso "caja abierta por X". | `api/caja/route.ts`, `api/comprobantes/route.ts:312`, `nota-credito/route.ts:117`, `CtaCteCliente/route.ts:271`, `gastos/route.ts:151`, [docs/modules/caja.md](../../../docs/modules/caja.md) |
| E2 | Con **puesto de caja separado**, los vendedores facturan sin caja (la venta queda pendiente) y la cajera cobra en Caja › Cobros. Es la forma actual de que varios empleados vendan con una sola caja. | `Configuracion.PuestoCajaSeparado`, `api/cobros` |
| E3 | Cada `Movimiento` guarda el usuario que lo hizo (`UsuarioId`), aunque la caja sea de otro. | `prisma/schema.prisma` |
| E4 | El cobro de cuenta corriente (`registrarPagoCuentaCorriente()`) hace todo en un paso: emite el recibo (tipo 7) con sus formas de pago (y el `Cheque`) y lo **ingresa en la caja** (movimiento, totales, `DetalleCaja`). Con la spec 3 (1.2.0) se aplica a una factura. El saldo del cliente se calcula con los recibos, no con la caja. | `services/comprobantes.ts:833`, spec 3 |
| E5 | Con la spec 11: cargas con chofer (empleado), paradas, marcar entregado, parcial (NC y baja), no entregado y cobro; una transacción por parada. Con la spec 13, los retiros. | specs 11 y 13 |
| E6 | Con la spec 18: el perfil "Repartidor" y `calle_reparto`. Con la 19: `/calle`, el pedido del preventista y la entrega en el momento. | specs 18 y 19 |
| E7 | **No hay forma de anular un recibo** de cuenta corriente: `/api/CtaCteCliente` solo tiene GET y POST. | `src/app/api/CtaCteCliente/route.ts` |
| E8 | Con la spec 11: los **pendientes para la caja** (`PendienteCaja`: "NC por emitir" y "Cobro por registrar") en Caja › Cobros › "Pendientes de entregas", con `/api/caja/pendientes-entregas`. Con la spec 3: `EsperaFactura` y `resolverCobrosEnEspera()`. Con la spec 19: la entrega en el momento y su cobro. | [SPEC-PROV-008](../entregas-hoja-carga/spec.md) D15, [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) D10, [SPEC-CALLE-002](../calle-preventista/spec.md) D18 |

---

## 3. Alcance

**Incluye:**
- **Cobros a rendir**: el recibo sale en la calle y la plata queda "en poder de" quien cobró, sin caja. También lo que cobra el preventista al entregar en el momento, que espera la factura del pedido (D14).
- **Rendición**: el usuario de la calle la entrega y la administración la **recibe** en la caja del local, con la diferencia y la confirmación de cada cheque y cada transferencia (D15).
- **Cambio** que la caja le da al repartidor al salir.
- **Gastos a rendir** (nafta, peajes).
- El **repartidor en `/calle`**: sus cargas, la hoja y cada parada (entregas y retiros) con el cobro, más el comprobante de entrega (foto o firma).
- **Cobro en la ficha** del cliente (preventista y repartidor) y recibo por WhatsApp.
- Las **NC de las entregas parciales**: las marca la calle y las emite la caja, con el pendiente de la spec 11 (D2).
- **Anular un cobro a rendir** cargado por error, antes de recibir la rendición (D16), y que nada se registre dos veces (D17).
- Lo que el panel de preventa suma: cobrado y sin rendir por persona.

**No incluye:**
- Una caja por usuario: la caja sigue siendo una por sucursal.
- Emitir facturas o NC desde la calle: los comprobantes fiscales los emite la caja (D2).
- Trabajar sin señal (spec 24).
- Topes de efectivo en la calle y comisiones.
- Anular recibos de la oficina: hoy no existe (E7) y queda para el núcleo ([flujo-y-reglas §2.3](../flujo-y-reglas.md)).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Una caja por sucursal | No se crea ningún tipo de caja nuevo. La caja del local sigue siendo de quien la abre y **una por sucursal**, como hoy. | ✅ Confirmada (05/12/2026) |
| D2 | Comprobantes fiscales | La calle **no emite comprobantes fiscales** (decisión del usuario, 05/12/2026). La factura del pedido la emite la caja (spec 9, 1.2.0). En una **entrega parcial**, el repartidor carga cantidades y motivo, y la **NC queda por emitir** como **`PendienteCaja`** de la spec 11 (D15, `CAJA-6`; desde 1.4.0, en lugar de `ParadaReparto.NotaCreditoPendiente`): aparece en **Caja › Cobros › "Pendientes de entregas"** y quien tiene la caja abierta del depósito (`ventas:set`) la emite con la función de la spec 11, que también registra la baja. Si el pedido se facturó con presupuesto o remito, es una devolución (spec 25). Si cobró en la puerta, cobra lo entregado: la factura queda con pago parcial hasta que se emite la NC. Hasta 1.2.0, la factura y la NC se emitían desde la calle con la caja del depósito. | ✅ Decidida por el usuario (05/12/2026) · `PendienteCaja`: ✅ aprobado (06/12/2026) |
| D3 | Cobro a rendir | El cobro en la calle **emite el recibo en el momento** (tipo 7, con sus formas de pago, cheque incluido) **aplicado a la factura** que corresponda (spec 3, D8). La deuda baja y la factura queda pagada, pero **no entra en ninguna caja**: queda en la **rendición abierta** del usuario. Para eso, `registrarPagoCuentaCorriente()` se separa en dos pasos: **emitir el recibo** e **ingresarlo en la caja**. La oficina sigue usando los dos juntos. Desde 1.4.0, el paso de emitir el recibo también acepta `esperaFactura: true` con `pedidoB2BId` (D14), en lugar de la factura elegida. | ✅ Confirmada (05/12/2026) · espera de la factura: ✅ aprobado (06/12/2026) |
| D4 | Rendición | `RendicionCalle`, una **abierta** por usuario de la calle. Se crea sola con su primer cobro, gasto o cambio, y junta todo lo suyo hasta que la entrega. Estados:<br>• `ABIERTA`: está en la calle;<br>• `ENTREGADA`: tocó "Rendir" y declaró el efectivo contado;<br>• `RECIBIDA`: la administración la recibió.<br>Al entregar una, la próxima cobranza abre otra. | ✅ Confirmada (05/12/2026) |
| D5 | Marcar una parada | Igual que en la spec 11 (D5 a D8; retiros, spec 13), con el mismo código y **una transacción por parada**:<br>• **Entregado:** con el cobro a rendir (D3); el monto a cobrar es lo pendiente de la factura, que ya tiene sus percepciones (`CALLE-3`).<br>• **Entregado parcial:** cantidades y motivo; la **NC queda por emitir** en la caja (D2).<br>• **No entregado:** con el motivo.<br>• **Retiro:** lo retirado y si vuelve a la venta.<br>La oficina sigue pudiendo marcar lo que falte, y las dos partes ven lo mismo al instante; gana la primera que marca (D17). | ✅ Confirmada (05/12/2026) · 1.4.0: ✅ aprobado (06/12/2026) |
| D6 | Comprobante de entrega | Opcional en cada entrega: una **foto** del remito o la factura firmados, o una **firma en pantalla**. Se guarda en un bucket privado y se ve en el pedido. `PerfilProveedor.PedirComprobanteEntrega` (apagado por defecto) lo hace obligatorio (Q5). | ✅ Confirmada (05/12/2026) |
| D7 | Cobro en la ficha | En la ficha del cliente (spec 19), **"Cobrar"** para clientes de su cartera (preventista) o de sus paradas del día (repartidor). Pide monto, medios y, opcionalmente, la factura a la que se aplica. Es un cobro a rendir (D3). El preventista cobra solo con **"Los preventistas pueden cobrar"** prendido (`PerfilProveedor.PreventistaCobra`, prendido por defecto) (Q3). | ✅ Confirmada (05/12/2026) |
| D8 | Recibo | **"Compartir recibo"** por WhatsApp con el link público del comprobante (SPEC-COMP-002). Si el link todavía no cubre el recibo (tipo 7), esta spec lo suma, con el diseño A4. | ✅ Confirmada (05/12/2026) |
| D9 | Gastos a rendir | **"Registrar gasto"** en `/calle`: concepto (los del comercio), monto, descripción y foto opcional del ticket. Queda en su rendición; se convierte en un **gasto de la caja del local** al recibirla. | ✅ Confirmada (05/12/2026) |
| D10 | Cambio | En Caja, el **cajero de turno** (quien abrió la caja; 1.5.0) puede registrar **"Cambio para Pedro"**: sale de la caja del local y suma a lo que Pedro tiene que devolver en su rendición (Q6). | ✅ Confirmada (05/12/2026) |
| D11 | Rendir | **"Rendir"** en `/calle`:<br>• muestra lo que tiene que entregar, por medio: efectivo (cambio + cobros en efectivo − gastos), los cheques uno por uno y las transferencias (no las trae: la caja confirma que se acreditaron, D15);<br>• pide el **efectivo contado**.<br>La rendición pasa a `ENTREGADA`. Avisa si quedan paradas sin marcar, pero deja seguir.<br>**Desde 1.5.0 (decisión del usuario, 06/12/2026): sin caja abierta en el depósito no se rinde.** "Rendir" muestra "No hay caja abierta en Casa Central: rendí cuando la abran" y la rendición sigue `ABIERTA`. El usuario sigue tomando pedidos, entregando y cobrando a rendir. | ✅ Confirmada (05/12/2026) |
| D12 | Recibir la rendición | En **Caja › Rendiciones**, el **cajero de turno**, quien abrió la caja del local (`caja:set`), ve las entregadas y **"Recibir"**. Desde 1.5.0 (decisión del usuario, 06/12/2026, `CAJA-7`) es solo él, también con la caja compartida (spec 26): otro usuario con `caja:set` no la recibe (403, "La rendición la recibe Laura, que tiene la caja abierta"). Carga el **efectivo recibido** y confirma **cada cheque y cada transferencia** (D15). En una transacción:<br>• cada cobro **entra en su caja** (el segundo paso de D3: movimientos, totales, `DetalleCaja`), con el usuario de la calle;<br>• cada gasto se registra como gasto de su caja;<br>• el cambio vuelve;<br>• la **diferencia** (recibido − esperado) queda en la rendición y, para que el arqueo cuadre, como una salida "Faltante de rendición (Pedro)" o una entrada "Sobrante".<br>La rendición queda `RECIBIDA` (Q4). | ✅ Confirmada (05/12/2026) · medios: ✅ aprobado (06/12/2026) |
| D13 | Panel y permisos | **Panel** (specs 18 y 19), por persona: cobrado por medio, gastos, **lo que tiene sin rendir** y desde cuándo, diferencias del mes, paradas marcadas.<br>**Permisos:**<br>• `calle_reparto:set` marca paradas, cobra en ellas, registra gastos y rinde;<br>• `calle_preventa:set` cobra en la ficha (si `PreventistaCobra`) y rinde;<br>• `calle_autoventa:set` (spec 22) registra gastos y rinde lo cobrado en la autoventa, aunque no sea preventista ni repartidor (1.6.0);<br>• la NC del parcial la emite la caja, con `ventas:set` (D2);<br>• recibir rendiciones, dar cambio y anular un cobro a rendir piden `caja:set` y ser el **cajero de turno**, quien abrió la caja (D12, D16; 1.5.0).<br>La migración suma estos permisos a los perfiles predefinidos (spec 18, D3). | ✅ Confirmada (05/12/2026) · anular: ✅ aprobado (06/12/2026) |
| D14 | Cobros que esperan la factura del pedido (1.4.0, `CALLE-2`) | Decisión del usuario (05/12/2026): lo que el preventista cobra al **entregar en el momento** (spec 19, D18) es un cobro a rendir más, con dos datos propios:<br>• **`Comprobante_CuentaCorriente.PedidoB2BId`**: el pedido entregado (`COMP-6`);<br>• **`EsperaFactura`** (spec 3, D10): el recibo baja el saldo del cliente al instante, pero no se aplica a ninguna factura hasta que la caja factura el pedido.<br>El paso de emitir el recibo (D3) los recibe juntos (`esperaFactura: true` con `pedidoB2BId`, nunca con `facturaImputadaId`). Se resuelven con `resolverCobrosEnEspera()` (spec 3):<br>• **al facturar el pedido**, en el `alConfirmar` de la spec 9 (D15), con la factura;<br>• **si el pedido se cancela o se rechaza sin facturar** (solo puede pasar después de deshacer la entrega, spec 19, D19), en la misma transacción, con `facturaId: null`: el cobro deja de esperar y va a lo más viejo o queda a favor del cliente (`CTA-3`). Esta spec suma esa llamada a cancelar y rechazar (spec 8, D8 y D9).<br>En Caja › Cobros, el pedido muestra "Cobró Juan: $24.000, recibo a rendir" (spec 9, D14), y la plata entra en la caja al recibir la rendición, como cualquier cobro a rendir (`CAJA-7`). | ✅ Aprobada (06/12/2026) |
| D15 | Cada medio en la rendición (1.4.0, `CALLE-6`) | Al **recibir** (D12), la caja confirma cada medio:<br>• **efectivo**: lo recibido, con faltante o sobrante (D12);<br>• **cada cheque**: **recibido** (entra en la cartera de cheques) o **"no entregado"**: no entra en la cartera, su monto se suma al **faltante de la rendición** a nombre de quien cobró (como el efectivo) y la deuda del cliente **sigue pagada**, porque el cliente pagó;<br>• **cada transferencia**: **acreditada** o **"no acreditada"**: se **anula el recibo** (como en D16) y la deuda vuelve, con aviso al usuario de la calle y a la tienda si usa PuntoX. Si el recibo tenía otros medios, en la misma transacción se emite uno nuevo con esos medios y la misma aplicación.<br>Lo confirmado entra en la caja; la rendición guarda qué se confirmó de cada medio (`RendicionCalleMedio`). Una transferencia que se acredita después se cobra como cualquier cobro en la oficina. | ✅ Aprobada (06/12/2026) |
| D16 | Anular un cobro a rendir (1.4.0) | Un cobro a rendir cargado por error (monto o cliente equivocado, o un cobro que no se hizo) lo anula el **cajero de turno**, quien abrió la caja del local (`caja:set`; 1.5.0), **antes de recibir la rendición** (rendición `ABIERTA` o `ENTREGADA`), con un motivo:<br>• el recibo queda anulado (baja lógica, con "Anulado" en su link) y sale de la rendición;<br>• **la deuda vuelve**: el cálculo de la cuenta corriente (spec 3) no cuenta los recibos anulados. Si esperaba la factura de un pedido, deja de esperar;<br>• avisa al usuario de la calle y, si la tienda usa PuntoX, también a ella (`TIENDA-5`).<br>Con la rendición recibida, el recibo ya entró en la caja y esta spec no lo anula: anular recibos de la oficina no existe hoy (E7) y queda para el núcleo. La función, `anularCobroARendir()` en `src/lib/calle/cobro.ts`, sirve solo para cobros a rendir. | ✅ Aprobada (06/12/2026) |
| D17 | Nada dos veces (1.4.0, `CALLE-5`) | • **Paradas**: marcarlas es una **actualización condicional** ("solo si sigue sin marcar"): gana la primera, y la segunda recibe 409 "Ya estaba marcada por Ana a las 10:42" sin cambiar nada. Lo mismo al recibir una rendición (R3).<br>• **Cobros y gastos**: no tienen nada que marcar, así que cada envío desde `/calle` lleva una **clave generada en el teléfono**. El servidor la guarda en **`OperacionCalle`** y, si la misma clave llega otra vez (un doble toque o un reintento después de un corte), devuelve el recibo o el gasto ya registrado en lugar de crear otro.<br>Esta spec crea `OperacionCalle` con lo que necesita; la spec 24 le suma la cola sin señal (estado, fecha del teléfono y motivo) y manda a "Para revisar" lo que choca. | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoRendicion {
  ABIERTA
  ENTREGADA
  RECIBIDA
}

/// Lo que un usuario de la calle tiene para entregar (SPEC-CALLE-003 D4)
model RendicionCalle {
  Id                  BigInt          @id @default(autoincrement())
  TenantId            BigInt
  Numero              Int
  UsuarioId           BigInt          // repartidor o preventista
  SucursalId          BigInt          // depósito de pedidos
  Estado              EstadoRendicion @default(ABIERTA)
  CambioRecibido      Decimal         @default(0) @db.Decimal(18, 2)
  EfectivoDeclarado   Decimal?        @db.Decimal(18, 2)
  EfectivoRecibido    Decimal?        @db.Decimal(18, 2)
  Diferencia          Decimal?        @db.Decimal(18, 2) // recibido − esperado
  Observacion         String?         @db.VarChar(500)
  FechaApertura       DateTime        @default(now())
  FechaEntrega        DateTime?
  FechaRecepcion      DateTime?
  UsuarioRecepcionId  BigInt?
  CajaId              BigInt?         // caja del local donde entró

  Gastos GastoCalle[]
  Medios RendicionCalleMedio[]

  @@unique([TenantId, Numero])
  @@index([TenantId, UsuarioId, Estado])
}

/// Gasto a rendir (D9); al recibir se crea el Gasto de la caja
model GastoCalle {
  Id             BigInt   @id @default(autoincrement())
  TenantId       BigInt
  RendicionId    BigInt
  ConceptoId     BigInt
  Monto          Decimal  @db.Decimal(18, 2)
  Descripcion    String?  @db.VarChar(300)
  FotoPath       String?  @db.VarChar(300)
  Fecha          DateTime @default(now())
  GastoId        BigInt?  // el gasto creado al recibir
}

/// Lo que la caja confirmó de cada cheque y transferencia al recibir (D15; 1.4.0)
model RendicionCalleMedio {
  Id            BigInt  @id @default(autoincrement())
  RendicionId   BigInt
  ComprobanteId BigInt                   // el recibo
  Medio         String  @db.VarChar(20)  // CHEQUE | TRANSFERENCIA
  Monto         Decimal @db.Decimal(18, 2)
  Confirmado    Boolean                  // cheque recibido o transferencia acreditada
  ChequeId      BigInt?

  @@index([RendicionId])
}

/// Clave de cada envío desde /calle, para no registrar nada dos veces (D17; 1.4.0).
/// La spec 24 le suma la cola sin señal: estado, fecha del teléfono y motivo.
model OperacionCalle {
  Id             BigInt   @id @default(autoincrement())
  TenantId       BigInt
  UsuarioId      BigInt
  Clave          String   @db.VarChar(40)   // generada en el teléfono
  Tipo           String   @db.VarChar(30)   // PARADA, COBRO, GASTO (la spec 24 suma los demás)
  FechaRecepcion DateTime @default(now())
  Resultado      Json                       // ids creados

  @@unique([TenantId, UsuarioId, Clave])
}

model Comprobante_CuentaCorriente {
  // ...campos actuales y de la spec 3
  /// Cobro a rendir: el recibo existe y todavía no entró en una caja (D3)
  RendicionCalleId BigInt?
  /// Pedido entregado en el momento cuyo cobro espera la factura (D14; con EsperaFactura, spec 3)
  PedidoB2BId      BigInt?

  @@index([PedidoB2BId])
}

model ParadaReparto {        // spec 11
  // ...campos actuales
  ComprobanteEntregaPath String? @db.VarChar(300)  // foto o firma (D6)
  MarcadaDesdeCalle      Boolean @default(false)
  // 1.4.0: la NC por emitir de un parcial es un PendienteCaja de la spec 11 (D2)
}

model PerfilProveedor {
  // ...campos anteriores
  PedirComprobanteEntrega Boolean @default(false)
  PreventistaCobra        Boolean @default(true)
}
```

- Un cobro a rendir tiene su recibo con sus formas de pago y su `Cheque`, pero todavía **sin** `Movimiento` de caja. Al recibir la rendición se crea el movimiento.
- El cambio (D10) es un movimiento de salida de la caja del local, con referencia a la rendición.
- Un cobro anulado (D16) queda con el recibo dado de baja (`EstaEliminado`) y fuera de la rendición.
- Un cheque "no entregado" (D15) queda dado de baja (`EstaEliminado`), así no aparece en la cartera de cheques; `RendicionCalleMedio` guarda que no llegó.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/cargas` | GET | `calle_reparto:get` | Sus cargas, con hoja y paradas. |
| `/api/calle/cargas/[id]` | PATCH | `calle_reparto:set` | `accion: SALIR`. |
| `/api/calle/paradas/[id]` | PATCH | `calle_reparto:set` | Marcar la parada (D5) con renglones, motivo, retiro, cobro a rendir y comprobante de entrega, con el código de la spec 11. |
| `/api/calle/cobros` | POST | `calle_reparto:set` o `calle_preventa:set` | Cobro en la ficha (D7), con `facturaImputadaId` opcional y la clave del envío (D17). El cobro al entregar en el momento entra por la entrega (spec 19), con `pedidoB2BId` (D14). |
| `/api/calle/gastos` | POST | `calle_reparto:set`, `calle_preventa:set` o `calle_autoventa:set` (1.6.0) | D9. |
| `/api/calle/rendicion` | GET · PATCH | `calle_reparto:set`, `calle_preventa:set` o `calle_autoventa:set` (1.6.0) | Su rendición abierta con lo esperado; `PATCH { accion: RENDIR, efectivoContado }` (D11). |
| `/api/rendiciones` | GET · PATCH | `caja:get` / `caja:set` | Listado por estado; `PATCH { id, accion: RECIBIR, efectivoRecibido, medios: [{ comprobanteId, medio, confirmado }], observacion? }` (D12, D15). |
| `/api/rendiciones/cambio` | POST | `caja:set` | `{ usuarioId, monto }` (D10). |
| `/api/rendiciones/cobros/[id]` (1.4.0) | PATCH | `caja:set` | `{ accion: ANULAR, motivo }`: anula un cobro a rendir antes de recibir su rendición (D16). |
| `/api/caja/pendientes-entregas` (spec 11) | GET · PATCH | `caja:get` / `ventas:set` | La NC por emitir de una parada parcial es un `PendienteCaja` y se emite ahí (D2); desde 1.4.0 esta spec no tiene una ruta propia para eso. |
| `/api/portal-proveedor/preventa/panel` (spec 18) | GET | `preventa:get` | D13. |

Las de `/api/calle/*` responden 403 con el módulo apagado (spec 18, R1). Todas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Una caja por sucursal, como hoy:** nada de esta spec abre cajas ni cambia la regla del local.
2. **R2 — El recibo en el momento, la plata al rendir:** un cobro a rendir baja la deuda al instante y no suma a ninguna caja hasta que se recibe la rendición.
3. **R3 — Todo se recibe una vez:** cada cobro y cada gasto entran en una sola caja, una sola vez; una rendición se recibe una vez (409 si no).
4. **R4 — El mismo código que la oficina:** las paradas usan las funciones de la spec 11; el ingreso en la caja, el mismo segundo paso de `registrarPagoCuentaCorriente()`.
5. **R5 — Solo lo suyo:** el repartidor solo ve y marca paradas de sus cargas; el cobro en la ficha, solo para clientes de su cartera o de sus paradas del día; cada uno ve solo su rendición.
6. **R6 — La calle no emite comprobantes fiscales:** ni facturas ni NC; los emite la caja (D2). El cobro a rendir **no** necesita caja.
7. **R7 — Nada se pierde:** un cobro a rendir sin recibir sigue en la rendición, y el panel lo muestra hasta que se reciba.
8. **R8 — Arqueo que cuadra:** al recibir, la caja del local suma lo esperado y registra la diferencia como faltante o sobrante; el efectivo contado al cierre de la caja coincide con lo recibido.
9. **R9 — El cobro que espera va a su factura (1.4.0, `CALLE-2`):** un cobro con `PedidoB2BId` espera hasta que el pedido se factura (va a esa factura) o se cancela o se rechaza (deja de esperar); mientras espera, nunca se aplica a otra factura.
10. **R10 — Cada medio se confirma (1.4.0, `CALLE-6`):** un cheque no entregado es faltante de quien cobró y no cambia la deuda del cliente; una transferencia no acreditada anula su recibo y la deuda vuelve.
11. **R11 — Nada dos veces (1.4.0, `CALLE-5`):** una parada se marca una vez (actualización condicional, 409 la segunda); un envío con una clave repetida devuelve lo ya hecho.

### 5.4 Interfaz

**`/calle` (teléfono)**
- **Mis cargas**: la hoja (total por artículo y paradas) y "Salí".
- **Parada**: cliente (Llamar, WhatsApp, Maps), factura y monto a cobrar. Botones Entregado, Parcial, No entregado o Retiro; el bloque Cobro; la foto o firma; "Compartir recibo".
- **Ficha del cliente**: "Cobrar", con la factura opcional.
- **Mi rendición**: lo cobrado por medio, los gastos, el cambio, "Registrar gasto" y **"Rendir"**.

**Oficina**
- **Caja › Rendiciones**: las entregadas, con "Recibir" (efectivo recibido; cada cheque "Recibido" o "No entregado"; cada transferencia "Acreditada" o "No acreditada"; observación), y las abiertas, para ver quién tiene plata en la calle. En cada cobro sin recibir, "Anular" (D16).
- **Caja**: el botón "Dar cambio" a un repartidor o preventista.
- **Caja › Cobros › "Pendientes de entregas"** (spec 11): las **NC por emitir** de las entregas parciales, con "Emitir".
- **Pedido**: el comprobante de entrega y "Marcada por Pedro desde la calle".
- **Cuenta corriente del cliente**: el recibo con la marca "Cobrado por Pedro · a rendir" hasta que se recibe; si espera la factura de un pedido, "Cobrado por Juan · espera la factura del pedido PED-000123" (D14).
- **Panel de preventa**: lo de D13.
- **Perfil**: "Pedir foto o firma al entregar" y "Los preventistas pueden cobrar".

---

## 6. Criterios de aceptación

```gherkin
Feature: Repartidor y cobros a rendir

  Scenario: Cobrar en la puerta sin caja propia
    Given la caja del depósito está abierta por la cajera
    When Pedro marca "Entregado" en "Almacén Don Pepe" y cobra $124.630 en efectivo
    Then se emite el recibo aplicado a la factura y la factura queda "Pagada"
    And el cobro queda en la rendición abierta de Pedro
    And la caja de la cajera todavía no lo suma

  Scenario: Cobrar con el depósito cerrado
    Given el depósito no tiene caja abierta
    When Pedro cobra $50.000
    Then el cobro se registra igual como cobro a rendir

  Scenario: Parcial desde el teléfono
    When Pedro marca 4 de 6 cajas con motivo ROTURA
    Then la parada queda entregada parcial, con la NC por 2 cajas por emitir
    When la cajera la emite desde Caja › Cobros › "Pendientes de entregas"
    Then se emite la NC y se registra la baja

  Scenario: El preventista cobra una deuda
    Given "Los preventistas pueden cobrar" prendido
    When Juan cobra $50.000 a un cliente de su cartera aplicados a la factura de noviembre
    Then la factura de noviembre queda pagada y el cobro queda en la rendición de Juan

  Scenario: Preventista sin permiso para cobrar
    Given "Los preventistas pueden cobrar" apagado
    Then Juan no ve "Cobrar" y la ruta responde 403

  Scenario: Cambio, gasto y rendición con faltante
    Given la cajera le dio a Pedro $20.000 de cambio
    And Pedro cobró $624.630 en efectivo, un cheque de $150.000 y cargó $8.000 de nafta
    When Pedro toca "Rendir" y declara $636.630
    Then la rendición queda ENTREGADA con $636.630 esperados en efectivo y el cheque
    When la cajera la recibe con $636.000 y el cheque
    Then los cobros entran en su caja con Pedro como usuario
    And la nafta queda como gasto de su caja
    And se registra un faltante de $630 a nombre de Pedro
    And la rendición queda RECIBIDA

  Scenario: Recibir dos veces
    Given una rendición RECIBIDA
    When se intenta recibir de nuevo
    Then responde 409 y nada entra dos veces en la caja

  Scenario: Recibir sin caja abierta
    Given la cajera no tiene la caja abierta
    Then no ve "Recibir" y la ruta responde 400 con "Abrí la caja para recibir la rendición"

  Scenario: Con la caja compartida, solo el cajero de turno recibe la rendición (1.5.0)
    Given la caja compartida está prendida y Laura abrió la caja de Casa Central
    When Marta, con caja:set, intenta recibir la rendición de Juan
    Then no ve "Recibir" y la ruta responde 403 con "La rendición la recibe Laura, que tiene la caja abierta"

  Scenario: Sin caja abierta no se rinde, pero la calle sigue (1.5.0)
    Given no hay caja abierta en Casa Central
    When Juan toca "Rendir"
    Then ve "No hay caja abierta en Casa Central: rendí cuando la abran" y su rendición sigue abierta
    And puede seguir tomando pedidos, entregando y cobrando a rendir

  Scenario: Comprobante de entrega obligatorio
    Given "Pedir foto o firma al entregar" prendido
    When Pedro marca "Entregado" sin foto ni firma
    Then responde 400 con "Sacá una foto del remito firmado o pedí la firma"

  Scenario: Paradas de otro repartidor
    When Pedro intenta marcar una parada de una carga de Luis
    Then responde 404

  Scenario: Lo sin rendir en el panel
    Given Pedro tiene una rendición ABIERTA desde ayer con $200.000
    Then el panel muestra "Pedro: $200.000 sin rendir desde el 04/12"

  Scenario: Las ventas del día no cambian
    When se recibe una rendición
    Then las ventas y la ganancia de la caja no cambian por los cobros recibidos

  Scenario: Cobro que espera la factura del pedido
    Given Juan entregó en el momento el pedido PED-000123 y cobró $24.000 en efectivo
    Then el recibo baja el saldo del cliente y no se aplica a otra factura
    When la caja factura el pedido
    Then el recibo se aplica a esa factura y la factura queda "Pagada"

  Scenario: El pedido se cancela después de deshacer la entrega
    Given un cobro de $24.000 que espera la factura de un pedido
    And la administración deshizo la entrega y la tienda canceló el pedido
    Then el cobro deja de esperar y se aplica a la deuda más vieja

  Scenario: Cheque no entregado
    Given Pedro cobró con un cheque de $150.000 a "Kiosco Sur"
    When la cajera recibe la rendición y marca el cheque "No entregado"
    Then el cheque no entra en la cartera
    And se registra un faltante de $150.000 a nombre de Pedro
    And la factura de "Kiosco Sur" sigue pagada

  Scenario: Transferencia no acreditada
    Given Pedro cobró $80.000 por transferencia a "Almacén Don Pepe"
    When la cajera recibe la rendición y la marca "No acreditada"
    Then el recibo queda anulado y la factura vuelve a tener $80.000 pendientes
    And Pedro y la tienda reciben el aviso

  Scenario: Anular un cobro cargado por error
    Given Pedro cargó un cobro de $50.000 que no hizo y su rendición sigue abierta
    When la cajera lo anula con el motivo "No cobró"
    Then el recibo queda anulado, sale de la rendición y la deuda vuelve

  Scenario: Anular un cobro ya recibido
    Given un cobro cuya rendición ya se recibió
    When la cajera intenta anularlo
    Then responde 400 con "La rendición ya se recibió"

  Scenario: Doble envío de un cobro
    When el teléfono de Pedro manda dos veces el mismo cobro con la misma clave
    Then se emite un solo recibo y la segunda respuesta devuelve el mismo

  Scenario: La oficina y el teléfono marcan la misma parada
    Given Ana marcó la parada de "Almacén Don Pepe" desde la oficina
    When Pedro la marca desde el teléfono
    Then responde 409 con "Ya estaba marcada por Ana a las 10:42" y nada cambia
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/rendicion.test.ts`) | Lo esperado por medio (cambio, cobros, gastos), la diferencia, los estados (D4, D11, D12), R3. Desde 1.4.0: cada medio (D15) y los cobros anulados fuera de lo esperado (D16). |
| Unitario (`services/comprobantes.test.ts`, se amplía) | `registrarPagoCuentaCorriente()` en dos pasos: emitir el recibo y entrar en la caja; juntos, el mismo resultado que hoy (test de caracterización). |
| Unitario (`src/lib/cuentaCorriente/estado.test.ts`) | Un recibo a rendir baja la deuda igual que uno con caja (R2). |
| API (`calle/cargas`, `paradas`, `cobros`, `gastos`, `rendicion`, `rendiciones/**`) | Cada camino de §6; permisos; R5, R6; multi-tenant; los tests de la spec 11 sobre paradas y pendientes para la caja siguen pasando. Desde 1.4.0: el cobro que espera (con pedido; al facturar; al cancelar o rechazar); cada medio al recibir (cheque no entregado; transferencia no acreditada, también con otro medio en el mismo recibo); anular antes de recibir (después → 400); clave repetida; parada marcada dos veces → 409. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Hoja y parada en teléfono (cobro, foto o firma), cobrar en la ficha, gasto, rendir; Caja › Rendiciones y "Dar cambio". |
| E2E | La fase de preventa suma, en viewport de teléfono: el repartidor marca una entrega con cobro y rinde, y la cajera recibe la rendición. Toca la caja: se corre también la fase de Caja. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/lib/caja src/lib/entregas src/lib/services src/lib/cuentaCorriente src/app/api/calle src/app/api/rendiciones
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # rendiciones, gastos a rendir, medios confirmados, claves de envío, cobros con pedido, comprobante de entrega y opciones del perfil (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_cobros_a_rendir` | §5.1, con el bucket privado para comprobantes de entrega. |
| `src/lib/services/comprobantes.ts` | `registrarPagoCuentaCorriente()` en dos pasos (D3). |
| `src/lib/calle/rendicion.ts`, `cobro.ts` (nuevos) | D3, D4, D7, D9 a D12 y D14 a D17. |
| `src/lib/marketplace/pedido.ts` (spec 8) | Cancelar y rechazar dejan de esperar los cobros del pedido (D14). |
| `src/lib/entregas/parada.ts` (spec 11) | Usado desde la calle (D5), con el comprobante de entrega (D6) y la NC por emitir como `PendienteCaja` (D2). |
| `src/app/api/calle/**`, `src/app/api/rendiciones/**` (nuevos) | §5.2. |
| `src/app/calle/cargas`, `paradas/[id]`, `rendicion`, `gasto` (nuevos) y la ficha (spec 19) | Pantallas del teléfono. |
| `src/app/(dashboard)/caja/rendiciones` (nuevo), `CajaActual.tsx` ("Dar cambio") | Oficina. |
| Link público del comprobante (SPEC-COMP-002) | El recibo, si hace falta (D8). |
| `docs/modules/caja.md`, `docs/API.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las paradas, el recibo y el ingreso en la caja usan las mismas funciones que la oficina; lo propio de la calle vive en `src/lib/calle/`. Importes con `Number()`. Pantallas con tamaños para el dedo, como la spec 19. Textos en lenguaje simple ("Cobrado por Pedro · a rendir", "Rendir", "Recibir", "Faltante de $630", "Dar cambio").

---

## 11. Límites

- **Siempre:** la caja sigue siendo una por sucursal (R1); el test de caracterización del cobro en dos pasos; recibir una sola vez (R3); correr la fase E2E de Caja; la suite completa al cerrar.
- **Preguntar antes:** abrir cajas por usuario; emitir comprobantes fiscales desde la calle; topes de efectivo.
- **Nunca:** sumar un cobro a una caja antes de recibir la rendición, ni dos veces (R2, R3); duplicar ventas o ganancias al recibir; aplicar un cobro que espera a otra factura (R9); anular un cobro de una rendición ya recibida; mostrar paradas, clientes o rendiciones que no son del usuario (R5).

---

## 12. Preguntas abiertas

### 12.1 Resueltas con el usuario (05/12/2026)

Todas se aprobaron con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | La **factura** y la **NC** de un parcial, ¿se emiten desde la calle? | **No** (decisión del usuario, 05/12/2026, 1.3.0): la calle no emite comprobantes fiscales. La factura la emite la caja desde el pedido (spec 9) y la NC del parcial queda por emitir en Caja › Cobros. En 1.2.0 se emitían desde la calle con la caja del depósito. |
| Q2 | ¿El repartidor puede emitir la **NC del parcial** sin permiso de ventas? | **No** (1.3.0): el repartidor la marca y la caja la emite, con `ventas:set`. |
| Q3 | ¿El **preventista** puede cobrar? | **Sí por defecto**, con un interruptor del comercio para apagarlo. |
| Q4 | Si al recibir la rendición **falta plata**, ¿cómo queda? | Los cobros entran completos en la caja (son la deuda que el cliente ya pagó) y el faltante queda como una **salida "Faltante de rendición (Pedro)"**, a su nombre. Así el arqueo cuadra y la diferencia se ve en el panel. Un sobrante queda como entrada. |
| Q5 | ¿Pedimos **foto o firma** al entregar? | **Opcional**, con un interruptor para hacerla obligatoria. |
| Q6 | ¿Registramos el **cambio** que se lleva el repartidor? | **Sí**, desde la caja ("Dar cambio a Pedro"). Sale de la caja y suma a lo que Pedro tiene que devolver al rendir. |

### 12.2 De la revisión del flujo completo (05/12/2026)

Q7 la decidió el usuario el 05/12/2026; Q8 a Q11 eran propuestas de esta revisión y el usuario las **aprobó el 06/12/2026**.

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿Cómo entra lo que el preventista cobra al entregar en el momento, si el pedido todavía no se facturó? | **Como cobro a rendir que espera la factura del pedido** (decisión del usuario, `CALLE-2`; D14). |
| Q8 | En la rendición, ¿qué pasa con un cheque que no llega? | **Propuesta:** es faltante de quien cobró y la deuda del cliente sigue pagada, porque el cliente pagó (D15; `CALLE-6`). |
| Q9 | ¿Y con una transferencia que no se acreditó? | **Propuesta:** se anula el recibo y la deuda vuelve, con aviso; si el recibo tenía otros medios, se emite uno nuevo con ellos (D15; `CALLE-6`). |
| Q10 | ¿Se puede anular un cobro a rendir cargado por error? | **Propuesta:** sí, quien tiene la caja abierta, antes de recibir la rendición y con motivo (D16). |
| Q11 | ¿Cómo se evita un cobro duplicado por un doble toque o un reintento? | **Propuesta:** con una clave por envío generada en el teléfono (`OperacionCalle`), que la spec 24 reutiliza (D17). |
