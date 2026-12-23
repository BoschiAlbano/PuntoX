# 🧾 Especificación Técnica (SDD): Generar la venta desde el pedido y vencimiento de reservas

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-006` |
| **Versión** | `1.5.3` |
| **Estado** | ✅ **Implementada y cerrada el 16/12/2026.** Aprobada por el usuario el 06/12/2026; [plan](plan.md) aprobado y [tareas](task.md) ejecutadas el 16/12/2026. Módulo: [pedidos-b2b.md](../../../docs/modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006) |
| **Fecha de actualización** | 2026-12-16 |
| **Módulos relacionados** | Portal del proveedor, Ventas (POS), Facturación (ARCA), Stock, Cuenta corriente, Comprobantes (link para compartir), Tareas programadas, Notificaciones, E2E |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 9, cierre de la etapa 1 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `STOCK-3`, `STOCK-7` y `COMP-1`; con las specs 11 y 19, de `CTA-4` y `CTA-5`; con la 11, de `COMP-3`; usa `CAJA-3`, `STOCK-4` y `CTA-3` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.4, §3.3 ("Vencimiento de la reserva"), §3.7 (`FACTURADO`), §8.2 (`PedidoB2B`: venta y reserva), §8.3 (reglas 6 y 7), §10.1 · `PROV-D6`, `PROV-D7` (el descuento al facturar), `PROV-N1` |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearVenta()` con `alConfirmar` y `opciones`), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (`vencimientoPago` y `resolverCobrosEnEspera()`), [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) (pedidos, reserva y `disponibleParaVenta()`), [SPEC-COMP-002](../../link-compartir-comprobante/spec.md) (link de la factura). [SPEC-FISC-001](../percepciones-venta/spec.md) (tributos en la factura) es **opcional**: mientras el contador no valide, se factura sin percepciones (`FISC-3`) |
| **Habilita** | Entregas (spec 11), preventa (spec 18) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q5. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario** con dos cambios: al facturar **se pueden agregar artículos** y subir cantidades; lo agregado se suma al pedido como renglón marcado (Q1, D2, D5, R3). La venta **contra entrega** va a cuenta corriente **sin vencimiento**, y si no se paga queda así en la cuenta corriente, sin que la spec 11 le ponga vencimiento (Q2, D3). El resto, como se propuso. |
| 1.2.0 | 2026-12-05 | **Decisión del usuario: la calle no factura**; los pedidos los factura y cobra quien tiene la caja abierta. Se suman D14 (los pedidos pendientes aparecen en Caja › Cobros) y D15 (el pedido que el preventista entregó en el momento, spec 19 1.3.0, se factura con lo entregado y pasa directo a `ENTREGADO`). Cambian D5, las rutas, la interfaz, §6 y §7; Q6 y Q7 para revisar. |
| 1.3.0 | 2026-12-05 | **Aprobada por el usuario** con Q6 y Q7 como se propusieron. Por el V1 de la spec 19 (1.4.0): el pedido entregado en la calle ya tiene su **remito de entrega**, que no movió stock; la factura lo referencia y el stock baja una sola vez, al facturar (D15). |
| 1.4.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con decisiones del usuario del 05/12/2026; falta que apruebe el texto. **En un pedido, cualquier comprobante descuenta stock** (factura, presupuesto o remito), sin mirar los interruptores de la configuración (`STOCK-3`, D6). **El contra entrega vence el día de la entrega** (`CTA-4`): se factura sin vencimiento y lo fija la spec 11; **cambia la Q2** del 04/12 (D3). **El pedido entregado en la calle** se factura a cuenta corriente y sus recibos a rendir se aplican a la factura en la misma transacción; lo no cobrado vence el día de la entrega (`CTA-5`, `CALLE-2`, D15); la tarea de reservas no libera un pedido entregado sin facturar (`STOCK-7`, D12). **Aviso con la factura autorizada** (`COMP-3`, D10). Caja de la sucursal del depósito (`CAJA-3`, D14). La spec 4 pasa a opcional (`FISC-3`) y se suma la dependencia de la spec 3. Escenarios y tests nuevos. |
| 1.5.0 | 2026-12-06 | **Decisiones del usuario (06/12/2026):** el **aviso de facturado dice siempre el día de entrega**, o desde cuándo se puede retirar, y el proveedor lo puede **compartir por WhatsApp** a un cliente sin PuntoX (D10); **facturar** pasa por la tabla única de estados (`transicionarPedido()`, spec 8, D18), que deja el historial (R2). Falta que el usuario apruebe el texto. |
| 1.5.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.5.2 | 2026-12-16 | **Plan aprobado** (16/12/2026). Correcciones de hecho del relevamiento sobre `36aca98`: §2 desactualizado (el diferido se decide en `crearVenta()`, el backend ya controla `ActivarCtaCte`, los interruptores de stock están en `reglasVenta.ts`, la fase 14 ya existe); la reserva propia se libera al empezar la transacción de la venta (D6); opción para la cuenta corriente sin activar del contra entrega (D3); el link y el aviso salen después del commit y de ARCA (D10); esta spec suma solo `FACTURADO` y T8 (`ENTREGADO` y T9, con las specs 11 y 19). Decisiones de Albano D16 a D20 (PQ1 a PQ5 del plan). |
| 1.5.3 | 2026-12-16 | **Implementada y cerrada** (16/12/2026). Notas de cierre, sin cambiar decisiones: (1) **el servidor no traba los precios del pedido** (D2): el POS los precarga y se cambian con los permisos de siempre; el Líder lo corrigió al validar T04 y `prepararVentaPedido()` no compara precios. (2) Se sumó `GET /api/ventas/clientes?Id=` para que el POS en modo pedido traiga los datos completos del cliente. (3) Por D16, "Pedidos para facturar" (D14) lista los pedidos `PENDIENTE` y también `EN_REVISION` del depósito. (4) Sin `pedidos_b2b:set`, la ruta acepta una caja abierta en la sucursal activa (que tiene que ser el depósito); la ruta del cron no se suma a `permisos-rutas.test.ts`: como las otras tareas, no usa sesión y su test cubre el 401 sin firma. Ver [CHANGELOG](../../../docs/CHANGELOG.md). |

---

## 1. Objetivo

Que el proveedor **facture un pedido en un clic**: "Generar venta" abre el POS con el cliente, los artículos, las cantidades y los precios del pedido. El proveedor ajusta lo que falte, emite la factura y, en la misma operación, se descuenta el stock real, se libera la reserva y el pedido queda **facturado**. La tienda recibe el aviso con el link a su factura.

Además, que la reserva **no quede para siempre**: vence a los días que configure el proveedor, una tarea diaria la libera y el proveedor puede **volver a reservar**.

Con esta spec se cierra la **etapa 1** (`PROV-D18`): la distribuidora invita a sus clientes, publica, recibe pedidos que reservan stock y los factura en un clic. Suma la **fase E2E** de la etapa.

**Para quién:**
- El **proveedor**, que deja de tipear el pedido en el sistema para facturarlo.
- La **tienda**, que se entera de que su pedido se facturó y ve la factura.

**Éxito:** en la bandeja, el PED-000123 de "Almacén Don Pepe" (5 cajas de Coca-Cola, 2 de Sprite, a cuenta corriente) está pendiente. El vendedor toca "Generar venta". Se abre el POS con todo cargado y la forma de pago a cuenta corriente. Como hay 1 caja menos de Sprite, baja esa cantidad a 1 y emite la Factura A, con la percepción. En la misma operación:
- el stock baja 5 y 1;
- se liberan las 7 cajas reservadas;
- la cuenta del cliente queda con la deuda y su vencimiento;
- el pedido pasa a `FACTURADO`.

Al almacén le llega "Tu pedido PED-000123 fue facturado: 6 de 7 cajas", con el link a la factura.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Con la spec 1, la venta se arma en `crearVenta({ …, sucursalId, datos, alConfirmar? })`: `alConfirmar` corre dentro de la transacción y, si falla, no queda nada; ARCA y el aviso de stock bajo corren después. Las rutas usan la sucursal del header `x-sucursal-id`. | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) D3, D4, R9 |
| E2 | Con **puesto de caja separado** (`Configuracion.PuestoCajaSeparado`), una Factura A, B o C queda **diferida**: sin formas de pago, para cobrarla en la caja. | `api/comprobantes/route.ts:282-311` |
| E3 | El backend **no controla** que el cliente tenga la cuenta corriente activa: el POS solo ofrece cuenta corriente si `ActivarCtaCte` (`VentaFooter.tsx:454`). | `services/comprobantes.ts:308`, `VentaFooter.tsx` |
| E4 | Con la spec 3, la venta a cuenta corriente guarda `FechaVencimientoPago` según el plazo del cliente; sin vencimiento, no vence. | [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) R2 |
| E5 | Si ARCA rechaza una factura, el comprobante queda con la factura electrónica rechazada y se corrige con el `PATCH` de hoy. | `api/comprobantes/route.ts:731` |
| E6 | Tareas programadas en `src/app/api/cron/*` con `CRON_SECRET`; Vercel (plan Hobby) las corre **una vez por día** (`vercel.json`). | `src/app/api/cron/suscripciones/route.ts`, `vercel.json` |
| E7 | SPEC-COMP-002: link público del comprobante (`EnlaceComprobante`) y PDF A4. | `src/app/c/[token]` |
| E8 | E2E: fases 0 a 13 en `e2e/journey/` sobre el comercio de prueba (una tienda). | `docs/TESTING.md` |
| E9 | Con la spec 8: `PedidoB2B` (`EN_REVISION`, `PENDIENTE`, `CANCELADO`, `RECHAZADO`), `FechaReserva`, renglones con `CantidadReservada`, `disponibleParaVenta()` y la bandeja. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) |

---

## 3. Alcance

**Incluye:**
- **"Generar venta"** desde el detalle del pedido: el POS en **modo pedido**.
- La venta con `crearVenta()` y un `alConfirmar` que factura el pedido.
- El estado **`FACTURADO`** y lo que guarda el pedido de su venta.
- La **forma de pago según la condición** del pedido.
- El aviso a la tienda con el link a la factura, y la factura en "Mis pedidos".
- El **vencimiento de la reserva**: configuración, tarea diaria, avisos y "volver a reservar".
- La **fase E2E 14** del portal (etapa 1) y el segundo comercio de prueba (el proveedor).

**No incluye:**
- La fecha estimada de entrega (spec 10).
- Entregas, entrega parcial, no entregado y anular el pedido con NC (spec 11).
- El cobro de lo entregado, incluido el contra entrega (spec 11; nota del usuario en el mapa).
- Facturar **varios pedidos en una factura** (Q3).
- Pedidos del preventista (spec 19), salvo facturarlos (D14, D15).
- Emitir NC o devoluciones de un pedido (specs 11, 13 y 25).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Dónde se factura | En el detalle de un pedido `PENDIENTE` o `EN_REVISION`, **"Generar venta"** abre `/ventas?pedido={id}`: el POS en **modo pedido**, con el cliente, los renglones del pedido (con sus precios) y la forma de pago de su condición. La **sucursal activa tiene que ser el depósito del pedido**; si no, el POS lo dice ("Este pedido se factura desde Depósito Central. Cambiá de sucursal") y no deja seguir. | ✅ Aprobada |
| D2 | Qué se puede cambiar | Bajar cantidades (hasta 0, que deja el renglón sin facturar), quitar renglones, **subir cantidades** y **agregar artículos** con el buscador del POS (Q1). Lo agregado o lo que supera lo pedido no tiene reserva: se controla contra el disponible, como cualquier venta. Precios y descuentos, con los permisos de siempre del POS; el artículo agregado toma el precio de la lista del cliente. El tipo de comprobante, como en cualquier venta: factura A, B o C según el cliente, o presupuesto o remito. El cliente no se cambia. | ✅ Aprobada |
| D3 | Forma de pago | Se precarga según la condición y se puede cambiar, con aviso: **`CTA_CTE`**: cuenta corriente por el total, con el vencimiento del plazo del cliente (spec 3; `vencimientoPago: PLAZO_CLIENTE`). **`CONTRA_ENTREGA`**: cuenta corriente **sin vencimiento hasta la entrega** (`vencimientoPago: SIN_VENCIMIENTO`), aunque el cliente no tenga la cuenta corriente activa (`CTA-2`). El cobro se registra al entregar y la spec 11 fija el vencimiento **el día de la entrega** con `fijarVencimientoPago()` (`CTA-4`): **si no paga, la deuda queda en la cuenta corriente, vencida desde el día siguiente** (Q2, cambiada el 05/12/2026). **`ANTICIPADO`**: se cobra en la venta con las formas de pago de siempre. | ✅ Aprobada · contra entrega: ✅ aprobado (06/12/2026) |
| D4 | La venta | `POST /api/comprobantes` recibe `pedidoB2BId`. La ruta valida que el pedido es del comercio de la sesión, que el usuario tiene `pedidos_b2b:set` además de `ventas:set`, el cliente, la sucursal (D1) y los renglones (D2), y llama a `crearVenta()` con el `alConfirmar` de `facturarPedido()`. `crearVenta()` no sabe que viene de un pedido (R7 de la spec 1). | ✅ Aprobada |
| D5 | Qué hace `alConfirmar` | Dentro de la transacción de la venta: pasa el pedido a **`FACTURADO`** (o a `ENTREGADO` si ya se entregó en la calle, D15) solo si está `PENDIENTE` o `EN_REVISION` (actualización condicional; si no, falla y no queda nada: "Este pedido ya fue facturado"); guarda `ComprobanteVentaId`, `FechaFacturacion` y la `CantidadFacturada` de cada renglón; **suma al pedido los artículos agregados** como renglones nuevos (pedido 0, facturado lo vendido, marcados `AgregadoAlFacturar`, con su foto y su precio), para que la tienda vea y reciba lo que se le facturó (spec 12); **libera toda la reserva** del pedido; si estaba en revisión, cuenta como aceptado (`FechaAceptacion`). | ✅ Aprobada |
| D6 | Stock | El control de `crearVenta()` usa `disponibleParaVenta()` **contando la reserva del propio pedido** (spec 8): el pedido no se bloquea con su propia reserva. Desde 1.4.0 (`STOCK-3`, decisión del usuario del 05/12/2026): la venta del pedido llama a `crearVenta()` con **`opciones.descuentaStock: true`** (spec 1, D3), así que **descuenta stock con cualquier comprobante** (factura, presupuesto o remito) y sin mirar los interruptores "descuenta stock" de la configuración, que siguen valiendo para el mostrador. Un artículo que no descuenta stock sigue sin descontar (`STOCK-11`). Es la **única vez** que la mercadería del pedido baja el stock, y la misma transacción libera la reserva (D5). | ✅ Aprobada · `STOCK-3`: ✅ aprobado (06/12/2026) |
| D7 | Lo no facturado | Se libera y **el pedido se cierra**: no queda un saldo pendiente para otra factura (Q3). La tienda lo ve en el detalle (pedido, facturado) y en el aviso. | ✅ Aprobada |
| D8 | Venta diferida | Una venta desde un pedido **nunca es diferida**, aunque el comercio use puesto de caja separado (E2): su forma de pago sale de la condición del pedido (Q4). `crearVenta()` suma en `opciones` (spec 1, D3) `permitirDiferido` (por defecto sí, como hoy). | ✅ Aprobada |
| D9 | Tributos y ARCA | Como en cualquier venta: percepciones e impuestos internos de la spec 4 (cuando esté implementada; mientras tanto, sin percepciones, `FISC-3`), y la autorización en ARCA después de la transacción. Si ARCA la rechaza, el pedido queda `FACTURADO` igual y el comprobante se corrige con el flujo de hoy (E5); mientras no esté autorizada **no admite NC** (`COMP-3`, spec 11). Presupuesto y remito no van a ARCA ni llevan percepciones (`FISC-1`). | ✅ Aprobada |
| D10 | Lo que ve la tienda | Al facturar se crea el **link público** de la factura (SPEC-COMP-002) y se avisa a la tienda: "Tu pedido PED-000123 fue facturado", con lo facturado frente a lo pedido y el link. **Desde 1.5.0 (decisión del usuario, 06/12/2026), el aviso dice siempre el día de entrega** (`FechaEntregaEstimada`, recalculada al facturar, spec 10, D8): "Llega el martes 15/12"; si es para retirar, "Listo para retirar en Casa Central desde el martes 15/12"; sin fecha (fuera de zona y sin días cargados), "Te avisamos el día de entrega". En el detalle del pedido, el proveedor tiene **"Compartir aviso"** por WhatsApp con el mismo texto y el link de la factura, para los clientes que no usan PuntoX (por ejemplo, los del preventista). En "Mis pedidos", el pedido muestra la factura (número, total y link). Solo si el cliente usa PuntoX. Desde 1.4.0 (`COMP-3`): con ARCA habilitado, el aviso y el link salen **cuando la factura está autorizada**. Si ARCA la rechaza, la tienda ve "Facturado: la factura se está corrigiendo", sin link, y el pedido queda con `AvisoFacturaPendiente`; la tarea diaria (D12) manda el aviso cuando la factura ya tiene CAE. Así el núcleo no avisa nada al portal (`SIS-4`). Presupuesto y remito avisan al facturar. | ✅ Aprobada · `COMP-3`: ✅ aprobado (06/12/2026) |
| D11 | Vencimiento de la reserva | `PerfilProveedor.DiasVigenciaReserva` (por defecto 3; 0 = no vence). Al reservar (al enviar, al aceptar o al volver a reservar), el pedido guarda `ReservaVenceEn`: **las 23:59 (hora Argentina) del día** `FechaReserva` + días. Al vencer, se libera la reserva y el pedido **sigue `PENDIENTE`**, con `ReservaVencida` y la leyenda "Reserva vencida". Se puede facturar igual, con el stock que haya, o rechazar (`PROV-N1`). **Nunca vence la reserva de un pedido entregado en la calle** que todavía no se facturó (`STOCK-7`, D12). | ✅ Aprobada |
| D12 | Tarea diaria | `/api/cron/reservas-pedidos`, una vez por día a las 6:00 (hora Argentina), con `CRON_SECRET`: libera las reservas vencidas, de forma **idempotente** (solo pedidos con `ReservaVencida = false` y vencimiento cumplido, marcándolos en la misma transacción), y avisa a proveedor y tienda. En la misma corrida avisa al proveedor de las reservas que **vencen ese día**. Como Vercel corre una vez por día, se mide en días, no en horas (Q5). Desde 1.4.0: **no libera** la reserva de un pedido con `EntregadoEnCalle` sin facturar (la mercadería ya la tiene el cliente): lo muestra como **"Entregado sin facturar hace N días"** en Caja › Cobros y en el panel del preventista (spec 18), y avisa al proveedor desde el día siguiente (`STOCK-7`). También manda los avisos de factura pendientes de D10. | ✅ Aprobada · `STOCK-7` y avisos: ✅ aprobado (06/12/2026) |
| D13 | Volver a reservar | En un pedido `PENDIENTE` con la reserva vencida, "Volver a reservar" reserva lo disponible de cada renglón (lo que falta queda "a reponer", como al aceptar en la spec 8) y calcula un nuevo vencimiento. | ✅ Aprobada |
| D14 | Facturar desde la caja | **Caja › Cobros** suma **"Pedidos para facturar"**: los pedidos `PENDIENTE` cuyo depósito es la sucursal de la caja, con cliente, origen (Marketplace, interno o preventista), total, condición de pago y las marcas **"Entregado"**, **"Entregado sin facturar hace N días"** (`STOCK-7`) y **"Cobró Juan: $24.000, recibo a rendir"** (spec 20). **"Facturar"** abre el POS en modo pedido (D1) y sigue D2 a D10. Desde la caja alcanza con `ventas:set` y la caja abierta **de la sucursal del depósito** (`CAJA-3`), sin `pedidos_b2b:set` (D4). La bandeja de pedidos sigue igual. Así, lo que toma la calle lo factura y cobra quien tiene la caja abierta (decisión del usuario, 05/12/2026). | ✅ Confirmada (05/12/2026) · marcas y caja de la sucursal: ✅ aprobado (06/12/2026) |
| D15 | Pedido entregado en la calle | Si el pedido tiene `EntregadoEnCalle` (spec 19, D9):<br>• se factura **con las cantidades entregadas**: no se agregan artículos ni se cambian cantidades (excepción a D2);<br>• la forma de pago es **cuenta corriente por el total**, con cualquier condición: lo que se cobró al entregar ya tiene su **recibo a rendir** (spec 20, `CALLE-2`) y la plata entra en la caja al recibir la rendición (`CAJA-7`), no al facturar. `alConfirmar` aplica esos recibos a la factura con `resolverCobrosEnEspera()` (spec 3, D10; `CTA-3`). Lo que quede sin cobrar vence **el día de la entrega** (`vencimientoPago: FECHA` con `FechaEntregaCalle`), salvo con condición `CTA_CTE`, que usa el plazo del cliente (`CTA-5`);<br>• `alConfirmar` pasa el pedido directo a **`ENTREGADO`**, no a `FACTURADO`, así no aparece en "Para entregar" (spec 11);<br>• el pedido ya tiene su **remito de entrega** (spec 19, D14), que no movió stock: el stock baja acá, una sola vez, y el detalle del pedido muestra el remito y la factura juntos. | ✅ Confirmada (05/12/2026) · cobros a rendir y vencimiento: ✅ aprobado (06/12/2026) |
| D16 | Facturar en revisión (1.5.2) | T8 también desde `EN_REVISION` (flujo-y-reglas 1.6.2): "Generar venta" aparece en `PENDIENTE` y `EN_REVISION`, y facturar un pedido en revisión guarda `FechaAceptacion`. | ✅ Aprobada (16/12/2026) |
| D17 | Lo que depende de specs futuras (1.5.2) | D15, R10, R11 y T9 (entregado en la calle, recibos a rendir, "Entregado sin facturar") quedan para las specs 19, 20 y 22, que los suman en `facturarPedido.ts`, la tarea diaria y Caja › Cobros. D14 se hace ahora sin las marcas de la calle. Hasta la spec 10 el aviso dice "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega" o, para retirar, "Listo para retirar en Casa Central"; la spec 10 suma la fecha en el mismo texto. | ✅ Aprobada (16/12/2026) |
| D18 | Test de concurrencia (1.5.2) | Se amplía `pedidos.concurrent.test.ts` (`PEDIDOS_DB_TESTS=1`): dos facturaciones simultáneas del mismo pedido dejan una venta; la tarea de reservas corrida dos veces a la vez libera una sola vez; si la venta falla, el pedido sigue `PENDIENTE` con su reserva y sin movimiento de stock. | ✅ Aprobada (16/12/2026) |
| D19 | Forma de pago cambiada (1.5.2) | El POS precarga la de la condición; si se cambia, avisa "La condición del pedido es Cuenta corriente" y deja seguir. El servidor acepta cualquier forma válida con las reglas de siempre; la cuenta corriente sin activar vale solo para un pedido `CONTRA_ENTREGA`. El vencimiento sale de la condición cuando hay una parte en cuenta corriente. | ✅ Aprobada (16/12/2026) |
| D20 | E2E (1.5.2) | La fase 14 suma "Generar venta" con un renglón reducido y un artículo agregado (stock, reserva en 0, la tienda ve "Facturado", lo facturado frente a lo pedido y el link) y "Volver a reservar" en un pedido con la reserva vencida. El comprobante es el de la fase 8. | ✅ Aprobada (16/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  // ...estados de la spec 8
  FACTURADO
}

model PerfilProveedor {
  // ...campos de las specs 2 y 8
  DiasVigenciaReserva Int @default(3) // 0 = no vence
}

model PedidoB2B {
  // ...campos de la spec 8
  ReservaVenceEn     DateTime?
  ReservaVencida     Boolean   @default(false)
  ComprobanteVentaId BigInt?   @unique
  FechaFacturacion   DateTime?
  /// La factura todavía no tiene CAE: el aviso a la tienda sale después (D10, 1.4.0)
  AvisoFacturaPendiente Boolean @default(false)

  @@index([Estado, ReservaVencida, ReservaVenceEn])
}

model DetallePedidoB2B {
  // ...campos de la spec 8
  CantidadFacturada  Decimal @default(0) @db.Decimal(18, 2)
  /// Renglón que no estaba en el pedido y se sumó al facturar (D2, D5)
  AgregadoAlFacturar Boolean @default(false)
}
```

Relación de `PedidoB2B` con `Comprobante`. La migración no toca datos.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `POST /api/comprobantes` (existente) | — | `ventas:set` + `pedidos_b2b:set` si trae `pedidoB2BId` | Recibe `pedidoB2BId` opcional (D4). Sin él, todo igual que hoy. |
| `/api/portal-proveedor/pedidos` (spec 8) | GET · PATCH | `pedidos_b2b:get` / `:set` | El detalle suma la venta y la reserva; `?paraVenta=true` devuelve lo que el POS precarga. `PATCH` suma la acción `VOLVER_A_RESERVAR` (D13). |
| `/api/marketplace/pedidos` (spec 8) | GET | `marketplace:get` | Suma la factura del pedido: número, total, link y cantidades facturadas (D10). |
| `/api/cron/reservas-pedidos` | GET | `CRON_SECRET` | La tarea diaria (D12). Se suma a `vercel.json` a las `0 9 * * *` (6:00 en Argentina). |
| `/api/portal-proveedor/perfil` (spec 2) | — | Administrador | Suma `DiasVigenciaReserva`. |
| `/api/caja/pedidos-para-facturar` | GET | `caja:get` | Pedidos `PENDIENTE` del depósito de la sucursal activa, con las marcas de la calle (D14). |
| `POST /api/comprobantes` (desde la caja) | — | `ventas:set` con la caja abierta | Con `pedidoB2BId`, cuando se factura desde Caja › Cobros (D14). |

Los cambios van a [docs/API.md](../../../docs/API.md). La ruta del cron se suma a `permisos-rutas.test.ts` como pública con secreto, igual que las otras tareas.

### 5.3 Reglas

1. **R1 — Una sola transacción:** la factura, el descuento de stock, la liberación de la reserva y el paso a `FACTURADO` se confirman juntos o no se confirma nada (regla 6 de §8.3).
2. **R2 — Una venta por pedido:** `ComprobanteVentaId` es único y la transición es condicional; dos usuarios que facturan el mismo pedido a la vez generan una sola venta. Desde 1.5.0 la transición la hace `transicionarPedido()` con la acción `FACTURAR` (T8 o T9 de la tabla única, spec 8, D18), en la transacción de la venta, y queda en el historial con la factura.
3. **R3 — Pedido y venta coinciden:** el cliente de la venta es el del pedido y la sucursal, su depósito. Todo artículo vendido queda en un renglón del pedido (los agregados, marcados), con su `CantidadFacturada` igual a lo vendido; un renglón del pedido que no se vendió queda con 0.
4. **R4 — Reserva en cero al facturar:** después de facturar, el pedido no tiene nada reservado y `CantidadReservada` del depósito bajó exactamente lo que el pedido tenía.
5. **R5 — Vencimiento idempotente:** la tarea no libera dos veces el mismo pedido aunque corra dos veces (regla 7 de §8.3).
6. **R6 — Cada lado lo suyo:** el proveedor factura solo sus pedidos; la tienda ve solo la factura de sus pedidos, por su link público.
7. **R7 — El POS sin pedido no cambia:** una venta sin `pedidoB2BId` se comporta exactamente como hoy, incluida la venta diferida.
8. **R8 — Fechas en hora Argentina:** el vencimiento y la tarea usan `rangoFechas.ts`.
9. **R9 — El pedido descuenta con cualquier comprobante (1.4.0, `STOCK-3`):** factura, presupuesto o remito bajan el stock del depósito una sola vez, al facturar, con la configuración como esté. El mostrador sigue con la configuración.
10. **R10 — Los recibos del pedido, en la misma transacción (1.4.0, `CTA-3`):** al facturar un pedido entregado en la calle, sus recibos a rendir quedan aplicados a la factura dentro de la transacción de la venta; si algo falla, no queda ni la factura ni la imputación.
11. **R11 — Lo entregado no se libera (1.4.0, `STOCK-7`):** la tarea de reservas nunca libera un pedido con `EntregadoEnCalle` sin facturar.

### 5.4 Interfaz

**Proveedor**
- **Detalle del pedido:** botón **"Generar venta"** (en `PENDIENTE` y `EN_REVISION`); en `FACTURADO`, la factura con su link, lo pedido frente a lo facturado y quién facturó. Con la reserva vencida: la leyenda "Reserva vencida el 05/12" y **"Volver a reservar"**.
- **Bandeja:** pestaña "Facturados"; en "Pendientes", la columna "Reserva vence" y un filtro "Por vencer hoy".
- **POS en modo pedido:** franja arriba "Facturando el pedido PED-000123 de Almacén Don Pepe · Cuenta corriente", renglones con "pedido: 2" al lado de la cantidad, los agregados marcados "Agregado", el buscador de artículos de siempre, cliente fijo y "Salir del pedido" (vuelve al detalle sin facturar).
- **Perfil comercial:** "Días de vigencia de la reserva".

**Caja (1.2.0)**
- **Caja › Cobros**, pestaña **"Pedidos para facturar"** (D14): los pedidos del depósito con las marcas "Entregado" y lo cobrado en la calle, y "Facturar". En un pedido entregado, el POS muestra "Entregado por Juan el 05/12: se factura lo entregado · Cobrado en la calle: $24.000 (recibo a rendir)", las cantidades fijas y la forma de pago en cuenta corriente (D15).

**Tienda**
- **Mis pedidos:** estado "Facturado", la factura con su link, lo facturado frente a lo pedido y los artículos agregados por el proveedor; "Reserva vencida" cuando corresponda; "Facturado: la factura se está corrigiendo" mientras ARCA no la autorice (D10).

---

## 6. Criterios de aceptación

```gherkin
Feature: Generar la venta desde el pedido

  Scenario: Facturar un pedido
    Given el pedido PED-000123 PENDIENTE de 5 cajas de Coca-Cola y 2 de Sprite, a cuenta corriente, con todo reservado
    When el vendedor toca "Generar venta", baja Sprite a 1 y emite la Factura A
    Then el stock del depósito baja 5 y 1
    And la reserva del pedido queda en 0 y CantidadReservada baja 7
    And el pedido queda FACTURADO con la factura y las cantidades facturadas
    And la cuenta del cliente se debita con el total, con el vencimiento de su plazo
    And la tienda recibe "Tu pedido PED-000123 fue facturado" con el link a la factura

  Scenario: Si la venta falla, nada cambia
    Given un pedido PENDIENTE
    When la venta falla dentro de la transacción
    Then el pedido sigue PENDIENTE con su reserva, y no hay factura ni movimiento de stock

  Scenario: Facturar dos veces
    When dos usuarios generan la venta del mismo pedido a la vez
    Then se crea una sola venta y el otro ve "Este pedido ya fue facturado"

  Scenario: Otra sucursal activa
    Given el depósito del pedido es "Depósito Central" y la sucursal activa es "Local Centro"
    Then el POS muestra "Este pedido se factura desde Depósito Central. Cambiá de sucursal" y no deja facturar

  Scenario: Agregar un artículo al facturar
    Given el pedido de 5 cajas de Coca-Cola, todas reservadas
    When el vendedor agrega 2 cajas de Fanta y sube la Coca-Cola a 6
    Then la venta controla la Fanta y la sexta caja contra el disponible
    And el pedido suma el renglón de Fanta marcado "Agregado", con pedido 0 y facturado 2
    And la Coca-Cola queda con pedido 5 y facturado 6
    And la tienda ve los dos cambios en el aviso y en "Mis pedidos"

  Scenario: El pedido cuenta con su propia reserva
    Given 5 cajas en stock, todas reservadas por este pedido
    When se factura
    Then el control de stock pasa

  Scenario: Contra entrega
    Given un pedido CONTRA_ENTREGA de un cliente sin cuenta corriente activa
    When se factura el 01/12
    Then la venta va a cuenta corriente sin fecha de vencimiento
    And no suma a la deuda vencida mientras no se entregue
    And si se entrega el 03/12 sin pagar (spec 11), vence el 03/12 y desde el 04/12 figura vencida

  Scenario: Anticipado
    Given un pedido ANTICIPADO
    Then el POS pide las formas de pago de siempre y la caja registra el cobro

  Scenario: Puesto de caja separado
    Given el comercio usa puesto de caja separado
    When factura un pedido
    Then la venta no queda diferida
    And una venta del POS sin pedido sigue quedando diferida

  Scenario: Pedido en revisión
    When se genera la venta de un pedido EN_REVISION
    Then queda FACTURADO y cuenta como aceptado

  Scenario: Vence la reserva
    Given vigencia de 3 días y un pedido que reservó el 02/12
    When corre la tarea del 06/12 a las 6:00
    Then se libera la reserva, el pedido sigue PENDIENTE con "Reserva vencida"
    And el proveedor y la tienda reciben el aviso

  Scenario: La tarea corre dos veces
    When la tarea corre dos veces el mismo día
    Then la reserva se libera una sola vez

  Scenario: Aviso del día
    Given una reserva que vence hoy a las 23:59
    When corre la tarea de hoy
    Then el proveedor recibe "1 pedido con la reserva por vencer hoy"

  Scenario: Volver a reservar
    Given un pedido con la reserva vencida y 3 de 5 cajas disponibles
    When el proveedor toca "Volver a reservar"
    Then se reservan 3, 2 quedan a reponer, y hay un nuevo vencimiento

  Scenario: Sin vencimiento
    Given vigencia 0
    Then las reservas no vencen

  Scenario: El POS sin pedido
    When se hace una venta común en el POS
    Then todo funciona igual que hoy

  Scenario: Facturar desde la caja
    Given un pedido PENDIENTE del Depósito Central
    And la cajera tiene la caja abierta en el Depósito Central, con ventas:set y sin pedidos_b2b:set
    Then lo ve en Caja › Cobros, "Pedidos para facturar", y lo factura

  Scenario: Pedido entregado en la calle
    Given un pedido contra entrega de $30.000 entregado en el momento por Juan el 05/12, con un recibo a rendir de $24.000
    When la cajera lo factura desde Caja › Cobros el 06/12
    Then la factura va a cuenta corriente por $30.000 y las cantidades no se pueden cambiar
    And el recibo de $24.000 queda aplicado a esa factura, que figura "Pago parcial: faltan $6.000"
    And los $6.000 vencen el 05/12
    And la caja no recibe plata al facturar: los $24.000 entran con la rendición de Juan
    And el pedido queda ENTREGADO y no aparece en "Para entregar"

  Scenario: Presupuesto en un pedido (1.4.0)
    Given "El presupuesto descuenta stock" está apagado y un pedido de 5 cajas reservadas
    When se factura con presupuesto
    Then el stock del depósito baja 5 y la reserva queda en 0
    And un presupuesto del mostrador sigue sin descontar stock

  Scenario: La factura no descuenta en la configuración
    Given "La factura descuenta stock" está apagado
    When se factura un pedido de 5 cajas con Factura B
    Then el stock del depósito baja 5

  Scenario: Entregado sin facturar
    Given un pedido entregado en la calle el 02/12, sin facturar, con la reserva vencida el 05/12
    When corre la tarea del 06/12
    Then la reserva no se libera
    And Caja › Cobros muestra "Entregado sin facturar hace 4 días"

  Scenario: ARCA rechaza la factura del pedido
    Given ARCA está habilitado y rechaza la factura del pedido
    Then el pedido queda FACTURADO y la tienda ve "Facturado: la factura se está corrigiendo", sin link
    And cuando la factura queda autorizada, la tarea diaria le manda el aviso con el link

  Scenario: Caja abierta en otra sucursal
    Given la cajera tiene la caja abierta en Local Centro y el pedido es del Depósito Central
    When cambia al Depósito Central y quiere facturar
    Then ve "Tu caja está abierta en Local Centro: cambiá a esa sucursal" y no factura
    And el pedido lo factura quien tenga la caja abierta en el Depósito Central

  Scenario: El aviso dice el día de entrega (1.5.0)
    Given el pedido PED-000123 de Almacén Don Pepe tiene fecha de entrega el martes 15/12
    When la caja lo factura
    Then la tienda recibe "Tu pedido PED-000123 fue facturado. Llega el martes 15/12" con lo facturado y el link

  Scenario: Compartir el aviso a un cliente sin PuntoX (1.5.0)
    Given Kiosco Sur no usa PuntoX y su pedido se facturó con entrega el miércoles 16/12
    When el proveedor toca "Compartir aviso"
    Then se abre WhatsApp con "Distribuidora Norte: tu pedido PED-000124 fue facturado. Llega el miércoles 16/12" y el link de la factura
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/pedidos/facturarPedido.test.ts`) | `alConfirmar`: transición condicional, cantidades facturadas, renglones agregados y cantidades mayores a lo pedido, liberación de la reserva (R4), coincidencia de pedido y venta (R3). 1.4.0: `descuentaStock: true` con los tres comprobantes y la configuración apagada (R9); las opciones de vencimiento por condición; recibos aplicados con `resolverCobrosEnEspera()` (R10); `AvisoFacturaPendiente` según la respuesta de ARCA. |
| Unitario (`src/lib/pedidos/vencimiento.test.ts`) | `ReservaVenceEn` en hora Argentina, vigencia 0, selección de vencidas y por vencer, cambio de mes. 1.4.0: excluye los entregados en la calle sin facturar (R11) y arma "Entregado sin facturar hace N días"; selecciona los avisos de factura pendientes con CAE. |
| Integración (base de prueba) | Una venta por pedido con dos intentos simultáneos (R2); la tarea idempotente (R5); si la venta falla, nada cambia (R1). |
| API (`comprobantes/route.test.ts`, se amplía) | Con `pedidoB2BId`: permisos, pedido de otro comercio, sucursal distinta, cantidades, forma de pago por condición, sin diferido. Sin él, igual que hoy (R7). |
| API (`caja/pedidos-para-facturar`, 1.2.0) | Solo los pedidos del depósito de la caja, de su comercio; permisos; facturar desde la caja sin `pedidos_b2b:set`; un pedido entregado en la calle pasa a `ENTREGADO` con las cantidades fijas (D14, D15). |
| API (`portal-proveedor/pedidos`, `marketplace/pedidos`, `cron/reservas-pedidos`) | Detalle con la venta, "volver a reservar", la factura en la tienda, el secreto del cron. |
| Componente | POS en modo pedido (franja, "pedido: N" al lado de la cantidad, renglones agregados marcados, aviso de sucursal); detalle con la factura y la reserva vencida. |
| **E2E — fase 14 "Portal de proveedores, etapa 1"** (`e2e/journey/13-portal-proveedores.spec.ts`, nuevo) | Con un **segundo comercio de prueba de tipo proveedor**, creado por el superadmin en la fase 0: invitar a un cliente → la tienda de prueba acepta → publicar dos artículos → la tienda arma el carrito, llega al mínimo y envía → la reserva se ve en el POS del proveedor → "Generar venta" con un renglón reducido y un artículo agregado → la tienda ve el pedido facturado y el link. El comprobante es el mismo tipo que usa la fase 8. Toca el POS: corre la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/pedidos src/lib/ventas src/app/api/comprobantes src/app/api/portal-proveedor src/app/api/marketplace src/app/api/cron
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # FACTURADO, vencimiento, venta del pedido y AvisoFacturaPendiente (la aplica el líder)
npx playwright test e2e/journey --workers=1   # las 15 fases
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_pedidos_venta` | §5.1. |
| `src/lib/pedidos/facturarPedido.ts` (nuevo) | Validación de la venta del pedido y su `alConfirmar` (D4, D5, D7). |
| `src/lib/pedidos/vencimiento.ts` (nuevo) | Vencimiento, selección y volver a reservar (D11 a D13). |
| `src/lib/ventas/crearVenta.ts` | Opción `permitirDiferido` (D8) y el disponible con la reserva propia (D6). |
| `src/app/api/comprobantes/route.ts` | `pedidoB2BId` (D4). |
| `src/app/api/cron/reservas-pedidos/route.ts` (nuevo), `vercel.json` | D12. |
| POS (`VentasScreen.tsx`, `VentaFooter.tsx`, `VentaGrid.tsx` y su store) | Modo pedido. |
| Detalle y bandeja de pedidos del proveedor, "Mis pedidos" de la tienda, perfil | Interfaz. |
| `e2e/global-setup.ts`, `e2e/journey/13-portal-proveedores.spec.ts`, `e2e/journey/README-fase-14.md` (nuevos o ampliados) | Fase E2E 14. |
| `docs/TESTING.md`, `e2e/journey/README.md`, `docs/API.md`, `docs/modules/ventas.md`, documento del portal | Documentación (las 14 fases pasan a 15). |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Lo propio del pedido vive en `src/lib/pedidos/` y entra a la venta solo por `alConfirmar` y la validación de la ruta (R7 de la spec 1). Textos en lenguaje simple ("Facturando el pedido…", "Reserva vencida", "Volver a reservar").

---

## 11. Límites

- **Siempre:** la factura y el pedido en la misma transacción (R1); el test de dos facturaciones simultáneas; la fase E2E 14 y la suite completa al cerrar; probar que el POS sin pedido no cambia (R7).
- **Preguntar antes:** facturar varios pedidos juntos; cambiar el horario de la tarea o pasarla a varias veces por día.
- **Nunca:** marcar un pedido `FACTURADO` fuera de la transacción de la venta; dejar reserva en un pedido facturado; que la tarea libere dos veces.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | En el POS en modo pedido, ¿se pueden **agregar** artículos que no estaban en el pedido? | **Sí** (decisión del usuario): se pueden agregar artículos y subir cantidades. Lo agregado no tiene reserva y se suma al pedido como renglón marcado, para que la tienda lo vea y lo reciba (D2, D5). |
| Q2 | La venta **contra entrega**, ¿cómo queda hasta que se cobra? | **A cuenta corriente, sin vencimiento**, aunque el cliente no tenga la cuenta corriente activa (decisión del usuario). Si no paga al entregar, **queda en la cuenta corriente** como deuda, sin vencimiento: no aparece como vencida ni bloquea pedidos (D3). **Cambiada el 05/12/2026 (Q9):** sin vencimiento hasta la entrega, y vence el día de la entrega. |
| Q3 | Si se factura menos de lo pedido, ¿queda el resto pendiente para otra factura? | **No: el pedido se cierra** y lo que no se facturó se libera. Es lo que pasa en el rubro (la tienda vuelve a pedir lo que falte) y evita pedidos a medio facturar. Facturar varios pedidos juntos o partir un pedido en dos facturas queda para después. |
| Q4 | Si el proveedor usa **puesto de caja separado**, ¿la venta del pedido queda diferida para cobrarla en caja? | **No**: la forma de pago ya la define la condición del pedido (cuenta corriente, contra entrega o anticipado). Diferirla obligaría a pasar por la caja una venta que no se cobra ahí. |
| Q5 | La reserva vence "a los N días": ¿se mide en horas o en días? | **En días**: vence a las 23:59 del último día, y la tarea de las 6:00 la libera. Vercel corre las tareas una vez por día en el plan actual, y "vence el jueves" es más claro para todos que "vence en 72 horas". |

### 12.2 Decididas con el usuario (05/12/2026)

Q6 y Q7 se aprobaron como se propusieron.

| # | Pregunta | Decisión |
|---|---|---|
| Q6 | ¿Qué pedidos aparecen en **Caja › Cobros**? | **Todos los pendientes del depósito de esa caja**, del Marketplace, internos o del preventista, porque los factura y cobra quien tiene la caja abierta. La bandeja de pedidos sigue para la administración. |
| Q7 | Un pedido **entregado en la calle**, ¿se puede corregir al facturarlo? | **No**: se factura lo entregado. Si el preventista se equivocó, se corrige con una NC o una venta aparte, como cualquier factura. |

### 12.3 De la revisión del flujo completo (05/12/2026)

Las decidió el usuario; falta que apruebe el texto de esta versión.

| # | Pregunta | Decisión |
|---|---|---|
| Q8 | Un pedido facturado con **presupuesto o remito**, con "descuenta stock" apagado en la configuración, liberaba la reserva sin bajar el stock: la mercadería salía y el stock seguía igual. ¿Qué hace un pedido? | **En un pedido siempre descuenta**, con factura, presupuesto o remito y sin mirar la configuración, que sigue valiendo para el mostrador (D6, `STOCK-3`). Para corregirlos hace falta la devolución no fiscal (spec 25). |
| Q9 | ¿Cuándo vence la deuda del **contra entrega**? (reemplaza la Q2) | **El día de la entrega**: se factura sin vencimiento y la spec 11 lo fija al entregar; desde el día siguiente cuenta como deuda vencida (D3, `CTA-4`). |
