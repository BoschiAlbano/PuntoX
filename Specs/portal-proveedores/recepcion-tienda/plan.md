# SPEC-PROV-009 — Plan de implementación

> **Estado (22/12/2026):** ✅ **plan APROBADO por Albano el 21/12/2026**, con PQ1 a PQ8 como se propusieron (D18 a D25 de la spec 1.4.2). Las [tareas](task.md) están hechas: **implementado y cerrado el 22/12/2026**.
>
> El plan parte del código de `master` en `d661feb`, que integra hasta SPEC-PROV-008. Lo relevé el 21/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que la tienda **cuente** lo que le llegó, lo **confirme** con la caja de la sucursal de entrega, y que la compra entre sola: stock en sus unidades (recibido × factor), costo, precios de lista, deuda o pago con el proveedor y la NC de la entrega. Después, que vea y registre con un toque los pagos y NC que el proveedor registró sobre esa factura, y que el proveedor resuelva las diferencias que informa la tienda.

**Arquitectura:**

- **Dominio de la tienda:** `src/lib/marketplace/recepcion/` contiene:
  - `lectura.ts`: la **única** lectura de datos del proveedor (factura, renglones facturados, NC y devoluciones, cobros aplicados a la factura, estado de pago), con lista cerrada de campos y siempre del pedido de la sesión (`TiendaTenantId = sesión`, `TIENDA-1`);
  - `calculos.ts`: funciones puras de asociación (D3), factor (D4), costo (D5), unidades (R2), pago sugerido (D8), avisos de costo (D17) y validación de lo recibido (R8);
  - `contar.ts` y `confirmar.ts`: los dos pasos (D15, D7 a D10);
  - `pendientes.ts`: pagos y NC por registrar (D16, R11);
  - `asociaciones.ts`: D13.
- **Núcleo de compras (se amplía):**
  - `crearCompra()` acepta, por renglón, una **cantidad para el stock** distinta de la cantidad de la compra (R2), la observación y el `PedidoB2BId`;
  - `crearNotaCreditoProveedor()` nuevo en `src/lib/compras/` (D9);
  - `registrarPagoProveedor()`: se extrae de `POST /api/proveedores/cta-cte` a `src/lib/compras/`, para usarlo en "Registrar pago" (D16) sin duplicar la lógica.
- **Del lado del proveedor:**
  - `recepcionDeLaTienda()` (el lugar que dejó la spec 11) se completa: precarga la parada y bloquea "No entregado" (`TIENDA-3`);
  - `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA` en `PATCH /api/portal-proveedor/pedidos`, con el núcleo de NC y `registrarBaja()` (D11).
- **Rutas nuevas:** `/api/marketplace/pedidos/[id]/{recepcion,pago,nota-credito}`, `/api/marketplace/asociaciones` y `/api/cron/recepciones-pendientes`.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.4.1, con D1 a D17, R1 a R12, 22 escenarios y Q1 a Q8.

## Restricciones globales

- **Una transacción** por confirmación: compra, stock, costos, precios, NC de proveedor, asociaciones, campos del pedido y evento (spec §11).
- **R1 y R10:** contar no toca stock, compra, caja ni cuenta corriente. Hay un test que lo verifica.
- **R3:** la confirmación es una actualización condicional (`RecepcionConfirmada = false`); la segunda recibe 409.
- **R4:** la tienda escribe solo en su comercio y en los campos de recepción del pedido compartido, siempre filtrando por `TiendaTenantId = sesión`. El evento del pedido que escribe la tienda lleva el `TenantId` del proveedor (como exige `PedidoB2BEvento`), con un helper propio que valida el lado tienda: los de `pedidos/estado.ts` filtran por proveedor.
- **R7 y caja (`CAJA-3`):** confirmar exige que la sucursal activa sea la de entrega y la caja abierta de esa sucursal que el usuario puede usar (`exigirCajaParaEscritura`, ya dentro de `crearCompra()`).
- **`TIENDA-1`:** ninguna ruta de `/api/marketplace` lee del proveedor fuera de `recepcion/lectura.ts` y `catalogo.ts`.
- **Rutas:** `getAuthContext({ permission, tipoComercio: TIENDA })` (o `PROVEEDOR` del lado proveedor) y `handleError`; entradas en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`; una línea en `docs/API.md`.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit cuando Albano lo pida, y la suite E2E completa (toca compras, stock, caja y la cuenta del proveedor).

## Punto de partida (código en `d661feb`)

| Tema | Hoy |
|---|---|
| **Compra** | `crearCompra({ tenantId, usuarioId, empleadoId, sucursalId, datos, alConfirmar })` (`src/lib/compras/crearCompra.ts`): exige la caja aun a cuenta corriente, suma el stock por la `cantidad` del renglón, fija `PrecioCosto` y recalcula las listas por renglón. **No** tiene datos de factura del proveedor, percepciones, cantidad para el stock distinta ni control de factura duplicada. Tipos de compra: `COMPRA = 8`, `CTA_CORRIENTE_PROVEEDOR = 9`. |
| **Cuenta del proveedor (tienda)** | `GET /api/proveedores/cta-cte`: debe = compras a cuenta corriente; haber = pagos tipo 9. Sin NC. El pago tipo 9 está escrito dentro de la ruta (`POST`), sin helper. `Comprobante_Compra` y `Comprobante_CtaCteProveedor` no tienen `PedidoB2BId`. |
| **Percepciones (spec 5)** | **No implementada** (`FISC-3`): no hay `TributoComprobante`, ni `Sufrido`, ni campos de factura del proveedor. `Comprobante_Compra` tiene columnas viejas `Precepcion*`, siempre en 0. |
| **Pedido** | Tiene `SucursalEntregaId`, `ComprobanteVentaId` (la factura), `FechaEntrega`, `NotaCreditoId` (anulación) y lo entregado por renglón (`CantidadEntregada`, `MotivoDiferencia`). **Ningún campo de recepción** de §5.1. La NC del parcial está en `ParadaReparto.NotaCreditoId`, o en `PendienteCaja` si está por emitir. |
| **Renglones** | Fotos: código, descripción, código de barras, unidad de venta y unidades por bulto; **no** guarda `CodigoBarraGenerado`. `PrecioUnitario` es el **precio del pedido** (la facturación no lo pisa); el precio facturado está en el renglón de la factura. |
| **Eventos** | `RECEPCION_CONFIRMADA` ya existe en `AccionPedidoB2B` y es un "hecho", pero nadie la emite y no está en `VISIBLES_PARA_LA_TIENDA`. |
| **Lo que confirmó la tienda (spec 11)** | `recepcionDeLaTienda()` en `src/lib/entregas/parada.ts` devuelve siempre `null`. `marcarParada` ya bloquea "No entregado" si devuelve algo. La precarga y "La tienda confirmó 4 de 5" no están en la pantalla. |
| **Estado de pago** | `estadoPagoDeFactura()` (`src/lib/pedidos/estadoPago.ts`) sobre la cuenta del cliente en el proveedor (`FacturaImputadaId`). |
| **Proveedor local** | `Proveedor.ProveedorTenantId` (único por tienda) y `resolverProveedorLocal()` (`src/lib/vinculos/proveedorLocal.ts`). |
| **Artículo** | Obligatorios: `RubroId`, `IvaId`, **`MarcaId`** y **`UnidadMedidaId`**, `Codigo`, `CodigoBarra`. El alta está escrita dentro de `POST /api/productos`, sin helper; el código interno llega en el body. Combos: `EsCombo`. |
| **Avisos** | Tabla `Notificacion` con `notificarAdministradores()` / `notificarUsuarios()`, que no lanzan; ya se usan de un comercio al otro (`facturarPedido.ts`). |
| **Tareas diarias** | `src/app/api/cron/*` con `Bearer CRON_SECRET` y `vercel.json`. |
| **Mis pedidos** | `MisPedidos.tsx` y `DetallePedido.tsx` (tarjeta de factura con estado de pago). La API de la tienda (`/api/marketplace/pedidos`) usa `?Id=`. No existe `/compras/marketplace/asociaciones`. |
| **E2E** | La fase 14 está en `e2e/journey/13-portal-proveedores.spec.ts` (14.1 a 14.33; entregas en 14.27 a 14.33). |

## Correcciones a la spec (publicadas en la 1.4.2)

1. **Sin spec 5 (E3, D7, D9, R6):** no hay factura del proveedor ni percepciones en la compra. Por `FISC-3` hoy no se usan percepciones, así que la compra y la NC de proveedor van **sin percepciones** y R6 se cumple con los renglones. El número de la factura del proveedor va según PQ2. Cuando se haga la spec 5, suma sus campos.
2. **La NC de la entrega (E5, D9)** está en la parada (`ParadaReparto.NotaCreditoId`) o, si está por emitir, en `PendienteCaja`; no en el pedido. Lo de "NC por emitir" de D10 se lee de ahí.
3. **Precio del pedido (D17):** es `DetallePedidoB2B.PrecioUnitario`; el facturado sale del renglón de la factura del mismo artículo.
4. **Artículo nuevo (Q5):** además del rubro, el artículo pide **marca** y **unidad de medida** (PQ3).
5. **El evento `RECEPCION_CONFIRMADA` ya existe:** se suma a lo que ve la tienda y se emite al confirmar.
6. **E2E:** la "fase 14" es el archivo `13-portal-proveedores.spec.ts`.

## Preguntas para Albano

- **PQ1 — Número de la NC de proveedor.** `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR = 13`: el 11 es la devolución y el 12 está reservado para el remito de entrega (`COMP-4`, spec 19). Numeración por comercio, como las compras.
- **PQ2 — Factura del proveedor y "ya cargada a mano" sin la spec 5.**
  - **Propuesta:** la compra guarda en la **observación** "Factura A 0003-00004567 de Distribuidora Norte" (o "Presupuesto N.º 120 …", D7), sin campos fiscales; la spec 5 los sumará. **21/12/2026:** la compra no tenía campo de observación; Albano autorizó sumar `Comprobante_Compra.Observacion` (VarChar(300), migración `20261222120000_compra_observacion`).
  - Como no hay número de factura guardado, **no se puede detectar** la factura duplicada. En su lugar: si el proveedor local tiene una compra **del mismo total en los últimos 30 días**, la pantalla avisa "Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12" y ofrece **"Marcar como recibido sin cargar la compra"**. Esa opción está siempre disponible (con confirmación), no mueve stock ni caja, y por eso **no pide caja**.
- **PQ3 — Crear artículo desde la recepción (Q5).**
  - **Propuesta:** vienen cargados descripción, código de barras (si no es autogenerado), alícuota de IVA y costo. La tienda elige **rubro, marca y unidad de medida** (los tres obligatorios en el artículo). El código interno es el siguiente de la tienda (`GET /api/productos/ultimo-codigo`, que ya existe). Se crea con el alta de siempre (`POST /api/productos`), así que el botón "Crear artículo" se ve solo con `productos:set`.
  - Como la foto del renglón no guarda si el código de barras del proveedor es autogenerado, se suma `CodigoBarraGeneradoSnapshot` al renglón (se llena al pedir; los pedidos viejos quedan en `false`).
- **PQ4 — Cómo se calcula "Registrar pago" (D16, R11).**
  - **Propuesta, por montos:** lo cobrado por el proveedor y aplicado a la factura, menos lo que la tienda ya pagó por esa compra (las formas de pago que no son cuenta corriente al confirmar, más los pagos tipo 9 con ese `PedidoB2BId`). Si da más de $0, se muestra "Registrar pago" por esa diferencia, con el medio del último cobro del proveedor que no está cubierto.
  - Cada pago guarda el `CobroProveedorId` del cobro que lo originó. Registrarlo bloquea el pedido (`FOR UPDATE`) y vuelve a calcular: si ya no queda pendiente, responde 409 "Ese pago ya está registrado".
  - Lo cobrado sin aplicar a la factura (el sobrante de la spec 11, R4) no aparece: no es de este pedido.
- **PQ5 — Confirmar con el pedido `EN_REPARTO` (D10, `TIENDA-3`).**
  - Mientras está en reparto, lo recibido va **de 0 a lo facturado** (todavía no hay entregado) y, si es menos, la tienda igual elige el motivo, que se guarda pero **no es una diferencia**.
  - Al marcar la parada, el proveedor ve "La tienda confirmó 4 de 5" y el formulario viene precargado con eso.
  - Si el proveedor marca **parcial**, su NC lo cubre y la tienda ve "Registrar nota de crédito".
  - Si marca **entregado completo** (o más de lo que contó la tienda), el mismo `marcarParada` deja la diferencia `INFORMADA` con el motivo que guardó la tienda, y le avisa al proveedor.
- **PQ6 — Avisos.**
  - **Propuesta:** cada aviso de D14, D12 y D16 es un evento del pedido (como en la spec 11) **y** una notificación en la campanita (`Notificacion`), porque la spec pide que llegue aunque no abran el pedido.
  - Al proveedor: diferencia informada. A la tienda: diferencia aceptada o rechazada, recordatorio a las 48 h y pagos o NC por registrar.
  - Cada uno, una vez (`EntidadTipo`/`EntidadId` para no repetir).
  - En el menú, "Mis pedidos" muestra cuántos hay sin confirmar.
- **PQ7 — "Registrar nota de crédito" sin caja.** La NC de proveedor no mueve plata: va al haber de la cuenta con el proveedor. **Propuesta:** registrarla pide `marketplace:set` y `compras:set`, **sin caja**. Confirmar sigue pidiendo la caja (Q6) y "Registrar pago" también, porque sale plata.
- **PQ8 — E2E (fase 14).** Con el proveedor E2E y la tienda de prueba:
  1. facturar un pedido y armar la carga ("Salió");
  2. la tienda cuenta sin caja: asocia el artículo, factor sugerido, "Guardar conteo"; el stock no cambia;
  3. la tienda confirma con caja 1 unidad menos de lo facturado (en reparto): la compra aparece en `/compras` con la marca "Marketplace", el stock sube recibido × factor y el costo cambia;
  4. el proveedor ve "La tienda confirmó X de Y" y marca el parcial: la tienda ve "Registrar nota de crédito", lo registra y su cuenta con el proveedor baja;
  5. el proveedor registra un cobro después: la tienda ve "Registrar pago" y lo registra una sola vez;
  6. un segundo pedido entregado completo con 1 `ROTURA`: diferencia informada, el proveedor la acepta con NC y la tienda la registra;
  7. "Artículos asociados" muestra la asociación.
  Al final se deja todo como estaba.

## Decisiones de implementación

- **PD1 — Schema (§5.1, con las correcciones):**
  - `AsociacionArticuloProveedor` y los enums `MotivoDiferenciaRecepcion` y `EstadoDiferenciaRecepcion` (separados del motivo de la entrega, que tiene `RECHAZO`);
  - `PedidoB2B` suma los 12 campos de recepción de §5.1, con relaciones `Restrict` a la compra y a la NC;
  - `DetallePedidoB2B` suma `CantidadRecibida`, `MotivoDiferenciaRecepcion`, `ComentarioRecepcion` y `CodigoBarraGeneradoSnapshot` (PQ3);
  - `Comprobante_Compra` suma `PedidoB2BId`, `CompraOrigenId`, `MueveStock` y `SolicitudDevolucionId` (este, sin uso hasta la spec 13);
  - `Comprobante_CtaCteProveedor` suma `PedidoB2BId` y `CobroProveedorId`, con índice;
  - `AccionPedidoB2B` suma `DIFERENCIA_INFORMADA`, `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA` (hechos, no cambian el estado del pedido);
  - migración `…_recepcion_tienda`, aditiva.
- **PD2 — Lectura acotada (`recepcion/lectura.ts`):** una función `leerFacturaDelPedido(tx, { tiendaTenantId, pedidoId })` que devuelve solo:
  - la factura (tipo, letra, número, fecha, total) y sus renglones (artículo, cantidad, subtotal con IVA, descuentos prorrateados);
  - las NC y devoluciones del proveedor sobre esa factura (parada, anulación, diferencia aceptada y, a futuro, spec 13), con renglones y número;
  - las NC **por emitir** (`PendienteCaja`);
  - los cobros aplicados a la factura (id, fecha, medio, monto) y el estado de pago.
  Un test verifica que ninguna otra ruta de `/api/marketplace` lea `Comprobante` del proveedor.
- **PD3 — Cálculos puros (`calculos.ts`):**
  - **D3:** asociación guardada → código de barras igual (si no es autogenerado) → "Sin asociar";
  - **D4:** factor sugerido = `UnidadesPorBultoSnapshot`, mayor que 0 y con 2 decimales;
  - **D5:** costo = subtotal del renglón facturado ÷ facturado ÷ factor, redondeado a centavos;
  - **R2:** unidades = recibido × factor;
  - **R6:** los subtotales de la compra suman el total de la factura; el centavo de diferencia va al último renglón;
  - **D8:** pago sugerido por medio con los cobros aplicados; el resto, cuenta corriente;
  - **D17:** "Sube X %" / "Baja X %" fuera del 10 %, y precio facturado distinto del pedido;
  - **R8 y PQ5:** tope de lo recibido = entregado, o facturado si está en reparto; menos que el tope pide motivo.
- **PD4 — `GET …/recepcion`:** arma la pantalla de D2 con lo anterior, el conteo guardado si lo hay, los precios nuevos por lista, si el usuario puede confirmar (`consultarSesionCaja()` en la sucursal de entrega) y el aviso de compra parecida (PQ2).
- **PD5 — Contar (`contar.ts`, D15, R10):** valida (R5, R8) y guarda `CantidadRecibida`, motivos, comentarios, `RecepcionContada`, fecha y usuario, y las asociaciones. Se puede repetir hasta confirmar. No llama a `crearCompra()`.
- **PD6 — Confirmar (`confirmar.ts`), en una transacción:**
  1. Bloquea el pedido de la tienda (`FOR UPDATE`), valida estado (`EN_REPARTO`, `ENTREGADO`, `ENTREGADO_PARCIAL`), sin confirmar (R3) y la sucursal (R7). El vínculo no se mira (`VINC-3`).
  2. `crearCompra()` con el proveedor local, la sucursal de entrega, renglones con **cantidad facturada × factor** y el costo de D5, **cantidad para el stock = recibido × factor**, las formas de pago y la observación (PQ2).
  3. En `alConfirmar`: las NC de la entrega ya emitidas como NC de proveedor (D9, PD7), las asociaciones, los campos de recepción del pedido, la diferencia `INFORMADA` si corresponde (D10, solo con el pedido entregado y por lo que no cubre una NC) y el evento `RECEPCION_CONFIRMADA`.
  4. Después de la transacción, los avisos (PQ6).
  - **"Marcar como recibido sin cargar la compra" (PQ2):** solo los campos del pedido y el evento, sin compra ni caja.
- **PD7 — `crearNotaCreditoProveedor()` (núcleo de compras, D9):** tipo 13 (PQ1), en el haber de la cuenta con el proveedor, con `CompraOrigenId`, `PedidoB2BId` y el número de la NC del proveedor en la observación. Renglones en unidades de la tienda (cantidad × factor de la asociación, monto de la NC). `MueveStock = false`: no toca stock ni costos. No pide caja (PQ7). Sin percepciones (corrección 1).
- **PD8 — Cuenta corriente con el proveedor:** `GET /api/proveedores/cta-cte` suma la NC de proveedor al haber como "Nota de crédito", y la lista de proveedores resta las NC del saldo. **21/12/2026 (Albano):** no hay lista de compras, así que la marca "Marketplace" con link al pedido y la NC se ven en la cuenta corriente del proveedor; la lista de compras va al ROADMAP.
- **PD9 — Pagos y NC por registrar (`pendientes.ts`, D16, R11, PQ4):** se calcula al abrir el pedido. `POST …/pago` usa `registrarPagoProveedor()` con la caja de la sucursal activa, `PedidoB2BId` y `CobroProveedorId`; `POST …/nota-credito` usa PD7 con la NC elegida, una sola vez por NC (409 si ya está). El saldo "Según Distribuidora Norte" (`TIENDA-6`) sale de la cuenta del cliente en el proveedor por `lectura.ts`.
- **PD10 — El proveedor resuelve (D11):** `ACEPTAR_DIFERENCIA` (con `ventas:set`, como `ANULAR`) emite la NC o la devolución por la diferencia en el depósito, a cuenta corriente, con `registrarBaja()` si la mercadería no volvió, o queda por emitir (`PendienteCaja`) sin caja o sin CAE; guarda `NotaCreditoDiferenciaId` y `EstadoDiferencia = ACEPTADA`. `RECHAZAR_DIFERENCIA` guarda el comentario. Los dos, eventos visibles para la tienda y aviso (PQ6). Reutiliza el código de NC de la parada (spec 11).
- **PD11 — Lo que confirmó la tienda en la parada (`TIENDA-3`, PQ5):** `recepcionDeLaTienda()` devuelve lo recibido por renglón cuando hay recepción confirmada; la pantalla de la parada lo muestra y lo precarga; `marcarParada` deja la diferencia según PQ5.
- **PD12 — Tarea diaria (`/api/cron/recepciones-pendientes`, D12):** pedidos entregados hace 48 h o más sin confirmar, agrupados por tienda y proveedor, un aviso por pedido (`RecordatorioEnviado`); y los pagos y NC por registrar, un aviso por movimiento (PQ6). Se suma a `vercel.json`.
- **PD13 — Asociaciones (D13):** `GET` paginado por proveedor (con la foto del último renglón: código y descripción del proveedor), `PATCH` artículo o factor (R5), `DELETE` borra. Pantalla con `GenericTable`.
- **PD14 — Pantallas de la tienda:**
  - Mis pedidos: la marca "Sin confirmar" y el número en el menú;
  - detalle del pedido → "Contar / Confirmar recepción" (pantalla de D2 con avisos de costo, buscador de artículo, "Crear artículo", factor editable, pago sugerido, "Guardar conteo" y "Confirmar recepción");
  - después de confirmar: "Recibido el 05/12" con link a la compra, el estado de la diferencia, "Registrar pago", "Registrar nota de crédito" y el saldo según el proveedor;
  - `/compras/marketplace/asociaciones`.
- **PD15 — Pantallas del proveedor:** en el detalle del pedido, "Recepción confirmada por la tienda el 05/12" o "Sin confirmar" y el bloque "Diferencias informadas" con "Aceptar con NC" y "Rechazar"; en la bandeja, el filtro "Con diferencias"; en la parada, "La tienda confirmó 4 de 5".

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Compra a medias (stock sin compra, NC sin compra) | Una sola transacción, con test de rollback que hace fallar cada paso. |
| Dos confirmaciones o dos registros del mismo pago | Actualización condicional y `FOR UPDATE` sobre el pedido; un caso en el test de concurrencia (`PEDIDOS_DB_TESTS=1`, con autorización). |
| La tienda ve datos del proveedor de más | Lectura solo por `lectura.ts`, con lista cerrada y test de que ninguna otra ruta lee comprobantes del proveedor. |
| Cambiar `crearCompra()` rompe la compra manual | Tests de caracterización de `crearCompra()` antes del cambio; la cantidad para el stock es opcional y por defecto igual a la cantidad. |
| Extraer el pago tipo 9 de la ruta | Los tests actuales de `proveedores/cta-cte` tienen que seguir en verde sin cambios. |
| Montos que no cierran (R6) | Ajuste del centavo al último renglón, con tests de descuentos prorrateados. |
| Tamaño de la spec | 15 tareas en tres tandas (datos y núcleo, dominio y rutas, pantallas), con validación entre tandas. |
