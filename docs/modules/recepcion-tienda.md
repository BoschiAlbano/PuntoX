# Módulo: recepción en la tienda

> **Spec:** [SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md) (v1.4.3), cerrada el 22/12/2026, la spec 12 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md) (paso 12). Las reglas con código (`TIENDA-2` a `TIENDA-7`, `VINC-3`, `CAJA-3`…) están en [flujo-y-reglas.md](../../Specs/portal-proveedores/flujo-y-reglas.md).

Cuando le llega un pedido de un proveedor que usa PuntoX ([pedidos-b2b.md](pedidos-b2b.md), [entregas.md](entregas.md)), la tienda **cuenta** lo que recibió y **confirma la recepción**. Con eso la compra se crea sola: stock en las unidades de la tienda, costo, precios de venta y la deuda o el pago con el proveedor. **Nunca se toca el stock de la tienda sin su confirmación** (`PROV-D5`).

**Para quién:** el depósito y la administración de la tienda. El proveedor ve lo que confirmó la tienda y resuelve las diferencias que informa.

## 1. Circuito

1. **El pedido llega:** con el pedido `EN_REPARTO`, `ENTREGADO` o `ENTREGADO_PARCIAL`, "Mis pedidos" muestra "Sin confirmar" y el detalle, **"Contar / Confirmar recepción"**. El menú muestra cuántos hay sin confirmar.
2. **Contar** (sin caja): por renglón, lo recibido, el motivo si es menos (`FALTANTE`, `ROTURA`, `VENCIDO`, `ERROR_PEDIDO`, `OTRO`), el artículo de la tienda y el factor. **"Guardar conteo"** lo deja en el pedido; no toca stock, compra, caja ni cuenta corriente (R1, R10). Se puede corregir hasta confirmar.
3. **Confirmar** (con la caja abierta de la sucursal de entrega, que tiene que ser la activa): **"Confirmar recepción"** crea la compra, la NC de proveedor de la entrega (si hubo), guarda las asociaciones y marca el pedido como recibido, todo en una transacción. Se confirma una sola vez (R3).
4. **Después de confirmar:** el detalle muestra "Recibido el 05/12" con link a la cuenta corriente del proveedor, el estado de la diferencia, **"Registrar pago"** y **"Registrar nota de crédito"** cuando el proveedor registró algo que la tienda todavía no, y "Según {proveedor}: $…" (el saldo del lado del proveedor, `TIENDA-6`).
5. **Diferencias:** lo que la tienda contó de menos y ninguna NC cubre queda como **diferencia informada**. El proveedor la ve en su pedido y la **acepta con NC** o la **rechaza** con un comentario; a la tienda le llega el aviso.

## 2. Reglas

1. **Asociación (D3):** para cada renglón se usa, en orden, la asociación guardada, un artículo de la tienda con el mismo código de barras (si el del proveedor no es autogenerado, `CodigoBarraGeneradoSnapshot`) o queda **"Sin asociar"** (en naranja): buscar un artículo o **"Crear artículo"** (solo con `productos:set`; la tienda elige rubro, marca y unidad de medida, D20). No se confirma con renglones sin asociar.
2. **Factor (D4):** unidades de la tienda por cada unidad del proveedor; la primera vez se sugiere `UnidadesPorBulto`. Mayor que 0, hasta 3 decimales (con más, avisa y no guarda; [SPEC-STOCK-002](../../Specs/stock-tres-decimales/spec.md)). Cambiarlo vale para las próximas recepciones.
3. **Compra (D7, R2):** proveedor local del vínculo; sucursal de entrega del pedido; renglones por **lo facturado × factor** y **stock por lo recibido × factor**. La observación de la compra (`Comprobante_Compra.Observacion`) dice "Factura A 0003-00004567 de Distribuidora Norte" o "Presupuesto N.º 120 …" (D19). Sin la spec 5, la compra va sin percepciones ni campos de factura del proveedor (`FISC-3`).
4. **Costo y precios (D5, D6):** costo por unidad de la tienda = subtotal del renglón con IVA ÷ lo facturado ÷ factor; se actualiza `PrecioCosto` y cada lista se recalcula con su porcentaje.
5. **Avisos de costo (D17):** "Sube 18 %" o "Baja 12 %" si el costo nuevo se aparta más del 10 % del actual, y "Pediste a $10.000, se facturó a $10.800" si el precio facturado no es el del pedido. Solo informan; no bloquean.
6. **Pago (D8):** se sugiere lo que el proveedor ya cobró y aplicó a la factura, con su medio; el resto va a cuenta corriente. Se puede corregir antes de confirmar.
7. **Compra parecida (D19):** si el proveedor local tiene una compra del mismo total en los últimos 30 días, se avisa. **"Marcar como recibido sin cargar la compra"** confirma sin compra ni caja.
8. **NC de proveedor (D9, D18):** comprobante de compra tipo 13 ("Nota de crédito"), numerado por comercio, con `CompraOrigenId`, `PedidoB2BId` y `MueveStock = false`. Resta de la deuda con el proveedor; **no mueve stock ni caja** (D24).
9. **Diferencias (D10, D22):** solo por lo que no cubre una NC o devolución. Si se confirma **en reparto**, lo que falta todavía no es una diferencia: el proveedor ve "La tienda confirmó 3 de 4" en la parada, con las cantidades precargadas; si marca parcial, su NC lo cubre; si marca entregado completo, `marcarParada()` deja la diferencia `INFORMADA`. Con la recepción confirmada, la parada ya no se puede marcar "No entregado" (409).
10. **El proveedor resuelve (D11):** "Aceptar con NC" (pide además `ventas:set`) emite la NC o devolución en el depósito, a cuenta corriente, con baja si la mercadería no volvió, o la deja por emitir en la caja (sin caja o sin CAE). "Rechazar" pide un comentario. Solo con la diferencia `INFORMADA`: la segunda vez, 409.
11. **"Registrar pago" (D16, D21):** por montos, lo cobrado por el proveedor y aplicado a la factura menos lo que la tienda ya pagó por esa compra. Sale de la caja de la sucursal activa (`CAJA-3`) y guarda `CobroProveedorId`; si ya no queda nada, 409 "Ese pago ya está registrado" (R11).
12. **"Registrar nota de crédito" (D16, D24):** una vez por NC o devolución del proveedor; sin caja. La segunda vez, 409.
13. **Aislamiento (R4, `TIENDA-1`):** la tienda filtra siempre por `TiendaTenantId` de la sesión y lee los datos del proveedor solo por `src/lib/marketplace/recepcion/lectura.ts` (un test estático lo controla). El proveedor nunca escribe en la tienda: solo ve los campos de recepción del pedido compartido.
14. **Vínculo (`VINC-3`):** con el vínculo bloqueado o cancelado se confirma igual, y se registran pagos y NC.
15. **Avisos (D12, D23):** cada uno es un evento del pedido y una notificación en la campanita, una sola vez. Al proveedor: diferencia informada. A la tienda: diferencia aceptada o rechazada, recordatorio a las 48 h y pagos o NC por registrar. Un aviso que falla no rompe la operación.

### Concurrencia

Confirmar, registrar un pago y registrar una NC bloquean el pedido (`FOR UPDATE`) y vuelven a mirar el estado adentro de la transacción: dos confirmaciones a la vez dejan una sola compra y la otra recibe 409; dos "Registrar pago" a la vez, un solo pago. Lo cubre `src/lib/pedidos/pedidos.concurrent.test.ts` (sección 10).

## 3. Datos (Prisma)

Migraciones `20261221120000_recepcion_tienda` y `20261222120000_compra_observacion` (aditivas):

- **`AsociacionArticuloProveedor`** (nueva, en la tienda): `ProveedorTenantId`, `ArticuloProveedorId`, `ArticuloId`, `Factor`; única por tienda, proveedor y artículo del proveedor.
- **`PedidoB2B`:** `RecepcionContada`, `FechaConteo`, `UsuarioConteoId`, `RecepcionConfirmada`, `FechaRecepcion`, `UsuarioRecepcionId`, `ComprobanteCompraId`, `EstadoDiferencia` (`INFORMADA`, `ACEPTADA`, `RECHAZADA`), `ComentarioRechazo`, `NotaCreditoDiferenciaId` y `RecordatorioEnviado`.
- **`DetallePedidoB2B`:** `CantidadRecibida`, `MotivoDiferenciaRecepcion`, `ComentarioRecepcion` y `CodigoBarraGeneradoSnapshot`.
- **`Comprobante_Compra`:** `PedidoB2BId`, `CompraOrigenId`, `MueveStock`, `SolicitudDevolucionId` (para la spec 13) y `Observacion`.
- **`Comprobante_CtaCteProveedor`:** `PedidoB2BId` y `CobroProveedorId` (el pago registrado desde un cobro del proveedor).
- **`AccionPedidoB2B`:** suma `DIFERENCIA_INFORMADA`, `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA` (hechos: no cambian el estado). `RECEPCION_CONFIRMADA` ya existía.
- **Constante:** `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR = 13`.

## 4. Código

| Archivo | Qué hace |
|---|---|
| `src/lib/marketplace/recepcion/lectura.ts` | Única lectura de los datos del proveedor: factura, NC (de la parada, de anulación, de la diferencia y por emitir), cobros aplicados, estado de pago, saldo y compra parecida |
| `src/lib/marketplace/recepcion/calculos.ts` y `comun.ts` | Cálculos puros: asociación, factor, unidades, costo, precios por lista, avisos de costo, pago sugerido |
| `src/lib/marketplace/recepcion/pantalla.ts` | `armarPantallaRecepcion()`: todo lo que muestra la pantalla, con `puedeConfirmar` y su motivo |
| `src/lib/marketplace/recepcion/contar.ts` | `guardarConteo()` |
| `src/lib/marketplace/recepcion/confirmar.ts` | `confirmarRecepcion()` (con `soloMarcarRecibido`) |
| `src/lib/marketplace/recepcion/pendientes.ts` | `calcularPendientes()`, `registrarPagoPendiente()` y `registrarNcPendiente()` |
| `src/lib/marketplace/recepcion/comprasTienda.ts` | Lecturas de las compras, pagos y NC de la propia tienda sobre un pedido (siempre por el comercio de la sesión) |
| `src/lib/marketplace/recepcion/asociaciones.ts` | Listar, cambiar y borrar asociaciones |
| `src/lib/marketplace/recepcion/sesion.ts` | `sesionDeEscritura()`: los dos permisos de escritura, el empleado y la sucursal |
| `src/lib/marketplace/recepcion/avisos.ts` y `sinConfirmar.ts` | Avisos de la campanita, recordatorio y el número del menú |
| `src/lib/compras/crearCompra.ts` | Suma `cantidadStock` por renglón, `pedidoB2BId` y `observacion` |
| `src/lib/compras/notaCreditoProveedor.ts` | `crearNotaCreditoProveedor()` (tipo 13) |
| `src/lib/compras/registrarPagoProveedor.ts` | El pago al proveedor (tipo 9), extraído de `POST /api/proveedores/cta-cte` |
| `src/lib/pedidos/diferencias.ts` | `aceptarDiferencia()` y `rechazarDiferencia()` del proveedor |
| `src/lib/entregas/parada.ts` y `hoja.ts` | `recepcionDeLaTienda()`, la diferencia en `marcarParada()` y "La tienda confirmó" en la hoja |

## 5. API

Detalle en [API.md](../API.md):

- **Tienda:** `GET`/`POST /api/marketplace/pedidos/[id]/recepcion` (`CONTAR`, `CONFIRMAR`, `MARCAR_RECIBIDO`), `POST …/pago`, `POST …/nota-credito` y `GET`/`PATCH`/`DELETE /api/marketplace/asociaciones`. `GET /api/marketplace/pedidos` suma `sinConfirmar`, `recepcionConfirmada` y `estadoDiferencia`.
- **Proveedor:** `PATCH /api/portal-proveedor/pedidos` suma `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA`; el `GET` suma `?conDiferencias=true` y `recepcion`. Las paradas y la entrega en el local devuelven `diferenciaInformada`.
- **Cuenta corriente del proveedor:** `GET /api/proveedores/cta-cte` suma la NC de proveedor al haber y `pedidoB2BId`; `GET /api/proveedores` resta las NC del saldo.
- **Tarea diaria:** `GET /api/cron/recepciones-pendientes` (10:00 Argentina).

## 6. Pantallas

- **Recepción** (`/compras/marketplace/pedidos/[id]/recepcion`, `src/components/marketplace/recepcion/`): factura, NC y estado de pago arriba, con el resumen de avisos de costo y su filtro; renglones con "Sin asociar", buscador, "Crear artículo", factor, "Entran N unidades", costo anterior → nuevo y porcentaje por lista; abajo el pago, "Guardar conteo" y "Confirmar recepción" (o el motivo de por qué no se puede, por ejemplo la caja).
- **Mis pedidos y su detalle** (`MisPedidos.tsx`, `DetallePedido.tsx`, `RecepcionDelPedido.tsx`): "Sin confirmar", estado de la diferencia, "Recibido el …", "Registrar pago" y "Registrar nota de crédito".
- **Artículos asociados** (`/compras/marketplace/asociaciones`): tabla con filtro por proveedor, editar artículo y factor, borrar.
- **Cuenta corriente del proveedor:** la compra con la marca "Marketplace" y link al pedido, y la NC como "Nota de crédito" en el haber. No hay lista de compras en `/compras` (pendiente en el [ROADMAP](../ROADMAP.md)).
- **Proveedor:** en el detalle del pedido, "Recepción confirmada por la tienda el …" o "Sin confirmar" y el bloque "Diferencias informadas" con "Aceptar con NC" y "Rechazar"; en la bandeja, el filtro "Con diferencias"; en la parada, "La tienda confirmó 3 de 4" con las cantidades precargadas.

## 7. Tests

- Unitarios y de API junto a cada archivo de `src/lib/marketplace/recepcion/`, `src/app/api/marketplace/` y `src/components/marketplace/recepcion/`; caracterización de `crearCompra()` (`crearCompra.caracterizacion.test.ts`) antes de tocarla; la guardia `src/app/api/marketplace/lectura-proveedor.test.ts` (`TIENDA-1`).
- Concurrencia (`PEDIDOS_DB_TESTS=1`): doble confirmación y doble "Registrar pago" (sección 10 de `pedidos.concurrent.test.ts`).
- E2E: fase 14, pasos 14.34 a 14.40 con su preparación y limpieza ([README de la fase 14](../../e2e/journey/README-fase-14.md)).
