# 📥 Especificación Técnica (SDD): Recepción en la tienda

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-009` |
| **Versión** | `1.4.3` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026 y los cambios de la 1.4.0 el 09/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 21/12/2026 (D18 a D25). 🟢 **Implementada y cerrada el 22/12/2026** ([módulo](../../../docs/modules/recepcion-tienda.md)) |
| **Fecha de actualización** | 2026-12-22 |
| **Módulos relacionados** | Marketplace (tienda), Compras, Proveedores y su cuenta corriente, Artículos y precios, Stock por sucursal, Caja, Notificaciones, Pedidos B2B (proveedor) |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 12, etapa 2 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `TIENDA-2` a `TIENDA-7` (la 3, con la spec 11; la 5, con la 13; la 6, con la 8) y, con las specs 6 y 8, de `VINC-3`; usa `CAJA-3` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.6, §3.7 (`RecepcionConfirmada`), §2.6.2 (`/compras`), §2.6.4 (`/compras/marketplace/pedidos/[id]`), §8.2 (`AsociacionArticuloProveedor`, campos de recepción del pedido), §10.3 (`recibir`, `asociaciones`), §12 (escenarios de recepción y de unidad de venta) · `PROV-D5`, `PROV-D12` |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearCompra()` con `alConfirmar`), [SPEC-PROV-003](../vinculos-comerciales/spec.md) (proveedor local), [SPEC-PROV-004](../publicaciones-proveedor/spec.md) (unidad de venta), [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (entrega, NC de la entrega y estado de pago). [SPEC-FISC-002](../percepciones-compras-reporte/spec.md) (factura del proveedor y percepciones sufridas en la compra) es **opcional**: sin ella, la compra se crea sin esos datos y los suma cuando se implemente (`FISC-3`). [SPEC-COMP-003](../devolucion-no-fiscal/spec.md), para recibir pedidos facturados con presupuesto o remito y sus devoluciones (`TIENDA-7`) |
| **Habilita** | Devoluciones de la tienda (spec 13) y dashboard del proveedor (spec 16) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D14 confirmadas y Q1 a Q6 resueltas con la propuesta (confirmar desde el reparto; costo con IVA; Nota de Crédito de proveedor; recordatorio a las 48 h una vez; artículo nuevo con los datos de la factura; caja abierta obligatoria). |
| 1.2.0 | 2026-12-04 | Cambio aprobado con la [SPEC-PROV-010](../devoluciones-cambios/spec.md) (su D12): la NC de proveedor suma `MueveStock` (en la recepción, `false`; en una devolución, `true`) y `SolicitudDevolucionId`. |
| 1.3.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. **Contar y confirmar** (`TIENDA-2`, nueva D15): el repositor cuenta y guarda sin caja; confirma quien puede usar la caja de la sucursal de entrega (cambia la Q6). **Lo que confirma la tienda le llega al proveedor** y una diferencia se informa solo por lo que no cubre una NC o devolución (`TIENDA-3`, `TIENDA-4`, D10). **"Registrar pago"** cuando el proveedor registra un cobro después de la recepción, y "Registrar nota de crédito" para cualquier NC o devolución (`TIENDA-5`, nueva D16). **Saldo según el proveedor** (`TIENDA-6`). **Presupuestos y remitos** se reciben sin datos de factura fiscal (`TIENDA-7`, D7, D9). **Vínculo** bloqueado o cancelado: lo facturado se recibe igual (`VINC-3`, D1). La NC del proveedor al aceptar una diferencia sigue las reglas de la spec 11 (D11). La spec 5 pasa a opcional (`FISC-3`). Escenarios y tests nuevos. |
| 1.3.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.4.0 | 2026-12-09 | Propuesta desde las [propuestas de evolución v0.4](../../../docs/Propuestas-Bugs/PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md) (FUN-11); falta que el usuario apruebe el texto. **Avisos de costo en la recepción** (nueva D17, R12): antes de confirmar, la tienda ve qué artículos suben o bajan más del 10 % contra su costo actual y qué renglones se facturaron a otro precio que el del pedido. Solo informa, no bloquea. Preguntas Q7 y Q8. |
| 1.4.1 | 2026-12-09 | **Aprobada por el usuario** (09/12/2026): aprobó el texto completo y las preguntas tal como se propusieron. Sin cambios de contenido. |
| 1.4.2 | 2026-12-21 | **Plan aprobado por Albano** (21/12/2026) con PQ1 a PQ8 como se propusieron: D18 a D25. Correcciones del plan: sin la spec 5 la compra y la NC de proveedor van sin percepciones y sin campos de factura del proveedor (D19); la NC de la entrega está en la parada (`ParadaReparto.NotaCreditoId`) o por emitir en `PendienteCaja`, no en el pedido; el precio del pedido (D17) es `DetallePedidoB2B.PrecioUnitario` y el facturado sale del renglón de la factura; el artículo nuevo pide también marca y unidad de medida (D20); el evento `RECEPCION_CONFIRMADA` ya existía y se suman `DIFERENCIA_INFORMADA`, `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA`; la "fase 14" de E2E es el archivo `13-portal-proveedores.spec.ts`. La lectura del proveedor vive en `src/lib/marketplace/recepcion/lectura.ts` (carpeta en lugar de `recepcion.ts`). **21/12/2026, decisiones de Albano durante la implementación:** la compra suma `Observacion` (D19); y como no existe una lista de compras (`/compras` es solo la carga), la marca "Marketplace" con link al pedido y la NC de proveedor se muestran en la **cuenta corriente del proveedor** (§5.4); la lista de compras va al ROADMAP. |
| 1.4.3 | 2026-12-22 | **Implementada y cerrada** (T01 a T15). Ajustes de la implementación, sin cambiar decisiones: `GET /api/proveedores` también resta la NC de proveedor del `SaldoCtaCte`, para que coincida con la cuenta corriente; el pago al proveedor se extrajo a `registrarPagoProveedor()`; las lecturas de las compras propias de la tienda viven en `src/lib/marketplace/recepcion/comprasTienda.ts` (`lectura.ts` queda solo para los datos del proveedor, `TIENDA-1`); con la recepción confirmada, "No entregado" en la parada responde 409. Pruebas de cierre: fase 14 en verde en dos corridas (55/55 en la madrugada del 22/12/2026 y 55/55 dentro de la suite completa del mismo día); concurrencia 36/39, con los tres casos que fallan explicados por la latencia de la base de prueba de ese día (pasan con el `lock_timeout` subido; quedan en el ROADMAP); la suite completa no salió limpia por vencimientos de tiempo en las fases 4 a 12, que no tocan esta spec. Albano dio la T14 por cerrada el 22/12/2026 con esos resultados. |

---

## 1. Objetivo

Que la tienda **deje de cargar a mano la compra** de lo que le trae un proveedor que usa PuntoX. Cuando llega el pedido, la tienda:

- revisa lo que recibió;
- informa si falta o vino algo roto;
- toca **"Confirmar recepción"**.

Con eso, PuntoX registra la compra con la factura y las percepciones del proveedor, suma el stock en las unidades de la tienda y actualiza el costo y los precios de venta. También registra la deuda con el proveedor o lo que ya se pagó.

**Nunca se toca el stock de la tienda sin su confirmación** (`PROV-D5`).

**Para quién:**
- La **tienda**, que hoy copia la factura del proveedor en la pantalla de compras renglón por renglón, y convierte cajas en unidades a mano.
- El **proveedor**, que ve la recepción confirmada y las diferencias que informa la tienda, y las resuelve.

**Éxito:** "Kiosco Central" recibe el pedido PED-000123: 3 cajas de "Gaseosa 500 ml" (Caja x 12, $12.000 la caja). La primera vez asocia el artículo del proveedor con su "Coca-Cola 500 ml" y acepta el factor sugerido de 12.

Al confirmar:
- el stock sube **36 unidades**;
- el costo queda en **$1.000**;
- sus precios de venta se recalculan con su margen;
- la compra queda con la factura A 0003-00004567 y su percepción de IIBB;
- la factura figura **pagada en efectivo**, como la cobró el chofer.

El mes siguiente, el mismo artículo entra solo, sin preguntar.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `POST /api/compras` registra la compra (tipo 8):<br>• suma el stock en la sucursal por la cantidad de cada renglón;<br>• actualiza `PrecioCosto`;<br>• recalcula los precios de lista con el porcentaje enviado o, si no viene, con el de cada lista;<br>• registra las formas de pago y las salidas de caja (con caja abierta);<br>• si una forma de pago es cuenta corriente, crea la deuda con el proveedor (`Comprobante_CtaCteProveedor`).<br>Con la spec 1 pasa a `crearCompra()`. | `api/compras/route.ts` |
| E2 | La cuenta corriente con el proveedor suma las compras en cuenta corriente al debe y los pagos al proveedor (tipo 9) al haber. **No hay Nota de Crédito de proveedor.** | `api/proveedores/cta-cte/route.ts` |
| E3 | Con la spec 5, la compra guarda la factura del proveedor (letra, punto de venta, número y fecha), las percepciones sufridas (`TributoComprobante` con `Sufrido`) y rechaza la factura duplicada. | [SPEC-FISC-002](../percepciones-compras-reporte/spec.md) D1 a D3 |
| E4 | Con la spec 6, la tienda tiene un `Proveedor` local con `ProveedorTenantId`, creado o asociado al aceptar o solicitar el vínculo. | [SPEC-PROV-003](../vinculos-comerciales/spec.md) D7 |
| E5 | Con las specs 8 a 11, el pedido tiene:<br>• la sucursal de entrega de la tienda;<br>• los renglones con fotos del artículo del proveedor (código, descripción, código de barras, unidad de venta y unidades por bulto);<br>• lo facturado y lo entregado;<br>• la NC de la entrega, si hubo diferencia;<br>• el estado de pago de la factura (Pagada, Pago parcial o Pendiente). | specs 8 a 11 |
| E6 | `ArticuloStock.Stock` es `Decimal(18, 2)`. El artículo tiene `CodigoBarra` (puede ser autogenerado, `CodigoBarraGenerado`), `RubroId` e `IvaId` obligatorios. | `prisma/schema.prisma` |
| E7 | Las tareas programadas corren una vez por día (Vercel Hobby); ya existen `/api/cron/resumen-diario`, `suscripciones` y, con la spec 9, `reservas-pedidos`. | `src/app/api/cron/` |

---

## 3. Alcance

**Incluye:**
- **"Confirmar recepción"** en "Mis pedidos" de la tienda (`/compras/marketplace/pedidos/[id]`).
- **Asociación de artículos** (`AsociacionArticuloProveedor`) con **factor de conversión**, y "Crear artículo" desde la recepción.
- La **compra** en la tienda con `crearCompra()`: factura del proveedor, percepciones sufridas, stock, costo, precios y pago.
- La **Nota de Crédito de proveedor** en las compras de la tienda (Q3).
- **Diferencias informadas** por la tienda, y su resolución por el proveedor.
- La pantalla **"Artículos asociados"** para ver y corregir asociaciones y factores.
- El **recordatorio** de recepciones sin confirmar.
- **Contar y confirmar** como dos pasos (D15) y los avisos **"Registrar pago"** y "Registrar nota de crédito" (D16).
- El origen "Marketplace" en `/compras`, con link al pedido.

**No incluye:**
- Devoluciones después de la recepción (spec 13).
- Cargar a mano una Nota de Crédito de proveedor en la pantalla de compras (va al ROADMAP; acá solo la crea la recepción).
- El IVA de compras como crédito fiscal (ítem posterior, ya anotado).
- Pedidos de clientes sin PuntoX: para ellos el pedido termina en la entrega (spec 11).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Cuándo se confirma | Pedidos de la tienda en `EN_REPARTO`, `ENTREGADO` o `ENTREGADO_PARCIAL`, sin recepción confirmada (Q1). La recepción no es un estado del pedido: son campos (`RecepcionConfirmada`, fecha, usuario y compra), porque los clientes sin PuntoX nunca la completan. Se confirma **una vez**. Desde 1.3.0 (`VINC-3`): se confirma **con cualquier estado del vínculo**, también bloqueado o cancelado, porque lo facturado sigue su camino; lo mismo para registrar pagos y NC (D16). | ✅ Confirmada (04/12/2026) |
| D2 | Pantalla de recepción | Un renglón por artículo de la factura, con:<br>• el artículo del proveedor (código, descripción y unidad: "Caja x 12");<br>• lo facturado y lo entregado (en cajas);<br>• **lo recibido**, editable y por defecto lo entregado;<br>• el **artículo de la tienda** y el **factor**;<br>• las **unidades que entran** (recibido × factor);<br>• el costo anterior y el nuevo, y el precio de venta resultante.<br>Arriba, la factura (letra, número, fecha, total, percepciones), las NC de la entrega y el estado de pago. | ✅ Confirmada (04/12/2026) |
| D3 | Asociación | `AsociacionArticuloProveedor` (en la tienda): artículo del proveedor → artículo de la tienda, con su factor. Para cada renglón se busca, en orden:<br>1. la asociación guardada;<br>2. un artículo de la tienda con el **mismo código de barras** (si el del proveedor no es autogenerado);<br>3. si no hay, el renglón queda **"Sin asociar"**: buscar un artículo o **"Crear artículo"** (Q5).<br>No se confirma con renglones sin asociar. Al confirmar, las asociaciones nuevas o corregidas **se guardan**. | ✅ Confirmada (04/12/2026) |
| D4 | Factor | Unidades de la tienda por cada unidad del proveedor. La primera vez se sugiere `UnidadesPorBulto` de la foto del renglón; la tienda lo puede cambiar. Por ejemplo, factor 1 si vende el display entero. Es un número mayor que 0, con hasta 2 decimales (por ejemplo, 5 para una horma de 5 kg que la tienda vende por kilo). Cambiarlo en una recepción **lo cambia para las próximas**. | ✅ Confirmada (04/12/2026) |
| D5 | Costo | **Costo por unidad de la tienda** = lo que se paga por cada caja ÷ factor. Lo que se paga por caja es el subtotal del renglón en la factura (con IVA y con los descuentos prorrateados) ÷ lo facturado. **Las percepciones no van al costo** (spec 5). Es lo que hoy carga a mano la tienda en compras (Q2). | ✅ Confirmada (04/12/2026) |
| D6 | Precios de venta | Igual que una compra de hoy (E1): se actualiza `PrecioCosto` y cada lista se recalcula con su porcentaje de ganancia. La pantalla muestra el precio nuevo de cada lista y deja cambiar el porcentaje antes de confirmar. | ✅ Confirmada (04/12/2026) |
| D7 | La compra | `crearCompra()` en la tienda, con su sesión y su caja abierta (R8 de la spec 1):<br>• proveedor: el `Proveedor` local del vínculo (E4);<br>• sucursal: la de entrega del pedido, que tiene que ser la sucursal activa;<br>• renglones: los artículos de la tienda, con la **cantidad facturada × factor** y el costo de D5;<br>• total: el de la factura, percepciones incluidas;<br>• factura del proveedor y percepciones sufridas: copiadas de la factura de venta (con la spec 5; sin ella, la compra va sin esos datos, `FISC-3`). Desde 1.3.0 (`TIENDA-7`): si el pedido se facturó con **presupuesto o remito**, la compra va **sin datos de factura fiscal ni percepciones** y la observación dice "Presupuesto N.º 120 de Distribuidora Norte"; el control de factura duplicada no aplica;<br>• **stock: entra lo recibido × factor**, no lo facturado (R2).<br>El `alConfirmar` marca el pedido como recibido en la misma transacción. Si la tienda ya había cargado esa factura a mano (duplicada, spec 5), se ofrece **"Marcar como recibido sin cargar la compra"**. La caja es la de la sucursal de entrega que puede usar quien confirma (`CAJA-3`, D15). | ✅ Confirmada (04/12/2026) |
| D8 | Pago de la compra | Se sugiere con el estado de pago de la factura (spec 11):<br>• lo que el proveedor registró como cobrado, con su medio (efectivo, transferencia o cheque);<br>• el resto, a **cuenta corriente** con el proveedor.<br>La tienda lo puede corregir antes de confirmar. Lo que es efectivo sale de la caja abierta de quien confirma. Desde 1.3.0 (`TIENDA-5`): lo cobrado incluye los recibos a rendir de la calle (spec 20), que ya bajaron la deuda en el proveedor; si el proveedor registra un cobro **después** de la confirmación, lo resuelve D16. | ✅ Confirmada (04/12/2026) |
| D9 | NC de la entrega | Si el proveedor emitió una NC en la entrega (parcial, spec 11), la recepción crea en la tienda una **Nota de Crédito de proveedor**, un comprobante de compra nuevo (Q3) con:<br>• los renglones y montos de la NC, en unidades de la tienda;<br>• las percepciones devueltas;<br>• su número de NC del proveedor.<br>Resta de la deuda con el proveedor y de las percepciones sufridas. **No mueve stock**: el stock ya entró por lo recibido (R2). Desde 1.3.0 (`TIENDA-7`): si en el proveedor fue una **devolución** no fiscal (spec 25), la NC de proveedor se crea sin datos fiscales ni percepciones. | ✅ Confirmada (04/12/2026) |
| D10 | Diferencias informadas | Si lo recibido es menos que lo entregado, el renglón pide un **motivo** (`FALTANTE`, `ROTURA`, `VENCIDO`, `ERROR_PEDIDO`, `OTRO`) y un comentario. Entra al stock solo lo recibido. La compra sigue siendo la factura completa: la deuda no cambia hasta que el proveedor responda. El pedido queda con **"Diferencia informada"** y al proveedor le llega el aviso. Desde 1.3.0 (`TIENDA-3`, `TIENDA-4`): **una diferencia se informa solo por lo que no cubre una NC o devolución del proveedor**. Si la tienda confirma con el pedido `EN_REPARTO`, lo que falta frente a lo facturado todavía no es una diferencia: le llega al proveedor en la parada ("La tienda confirmó 4 de 5", spec 11, D17); si el proveedor marca el parcial, su NC lo cubre y la tienda la registra con "Registrar nota de crédito"; si marca entregado completo, lo que contó la tienda queda como diferencia informada para resolver (D11). Si la NC del parcial está por emitir (spec 11, D15), la tienda lo ve y no informa la diferencia. | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D11 | El proveedor resuelve | En el pedido, con `pedidos_b2b:set`, el proveedor ve las diferencias y:<br>• **"Aceptar con NC"**: emite la NC por la diferencia con el núcleo de NC (spec 11). Elige si la mercadería volvió a su depósito: si no volvió, se registra una baja, como la rotura en reparto. Desde 1.3.0, con las reglas de la spec 11: NC o devolución según el comprobante, en el depósito, a cuenta corriente, con `registrarBaja()`, y por emitir si quien acepta no puede usar la caja del depósito o la factura no tiene CAE (`STOCK-4`, `CTA-9`, `CAJA-6`, `COMP-3`).<br>• **"Rechazar"**: con un comentario.<br>A la tienda le llega el aviso. Con la NC, la tienda toca **"Registrar nota de crédito"** y se crea su NC de proveedor (D9), sin mover stock. | ✅ Confirmada (04/12/2026) |
| D12 | Recordatorio | Tarea diaria `/api/cron/recepciones-pendientes`: a los pedidos entregados hace **48 h o más** sin confirmar, un aviso a la tienda ("Tenés 2 pedidos de Distribuidora Norte sin confirmar"), **una sola vez por pedido**. En el menú, "Mis pedidos" muestra cuántos hay sin confirmar (Q4). | ✅ Confirmada (04/12/2026) |
| D13 | Artículos asociados | Pantalla `/compras/marketplace/asociaciones`: por proveedor, el artículo del proveedor, el de la tienda y el factor; cambiar el artículo o el factor, o borrar la asociación. Los cambios valen para las próximas recepciones, no para las confirmadas. | ✅ Confirmada (04/12/2026) |
| D14 | Permisos y avisos | Confirmar pide `marketplace:set` y `compras:set`; las asociaciones, `marketplace:get` / `marketplace:set`. El proveedor ve "Recepción confirmada el 05/12 por la tienda" y las diferencias en el pedido. Avisos: al proveedor, la recepción con diferencias; a la tienda, la resolución y el recordatorio. | ✅ Confirmada (04/12/2026) |
| D15 | Contar y confirmar (1.3.0, `TIENDA-2`) | La recepción tiene **dos pasos**. **Contar:** cualquier usuario con `marketplace:set` y `compras:set`, sin caja, carga lo recibido, los motivos y las asociaciones y toca **"Guardar conteo"**: se guardan en el pedido (`RecepcionContada`, fecha y usuario) y en `AsociacionArticuloProveedor`; no cambia stock, compra ni caja (R1). **Confirmar:** quien puede usar la caja abierta de la sucursal de entrega (`CAJA-3`) abre el conteo guardado, revisa el pago y toca **"Confirmar recepción"** (D7 a D10). Se puede contar y confirmar de una vez si quien cuenta tiene la caja. El conteo se puede corregir hasta que se confirma. Reemplaza la Q6 ("Abrí la caja para confirmar" antes de empezar). | ✅ Aprobada (06/12/2026) |
| D16 | "Registrar pago" y "Registrar nota de crédito" (1.3.0, `TIENDA-5`) | Después de confirmar, en el detalle del pedido la tienda ve lo que el proveedor registró sobre esa factura y ella todavía no: **"Registrar pago"** (cobros del proveedor aplicados a la factura, con su medio) y **"Registrar nota de crédito"** (cualquier NC o devolución del proveedor de ese pedido: parcial, diferencia aceptada, anulación o devolución de la spec 13). Se calcula al abrir el pedido, leyendo por `recepcion.ts` lo cobrado y acreditado en el proveedor contra lo que la tienda ya registró para esa compra (el pago y la NC de proveedor guardan `PedidoB2BId`); el núcleo del proveedor no le avisa nada a la tienda (`SIS-4`). La tarea diaria de D12 avisa "Tenés 1 pago de Distribuidora Norte por registrar" una vez por movimiento. "Registrar pago" crea el pago al proveedor (tipo 9) con el monto y el medio sugeridos, de la caja de quien lo registra (`CAJA-3`); se puede corregir. Así la cuenta corriente con el proveedor de la tienda coincide con la del proveedor (`TIENDA-6`). | ✅ Aprobada (06/12/2026) |
| D17 | Avisos de costo (1.4.0, FUN-11) | En la pantalla de recepción (D2), antes de confirmar, cada renglón compara:<br>• el **costo nuevo** por unidad de la tienda (D5) con su `PrecioCosto` actual: si sube o baja **más del 10 %** (Q7), la marca "Sube 18 %" (naranja) o "Baja 12 %";<br>• el **precio facturado** por caja con el **precio del pedido** (la foto del renglón, D11 de la spec 8): si no coinciden, "Pediste a $10.000, se facturó a $10.800".<br>Arriba, un resumen: "3 artículos suben más del 10 %", con un filtro para verlos. Los avisos **no bloquean** la confirmación ni cambian nada: la tienda decide con lo que ya tiene (cambiar el porcentaje de ganancia, D6, o informar la diferencia al proveedor por los canales de siempre). Un artículo sin costo anterior (nuevo o con costo 0) no tiene aviso de costo. | ✅ Aprobada (09/12/2026) |
| D18 | Número de la NC de proveedor (PQ1) | `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR = 13` (el 11 es la devolución y el 12 queda para el remito de entrega, `COMP-4`). Numeración por comercio, como las compras. | ✅ Aprobada (21/12/2026) |
| D19 | Factura del proveedor sin la spec 5 (PQ2) | La compra guarda en la observación (`Comprobante_Compra.Observacion`, VarChar(300), agregada el 21/12/2026 con autorización de Albano porque la compra no tenía ese campo) "Factura A 0003-00004567 de Distribuidora Norte" (o "Presupuesto N.º 120 …"); la NC de proveedor guarda ahí el número de la NC. Sin campos fiscales: la spec 5 los sumará. Como no hay número guardado, en lugar de detectar la factura duplicada se avisa si el proveedor local tiene una compra **del mismo total en los últimos 30 días** ("Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12"). **"Marcar como recibido sin cargar la compra"** está siempre disponible (con confirmación): no mueve stock ni caja y no pide caja. | ✅ Aprobada (21/12/2026) |
| D20 | Crear artículo (PQ3) | Vienen cargados descripción, código de barras (si no es autogenerado), alícuota de IVA y costo. La tienda elige **rubro, marca y unidad de medida**. El código interno es el siguiente de la tienda (`/api/productos/ultimo-codigo`) y se crea con el alta de siempre, así que "Crear artículo" se ve solo con `productos:set`. El renglón del pedido guarda `CodigoBarraGeneradoSnapshot` al pedir; los pedidos viejos quedan en `false`. | ✅ Aprobada (21/12/2026) |
| D21 | Cálculo de "Registrar pago" (PQ4) | Por montos: lo cobrado por el proveedor y aplicado a la factura, menos lo que la tienda ya pagó por esa compra (formas de pago que no son cuenta corriente al confirmar, más los pagos tipo 9 con ese `PedidoB2BId`). Si da más de $0, "Registrar pago" por la diferencia, con el medio del último cobro no cubierto. Cada pago guarda `CobroProveedorId`; registrarlo bloquea el pedido y recalcula: si ya no queda pendiente, 409 "Ese pago ya está registrado". Lo cobrado sin aplicar a la factura no aparece. | ✅ Aprobada (21/12/2026) |
| D22 | Confirmar en reparto (PQ5) | Con el pedido `EN_REPARTO`, lo recibido va de 0 a lo facturado; si es menos, la tienda elige el motivo, que se guarda pero no es una diferencia. El proveedor ve "La tienda confirmó 4 de 5" y la parada viene precargada. Si marca parcial, su NC lo cubre y la tienda ve "Registrar nota de crédito"; si marca entregado completo (o más de lo que contó la tienda), `marcarParada` deja la diferencia `INFORMADA` con el motivo de la tienda y le avisa al proveedor. | ✅ Aprobada (21/12/2026) |
| D23 | Avisos (PQ6) | Cada aviso de D12, D14 y D16 es un evento del pedido **y** una notificación en la campanita (`Notificacion`), una vez cada uno. Al proveedor: diferencia informada. A la tienda: diferencia aceptada o rechazada, recordatorio a las 48 h y pagos o NC por registrar. | ✅ Aprobada (21/12/2026) |
| D24 | "Registrar nota de crédito" sin caja (PQ7) | La NC de proveedor no mueve plata: pide `marketplace:set` y `compras:set`, sin caja. Confirmar y "Registrar pago" siguen pidiendo la caja. | ✅ Aprobada (21/12/2026) |
| D25 | E2E (PQ8) | La fase 14 suma: facturar y armar la carga; contar sin caja; confirmar con caja 1 menos en reparto; parcial con NC y "Registrar nota de crédito"; cobro posterior y "Registrar pago" una vez; segundo pedido con 1 `ROTURA` aceptada con NC; "Artículos asociados". Al final se deja todo como estaba. | ✅ Aprobada (21/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
/// En la tienda (SPEC-PROV-009 D3, D4)
model AsociacionArticuloProveedor {
  Id                  BigInt   @id @default(autoincrement())
  TenantId            BigInt   // tienda
  ProveedorTenantId   BigInt
  ArticuloProveedorId BigInt   // Articulo del proveedor (solo referencia, otro tenant)
  ArticuloId          BigInt   // Articulo de la tienda
  Factor              Decimal  @db.Decimal(18, 2)
  FechaActualizacion  DateTime @updatedAt

  @@unique([TenantId, ProveedorTenantId, ArticuloProveedorId])
  @@index([TenantId, ArticuloId])
}

enum MotivoDiferenciaRecepcion {
  FALTANTE
  ROTURA
  VENCIDO
  ERROR_PEDIDO
  OTRO
}

enum EstadoDiferenciaRecepcion {
  INFORMADA
  ACEPTADA   // con NC
  RECHAZADA
}

model PedidoB2B {
  // ...campos de las specs 8 a 11
  RecepcionConfirmada  Boolean                    @default(false)
  FechaRecepcion       DateTime?
  UsuarioRecepcionId   BigInt?                    // usuario de la tienda
  ComprobanteCompraId  BigInt?                    // compra en la tienda
  EstadoDiferencia     EstadoDiferenciaRecepcion?
  ComentarioRechazo    String?                    @db.VarChar(500)
  NotaCreditoDiferenciaId BigInt?                 // NC del proveedor (D11)
  RecordatorioEnviado  Boolean                    @default(false)
  RecepcionContada     Boolean                    @default(false) // 1.3.0, D15
  FechaConteo          DateTime?
  UsuarioConteoId      BigInt?                    // usuario de la tienda
}

model DetallePedidoB2B {
  // ...campos de las specs 8 a 11
  CantidadRecibida          Decimal?                   @db.Decimal(18, 2) // en unidades del proveedor
  MotivoDiferenciaRecepcion MotivoDiferenciaRecepcion?
  ComentarioRecepcion       String?                    @db.VarChar(300)
}

model Comprobante_Compra {
  // ...campos actuales y de la spec 5
  PedidoB2BId     BigInt?   // origen Marketplace (link en /compras)
  /// Solo en la NC de proveedor: la compra a la que se aplica
  CompraOrigenId  BigInt?
  /// 1.2.0: solo en la NC de proveedor. false en la recepción (D9); true en una devolución (spec 13)
  MueveStock      Boolean  @default(false)
  SolicitudDevolucionId BigInt?
}

/// 1.3.0 (D16): el pago al proveedor (tipo 9) que registra "Registrar pago"
model Comprobante_CtaCteProveedor {
  // ...campos actuales
  PedidoB2BId     BigInt?  // pedido de origen, como en Comprobante_Compra
  /// Cobro del proveedor que registra (su recibo); evita registrarlo dos veces (R11)
  CobroProveedorId BigInt?

  @@index([PedidoB2BId])
}
```

- **Nota de Crédito de proveedor:** `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR` (el siguiente número libre; se fija en el plan). Usa `Comprobante` + `Comprobante_Compra` (factura del proveedor = la NC del proveedor) + `DetalleComprobante` + `TributoComprobante` (`Sufrido`, en negativo).
- **Cuenta corriente con el proveedor:** la NC de proveedor suma al **haber**. `api/proveedores/cta-cte` la suma y la muestra como "Nota de crédito".
- **Reporte de percepciones sufridas (spec 5):** la NC resta.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/marketplace/pedidos/[id]/recepcion` | GET | `marketplace:get` | Arma la pantalla (D2): renglones con su asociación resuelta (D3), factor sugerido, costos y precios, NC de la entrega, pago sugerido (D8). |
| `/api/marketplace/pedidos/[id]/recepcion` | POST | `marketplace:set` + `compras:set` | `{ renglones: [{ detalleId, articuloId, factor, cantidadRecibida, motivo?, comentario?, preciosLista? }], formasPago, soloMarcarRecibido? }` → D7, D9, D10 en una transacción. Desde 1.3.0, `accion: CONTAR` guarda el conteo sin caja y `accion: CONFIRMAR` (por defecto) exige la caja de la sucursal de entrega (D15). |
| `/api/marketplace/pedidos/[id]/pago` (1.3.0) | POST | `marketplace:set` + `compras:set` | "Registrar pago" (D16): el pago al proveedor por lo que el proveedor cobró y la tienda no registró. |
| `/api/marketplace/pedidos/[id]/nota-credito` | POST | `marketplace:set` + `compras:set` | Registra en la tienda la NC con la que el proveedor aceptó la diferencia (D11). |
| `/api/marketplace/asociaciones` | GET · PATCH · DELETE | `marketplace:get` / `marketplace:set` | D13. |
| `/api/portal-proveedor/pedidos` (spec 8) | PATCH | `pedidos_b2b:set` + `ventas:set` | Suma `accion: ACEPTAR_DIFERENCIA \| RECHAZAR_DIFERENCIA` (D11). |
| `/api/cron/recepciones-pendientes` | GET | `CRON_SECRET` | D12, una vez por día. |

La tienda lee los datos del proveedor (factura, NC, percepciones, estado de pago) **solo a través de** `src/lib/marketplace/recepcion.ts`, con una lista cerrada de campos y siempre del pedido de la sesión (`TiendaTenantId = sesión`), como el catálogo de la spec 7. Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Sin confirmación no hay stock:** nada de la tienda cambia hasta "Confirmar recepción".
2. **R2 — Entra lo recibido:** el stock de cada artículo de la tienda sube **cantidad recibida × factor**. La compra registra lo facturado; las diferencias se arreglan con NC, que no mueven stock.
3. **R3 — Una sola recepción:** un pedido se confirma una vez. Una segunda confirmación responde 409.
4. **R4 — Cada lado escribe en su comercio** (R2 de la spec 6):
   - la tienda crea su compra, su NC de proveedor y sus asociaciones;
   - el proveedor emite su NC;
   - ninguno escribe en el otro, salvo los campos de recepción del pedido compartido, que escribe la tienda en su ruta.
5. **R5 — Asociación válida:** el artículo de la tienda es de la tienda de la sesión, activo, que no sea combo. Un artículo del proveedor tiene una sola asociación por tienda.
6. **R6 — Montos de la factura:** la suma de los renglones de la compra más las percepciones es igual al total de la factura (a $0,01). Lo mismo con la NC de proveedor.
7. **R7 — Sucursal de entrega:** la recepción se confirma con la sucursal de entrega del pedido como sucursal activa. Si no, responde 400 con "Cambiá a la sucursal Casa Central para recibir este pedido".
8. **R8 — Lo recibido:** de 0 a lo entregado; menos que lo entregado pide motivo (D10). Recibir de más no se permite: se informa como comentario.
9. **R9 — Recordatorio una vez:** `RecordatorioEnviado` hace la tarea idempotente.
10. **R10 — Contar no toca nada (1.3.0, `TIENDA-2`):** guardar el conteo no cambia stock, compra, caja ni cuenta corriente; solo confirmar, con la caja de la sucursal de entrega.
11. **R11 — Sin doble registro (1.3.0, `TIENDA-5`):** cada cobro o NC del proveedor se registra en la tienda una sola vez; lo ya registrado no vuelve a aparecer como pendiente.
12. **R12 — Los avisos de costo solo informan (1.4.0, D17):** se calculan con los mismos números que la confirmación (D5) y no cambian stock, costos ni precios; el umbral es el mismo para todas las tiendas (Q7).

### 5.4 Interfaz

**Tienda**
- **Mis pedidos**: la marca "Sin confirmar" y, en el menú, el número de pedidos sin confirmar.
- **Detalle del pedido** → **"Confirmar recepción"** (D2):
  - arriba, la factura, las NC y el pago;
  - la tabla de renglones, con "Sin asociar" en naranja, el buscador de artículo y "Crear artículo";
  - el factor editable y las unidades que entran;
  - los avisos de costo por renglón y el resumen arriba (1.4.0, D17);
  - abajo, el pago sugerido, **"Guardar conteo"** y **"Confirmar recepción"** (este último, solo con la caja de la sucursal de entrega; si no, "Lo confirma quien tenga la caja abierta en Casa Central").
- Después de confirmar: "Recibido el 05/12" con link a la compra y, si hubo diferencias, su estado ("Informada", "Aceptada con NC 0003-00000890", "Rechazada: …"). Desde 1.3.0, los botones **"Registrar pago"** y **"Registrar nota de crédito"** cuando el proveedor registró algo que la tienda todavía no (D16), y el saldo "Según Distribuidora Norte" (`TIENDA-6`).
- **Cuenta corriente del proveedor** (decisión del 21/12/2026: no hay lista de compras en `/compras`; va al ROADMAP): la compra con la marca "Marketplace" y link al pedido, y la NC de proveedor como un movimiento más, con el número del proveedor.
- **Artículos asociados** (D13): tabla por proveedor.

**Proveedor**
- **Detalle del pedido**: "Recepción confirmada por la tienda el 05/12" o "Sin confirmar"; el bloque **"Diferencias informadas"** con "Aceptar con NC" y "Rechazar".
- **Pedidos**: el filtro "Con diferencias".

---

## 6. Criterios de aceptación

```gherkin
Feature: Recepción en la tienda

  Scenario: Primera recepción con conversión
    Given "Gaseosa 500 ml" publicada como "Caja x 12"
    And "Kiosco Central" recibió 3 cajas facturadas a $12.000 la caja
    When asocia el artículo con su "Coca-Cola 500 ml", acepta el factor 12 y confirma
    Then el stock de "Coca-Cola 500 ml" en su sucursal de entrega sube 36 unidades
    And el costo queda en $1.000 y sus precios de lista se recalculan con su margen
    And se crea una compra con la factura A 0003-00004567 y el proveedor local
    And se guarda la asociación con factor 12

  Scenario: La próxima recepción no pregunta
    Given la asociación guardada con factor 12
    When llega otro pedido con "Gaseosa 500 ml"
    Then el renglón viene asociado con factor 12

  Scenario: Asociación por código de barras
    Given un artículo del proveedor con código de barras 7790895000997
    And la tienda tiene un artículo con el mismo código
    Then el renglón se sugiere asociado a ese artículo

  Scenario: Renglón sin asociar
    Given un renglón sin asociación ni código de barras igual
    Then "Confirmar recepción" queda deshabilitado hasta asociarlo o crear el artículo

  Scenario: Sin confirmación no cambia el stock
    Given un pedido ENTREGADO sin confirmar
    Then el stock de la tienda no cambió

  Scenario: Percepciones de la factura
    Given la factura trae $3.000 de percepción de IIBB de Buenos Aires
    When la tienda confirma
    Then su compra registra la percepción sufrida de $3.000
    And el costo no la incluye

  Scenario: Pagado en la entrega
    Given el proveedor registró un cobro en efectivo por el total de la factura
    When la tienda abre la recepción
    Then el pago sugerido es "Efectivo" por el total
    And al confirmar sale de su caja y no le queda deuda con el proveedor

  Scenario: No pagado en la entrega
    Given la factura figura "Pendiente"
    Then el pago sugerido es "Cuenta corriente" por el total
    And al confirmar la deuda queda en su cuenta corriente con el proveedor

  Scenario: Pedido con NC en la entrega
    Given el proveedor facturó 6 cajas, entregó 4 y emitió una NC por 2
    When la tienda confirma 4 recibidas
    Then entran 48 unidades al stock
    And se crea la compra por las 6 cajas y una NC de proveedor por las 2, que no mueve stock
    And la deuda con el proveedor es la de 4 cajas

  Scenario: Diferencia informada
    Given 4 cajas entregadas
    When la tienda recibe 3 con motivo ROTURA
    Then entran 36 unidades
    And el pedido queda con "Diferencia informada" y el proveedor recibe el aviso
    And la deuda con el proveedor sigue siendo la de 4 cajas

  Scenario: El proveedor acepta la diferencia
    When el proveedor toca "Aceptar con NC" por 1 caja, sin volver a su depósito
    Then se emite la NC y se registra la baja en el proveedor
    And la tienda recibe el aviso y, al tocar "Registrar nota de crédito", su deuda baja 1 caja sin mover stock

  Scenario: El proveedor rechaza la diferencia
    When el proveedor la rechaza con "La caja salió sana, consta en la hoja firmada"
    Then la tienda ve el rechazo y la deuda no cambia

  Scenario: Factura ya cargada a mano
    Given la tienda ya cargó la factura A 0003-00004567 en compras
    When confirma la recepción
    Then se le ofrece "Marcar como recibido sin cargar la compra"
    And el stock no se suma dos veces

  Scenario: Sucursal equivocada
    Given la sucursal de entrega es "Casa Central" y la activa es "Sucursal 2"
    Then responde 400 con "Cambiá a la sucursal Casa Central para recibir este pedido"

  Scenario: Recordatorio
    Given un pedido entregado hace 49 horas sin confirmar
    When corre la tarea diaria
    Then la tienda recibe el recordatorio una sola vez

  Scenario: Factor por kilo
    Given una horma de queso de 5 kg que la tienda vende por kilo
    When confirma 2 hormas con factor 5
    Then entran 10 kg al stock

  Scenario: Cuenta el repositor y confirma la cajera (1.3.0)
    Given el repositor no tiene caja abierta
    When cuenta 3 cajas, asocia el artículo y toca "Guardar conteo"
    Then el stock de la tienda no cambia
    And la cajera, con la caja abierta en la sucursal de entrega, abre el conteo y confirma
    And entran 36 unidades y se crea la compra

  Scenario: Confirma antes que el proveedor marque la parada
    Given el pedido está EN_REPARTO con 5 cajas facturadas
    When la tienda confirma 4 recibidas
    Then no queda una diferencia informada
    And la parada del proveedor muestra "La tienda confirmó 4 de 5"
    And cuando el proveedor marca el parcial con NC, la tienda recibe "Registrar nota de crédito"

  Scenario: Registrar pago
    Given la tienda confirmó la recepción con el pago sugerido a cuenta corriente
    When el proveedor registra después un cobro de $100.000 en efectivo de esa factura
    Then la tienda ve "Registrar pago" por $100.000 en efectivo
    And al registrarlo sale de su caja y su deuda con el proveedor baja $100.000
    And el pago no vuelve a aparecer como pendiente

  Scenario: Aviso de costo (1.4.0, D17)
    Given "Kiosco Central" tiene "Coca-Cola 500 ml" con costo $1.000 la unidad
    And pidió 3 cajas x 12 a $12.000 y se le facturaron a $14.160 la caja
    When abre "Confirmar recepción"
    Then el renglón muestra "Sube 18 %" y "Pediste a $12.000, se facturó a $14.160"
    And arriba ve "1 artículo sube más del 10 %"
    And puede confirmar igual, y el costo pasa a $1.180

  Scenario: Pedido facturado con presupuesto
    Given el proveedor facturó el pedido con presupuesto
    When la tienda confirma la recepción
    Then la compra se crea sin datos de factura fiscal ni percepciones

  Scenario: Vínculo bloqueado con un pedido en camino
    Given el proveedor bloqueó el vínculo después de facturar el pedido
    Then la tienda igual puede confirmar la recepción y registrar pagos y NC
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/marketplace/recepcion.test.ts`) | Resolución de la asociación (D3, en orden), factor sugerido, costo (D5: descuento prorrateado, sin percepciones), unidades (R2), pago sugerido (D8), validación de lo recibido (R8). 1.3.0: diferencia solo por lo que no cubre una NC (D10), pagos y NC por registrar (D16, R11), presupuesto o remito sin datos fiscales (D7). |
| Unitario (`crearCompra.test.ts`, se amplía) | Stock por lo recibido distinto de lo facturado; NC de proveedor (haber, percepciones en negativo, sin stock); R6. |
| API (`marketplace/pedidos/[id]/recepcion`, `nota-credito`, `pago`, `asociaciones`, `portal-proveedor/pedidos` con diferencias, cron) | Cada camino de §6, permisos, multi-tenant (R4: la tienda no ve pedidos de otra tienda ni campos del proveedor fuera de la lista), R3, R7, R9. 1.3.0: contar sin caja y confirmar sin caja → 400 (R10); registrar dos veces el mismo pago → 409 (R11); vínculo bloqueado permite confirmar. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| API (`proveedores/cta-cte`, reporte de percepciones, se amplían) | La NC de proveedor en el haber y restando percepciones. |
| Componente | Pantalla de recepción (sin asociar, factor, unidades, precios, pago), artículos asociados, diferencias del lado del proveedor. |
| E2E | La fase 14 suma la recepción con conversión y la ve en compras y en el stock de la tienda. Toca compras, stock, caja y la cuenta del proveedor: suite completa al cerrar (fases de compras y proveedores incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/marketplace src/lib/compras src/app/api/marketplace src/app/api/portal-proveedor src/app/api/proveedores src/app/api/compras src/app/api/cron
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # asociaciones, recepción en el pedido y NC de proveedor (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_recepcion_tienda` | §5.1. |
| `src/lib/marketplace/recepcion.ts` (nuevo) | Lectura acotada de la factura y la NC del proveedor; asociación, factor, costo y pago sugerido (D2 a D8). |
| `src/lib/compras/crearCompra.ts` (spec 1) | Stock por lo recibido y NC de proveedor (D7, D9). |
| `src/lib/constants/comprobantes.ts` | `NOTA_CREDITO_PROVEEDOR`. |
| `src/app/api/marketplace/pedidos/[id]/recepcion`, `.../nota-credito`, `src/app/api/marketplace/asociaciones` (nuevos) | §5.2. |
| `src/app/api/cron/recepciones-pendientes` (nuevo) y `vercel.json` | D12. |
| `src/app/api/proveedores/cta-cte/route.ts`, `src/lib/fiscal/reportes.ts` (spec 5) | La NC de proveedor. |
| `src/app/(dashboard)/compras/marketplace/pedidos/[id]`, `.../asociaciones` (nuevos) y `/compras` | Pantallas de la tienda. |
| Detalle del pedido del proveedor (spec 8) | Recepción y diferencias. |
| `docs/API.md`, `docs/modules/compras.md`, `docs/modules/proveedores.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La compra usa `crearCompra()`; la NC del lado del proveedor, el núcleo de NC. Lo propio del Marketplace vive en `src/lib/marketplace/` y el núcleo no lo importa (spec 1, D1). Importes con `Number()`. Textos en lenguaje simple ("Confirmar recepción", "Sin asociar", "Entran 36 unidades", "Diferencia informada").

---

## 11. Límites

- **Siempre:** una transacción para la compra, el stock, la NC de proveedor y los campos del pedido; leer los datos del proveedor solo por `src/lib/marketplace/recepcion.ts`; la suite completa de E2E al cerrar.
- **Preguntar antes:** que la recepción cambie el stock del proveedor; permitir recibir de más; reabrir una recepción confirmada.
- **Nunca:** tocar el stock de la tienda sin su confirmación (R1); escribir en el comercio del otro (R4); sumar las percepciones al costo.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿La tienda puede confirmar **antes de que el proveedor marque la entrega**? Muchas veces el chofer deja la mercadería y la administración del proveedor la marca a la noche. | **Sí**, desde que el pedido está en reparto. La tienda vende enseguida. Si después el proveedor marca un parcial con NC, a la tienda le llega el aviso y la registra con un toque, sin mover stock (el stock ya entró por lo recibido). |
| Q2 | ¿El **costo** que queda en la tienda incluye el IVA? | **Sí**: es lo que paga, como lo carga hoy a mano en compras, y sus precios de lista se calculan sobre ese costo. Cuando llegue el IVA de compras (crédito fiscal), se revisa para los responsables inscriptos. |
| Q3 | Hoy las compras **no tienen Nota de Crédito de proveedor**. ¿La agregamos, o la compra se registra ya neta de la NC? | **Agregarla**: la compra queda igual a la factura y la NC aparte, como los papeles. Así la cuenta con el proveedor coincide comprobante por comprobante y las percepciones sufridas quedan bien. La spec 13 (devoluciones) la va a usar. Cargarla a mano en compras queda para el ROADMAP. |
| Q4 | ¿El recordatorio a las **48 h**, una sola vez? | **Sí**, una vez por pedido. Además, "Mis pedidos" muestra siempre cuántos hay sin confirmar. |
| Q5 | Al **crear un artículo** desde la recepción, ¿qué se completa solo? | Descripción, código de barras (si no es autogenerado), alícuota de IVA y costo, tomados de la factura. La tienda elige el **rubro** y revisa los precios, que salen del margen de cada lista. El código interno es el siguiente de la tienda. |
| Q6 | La recepción **necesita la caja abierta** (lo decidimos en la spec 1 para cualquier compra, aunque sea a cuenta corriente). ¿Lo mantenemos también acá, aunque reciba un repositor? | **Sí**, para no tener dos reglas. Si no hay caja abierta, la pantalla avisa "Abrí la caja para confirmar" antes de empezar. **Cambiada en 1.3.0 (D15):** la caja se pide solo para confirmar; el repositor puede contar y guardar sin caja. |

### 12.1 Preguntas de la 1.4.0 (09/12/2026)

El usuario las **aprobó el 09/12/2026** tal como se propusieron.

| # | Pregunta | Propuesta |
|---|---|---|
| Q7 | ¿Desde qué variación se avisa? | **10 %, fijo para todas las tiendas** en esta versión. Hacerlo configurable por tienda se suma si alguien lo pide. |
| Q8 | ¿La tienda puede rechazar la recepción por el precio? | **No**: lo recibido es lo que llegó y el precio es el de la factura. Una diferencia con lo pactado se habla con el proveedor, que la corrige con una NC (spec 13). |
