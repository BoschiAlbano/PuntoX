# Módulo: entregas, hoja de carga y cobro de lo entregado

> **Spec:** [SPEC-PROV-008](../../Specs/portal-proveedores/entregas-hoja-carga/spec.md) (v1.5.4), cerrada el 18/12/2026, la spec 11 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md) (paso 11). Las reglas con código (`CAJA-6`, `STOCK-6`, `CTA-7`…) están en [flujo-y-reglas.md](../../Specs/portal-proveedores/flujo-y-reglas.md).

El proveedor toma los pedidos **facturados** ([pedidos-b2b.md](pedidos-b2b.md)), arma la **carga**, imprime la **hoja de carga** y, al volver, marca cada **parada**: entregado, entregado parcial o no entregado. En el mismo paso registra el **cobro**, aplicado a la factura del pedido. Lo que el cliente pasa a buscar se **entrega en el local**, sin carga.

**Para quién:** la administración y el depósito del proveedor. La tienda ve el resultado y el estado de pago en "Mis pedidos".

## 1. Circuito

1. **Para entregar:** los pedidos `FACTURADO` y `NO_ENTREGADO` con reparto, con su fecha, zona, bultos, condición y **monto a cobrar** (lo pendiente de su factura; 0 si es anticipado).
2. **Armar carga:** número propio por comercio, fecha, zona, vehículo y chofer. Los pedidos pasan a `EN_REPARTO` y las paradas arrancan ordenadas por localidad y dirección. Si la fecha de la carga es distinta de la del pedido, el pedido toma la nueva y la tienda ve "Tu pedido PED-000123 llega el …".
3. **Hoja de carga:** total por artículo (por rubro o por ubicación) y las paradas con "Cobrar $…". Se imprime en A4 (PDF) o en ticket de 80 mm.
4. **"Salió":** la carga pasa de `ARMADO` a `EN_CURSO` y ya no se le suman, quitan ni ordenan pedidos.
5. **Marcar las paradas**, de a una o desde "Cerrar carga". Con la última, la carga queda `CERRADO` sola.

## 2. Reglas

1. **Una parada, una transacción (R1):** cantidades, NC o devolución, baja, cobro, vencimiento, estado del pedido y eventos se guardan juntos o no queda nada. Una parada que falla no frena a las demás.
2. **Se marca una sola vez (R9):** si dos personas la marcan a la vez, gana una y la otra recibe 409 "Ya estaba marcada por …". Lo mismo para entregar en el local y para resolver un pendiente de la caja.
3. **Estados:** los cambia solo `transicionarPedido()`, con las filas T11 a T17 y T13b de la [tabla única](../../Specs/portal-proveedores/flujo-y-reglas.md).
4. **Entregado parcial:** lleva la cantidad entregada y el motivo de cada diferencia. Por la diferencia se emite la **NC**, o la **devolución** si el pedido se facturó con presupuesto o remito, en el depósito del pedido y a cuenta corriente. La mercadería vuelve al stock; con motivo rotura o vencido, además se da de baja ("Rotura en reparto" o "Vencido en reparto"). Las cantidades se comparan y suman a 3 decimales (SPEC-STOCK-002): 0,350 de 0,355 deja una diferencia de 0,005.
5. **No entregado:** con motivo. El pedido vuelve a "Para entregar" y puede ir en otra carga, que guarda su propia parada.
6. **Cobro (D8, R4):** efectivo, transferencia o cheque (medio y monto, como en Cuentas corrientes). Se aplica a la factura hasta lo que debe **después de la NC**; lo que sobra es un segundo recibo sin factura, que va a la deuda más vieja. Lo no cobrado queda en la cuenta corriente del cliente.
7. **Contra entrega (R10):** al entregar, la factura vence ese mismo día. Un no entregado no toca el vencimiento.
8. **Caja del depósito (D15, D26):** la NC y el cobro usan la caja abierta del depósito del pedido y piden `ventas:set`. Si quien marca no puede usarla, la parada se marca igual y queda un **pendiente para la caja**. También queda pendiente la NC de una factura sin CAE ("Esperando ARCA").
9. **ARCA (D24):** la NC se envía después del commit. Si ARCA la rechaza, la parada conserva su resultado y la NC queda sin CAE, para reintentar desde Facturación electrónica.
10. **Corregir una parada (D21):** la deshace y el pedido vuelve a `EN_REPARTO`. Solo con la carga en curso, si la parada no generó NC, devolución, cobro ni pendiente, y si el pedido sigue en el estado que dejó esa parada. Si después se entregó en el local o salió en otra carga, responde 409.
11. **Entregar en el local (D18, R12, R13):** para un pedido `FACTURADO` o `NO_ENTREGADO`, aunque sea con reparto. Aplica las mismas reglas que una parada, sin "No entregado" y con "Retiró" opcional. Un pedido en una carga se quita antes (409), y uno para retirar no entra en una carga (409).
12. **Anular (D7, D27):** un pedido facturado que no salió, o no entregado, se acredita por lo que quede sin acreditar y pasa a `ANULADO`.
13. **Enviar a entregas (D13, D28, D29):** desde el detalle de una factura, presupuesto o remito del POS a un cliente identificado. Crea un pedido interno ya facturado, uno solo por comprobante, sin avisar a la tienda.
14. **Recepción de la tienda (D17, D19; [SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md) D22):** `recepcionDeLaTienda()` lee lo que confirmó la tienda (`null` si todavía no confirmó). Con la recepción confirmada, la parada no se puede marcar "No entregado" (409); la hoja y la pantalla de la parada muestran "La tienda confirmó 3 de 4" y el formulario abre con sus cantidades y motivos precargados. Si el proveedor marca entregado más de lo que contó la tienda, la parada deja la diferencia `INFORMADA` con el evento `DIFERENCIA_INFORMADA` y avisa al proveedor; la resuelve "Aceptar con NC" o "Rechazar" en el pedido (`src/lib/pedidos/diferencias.ts`). Ver [recepcion-tienda.md](recepcion-tienda.md).
15. **Desde el teléfono del repartidor** ([SPEC-CALLE-003](../../Specs/portal-proveedores/calle-reparto-caja/spec.md)): usa el mismo `marcarParada()`, en modo calle. Nunca usa una caja: la NC queda pendiente para la caja y el cobro, a rendir. El pedido muestra quién la marcó y la foto o la firma. Con el cobro anulado, la parada se puede corregir.
16. **Chofer:** un repartidor, que ve la carga en su teléfono, o un nombre de afuera. Se cambia hasta que la carga se cierra.

### Cobros simultáneos

El bloqueo de la caja es compartido: dos cobros en la misma caja no se esperan entre sí. Por eso una entrega con cobro llama a `bloquearContador()` (la numeración de recibos del comercio) **antes** de emitir la NC y de leer lo que debe la factura. Así ve los cobros ya registrados y toma los bloqueos en el mismo orden que un cobro suelto: numeración de recibos y después la fila de la caja. Al tocar `parada.ts` o `pendientes.ts` hay que conservar ese orden.

`corregirParada()` bloquea la carga antes de leer la parada, para que la carga no se cierre con una parada que vuelve a "Pendiente".

## 3. Datos (Prisma)

Migración `20261217180000_entregas`:

- **`Reparto`** (la carga): `Numero` único por comercio (`PerfilProveedor.UltimoNumeroCarga`), fecha, depósito, zona, vehículo, chofer y `Estado` (`ARMADO`, `EN_CURSO`, `CERRADO`).
- **`ParadaReparto`**: pedido, orden, `Resultado`, motivo, `NotaCreditoId`, `CobroId`, quién la marcó y cuándo.
- **`PendienteCaja`**: `NC_POR_EMITIR` o `COBRO_POR_REGISTRAR`, con los `Datos` para resolverlo, el depósito y el comprobante que lo resolvió.
- **`PedidoB2B`**: `RepartoId`, `FechaEntrega`, `UsuarioEntregaId`, `NotaCreditoId`, `EntregaEnLocal` y `RetiroNombre`. **`DetallePedidoB2B`**: `CantidadEntregada` y `MotivoDiferencia`.
- **`BajaArticulo`**: `UsuarioId` y `ResponsableUsuarioId`.

## 4. Código

| Archivo | Qué |
|---|---|
| `src/lib/entregas/carga.ts` | Listas, armar, agregar, quitar, ordenar, "Salió", cierre automático y montos a cobrar |
| `src/lib/entregas/hoja.ts`, `pdf/HojaCargaA4.tsx`, `pdf/htmlTicketHoja.ts` | Total por artículo, paradas e impresión |
| `src/lib/entregas/parada.ts` | `marcarParada()`, `corregirParada()` y `entregarEnLocal()` |
| `src/lib/entregas/pendientes.ts`, `anular.ts`, `fiscalNc.ts` | Pendientes para la caja, anulación y envío de la NC a ARCA |
| `src/lib/stock/bajas.ts` | `registrarBaja()`, del núcleo: no sabe de pedidos |
| `src/lib/pedidos/estadoPago.ts` | "Pagada", "Pago parcial: faltan $…" o "Pendiente" (se calcula, no se guarda) |

## 5. API

Detalle en [API.md](../API.md).

| Ruta | Métodos | Permiso |
|---|---|---|
| `/api/portal-proveedor/entregas` | GET | `entregas:get` |
| `/api/portal-proveedor/entregas/cargas` | GET · POST · PATCH | `entregas:get` / `entregas:set` |
| `/api/portal-proveedor/entregas/cargas/[id]/imprimir` | GET | `entregas:get` |
| `/api/portal-proveedor/entregas/repartidores` | GET | `entregas:get` |
| `/api/portal-proveedor/entregas/paradas` | PATCH | `entregas:set` |
| `/api/portal-proveedor/entregas/local` | POST | `entregas:set` |
| `/api/portal-proveedor/pedidos/desde-factura` | POST | `entregas:set` |
| `/api/portal-proveedor/pedidos` con `ANULAR` | PATCH | `pedidos_b2b:set` + `ventas:set` |
| `/api/caja/pendientes-entregas` | GET · PATCH | `caja:get` / `ventas:set` |

## 6. Pantallas

- **Proveedor › Entregas** (`/portal-proveedor/entregas`): "Para entregar", "Para retirar" y "Cargas".
- **Detalle de la carga** (`/portal-proveedor/entregas/cargas/[id]`): total por artículo, paradas, imprimir, "Salió" y "Cerrar carga", con los totales por medio (efectivo a rendir, transferencias y cheques). Esos totales cuentan lo cobrado **desde esa pestaña del navegador**: el servidor guarda cada recibo, pero no los agrupa por carga.
- **Detalle del pedido:** tarjeta "Entrega y cobro", "Entregar en el local", "Anular pedido" y los pendientes para la caja.
- **Caja › Cobros › "Pendientes de entregas"** y **"Enviar a entregas"** en el detalle del comprobante (solo proveedores).
- **Mis pedidos** (tienda): los estados nuevos y el estado de pago de la factura.

## 7. Tests

- **Unitarios:** junto al código en `src/lib/entregas/`, `src/lib/stock/bajas.test.ts`, las rutas y los componentes de `src/components/portal-proveedor/entregas/`.
- **Concurrencia:** sección 9 de `src/lib/pedidos/pedidos.concurrent.test.ts` (`PEDIDOS_DB_TESTS=1`, con el `.env` cargado y autorización): marcas dobles, entrega doble en el local, cierre de la carga, rollback, pendientes y NC contra cobro.
- **E2E:** fase 14, pasos 14.27 a 14.33 (`e2e/journey/13-portal-proveedores.spec.ts`).
