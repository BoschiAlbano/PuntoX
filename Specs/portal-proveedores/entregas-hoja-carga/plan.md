# SPEC-PROV-008 — Plan de implementación

> **Estado (17/12/2026):** ✅ **plan APROBADO por Albano el 17/12/2026**, con PQ1 a PQ5 como se propusieron (D19 a D23 de la spec 1.5.2). Las [tareas](task.md) están hechas: **implementado y cerrado el 18/12/2026**.
>
> El plan parte del código de `master` en `d7b39de`, que integra hasta SPEC-COMP-003. Lo relevé el 17/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que el proveedor arme la **carga** con los pedidos facturados, imprima la **hoja de carga** y, al volver, marque cada **parada**. Las tres posibilidades son:

- **entregado**, con el cobro aplicado a la factura;
- **parcial**, con la NC o la devolución por la diferencia y la baja de lo roto;
- **no entregado**.

También se puede **entregar en el local**. Lo que necesita una caja que quien marca no puede usar queda **pendiente para la caja** del depósito.

**Arquitectura:**

- **Dominio:** `src/lib/entregas/` contiene:
  - `carga.ts`: armar, agregar, quitar, ordenar y "Salió";
  - `parada.ts`: marcar y corregir una parada, y entregar en el local, compartiendo el mismo formulario;
  - `hoja.ts`: el total por artículo y las paradas;
  - `pendientes.ts`: crear y resolver los pendientes para la caja;
  - `anular.ts`.
- **Núcleo nuevo:** `registrarBaja()` en `src/lib/stock/bajas.ts` (D16).
- **Reutiliza lo que ya existe:**
  - `crearNotaCredito()` y `crearDevolucion()` (spec 25) con el depósito y `alConfirmar`;
  - `registrarPagoCuentaCorriente()` con `facturaImputadaId` (spec 3, ya hecho);
  - `fijarVencimientoPago()` (spec 3);
  - `transicionarPedido()` (spec 8) con las filas T11 a T17;
  - el estado de pago por factura de `cuentaCorriente/estado.ts` (spec 3, ya hecho).
- **Rutas:** `/api/portal-proveedor/entregas/**` (lista, cargas, paradas, local e impresión), `PATCH /api/portal-proveedor/pedidos` con `ANULAR`, `POST /api/portal-proveedor/pedidos/desde-factura` y `/api/caja/pendientes-entregas`.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, `@react-pdf/renderer` (como el PDF de comprobantes), Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.5.1, con D1 a D18, R1 a R13, 30 escenarios y Q1 a Q9.

## Restricciones globales

- **R1, una parada por transacción:** resultado, NC o devolución, baja, cobro, vencimiento y estado del pedido se guardan juntos. Una parada que falla no frena a las demás (D11).
- **R2:** el estado del pedido lo cambia solo `transicionarPedido()`, con las filas T11 a T17 sumadas a `TRANSICIONES` (`SIS-5`). Hay un test que falla ante cualquier otra escritura.
- **R9 y R12:** marcar es una actualización condicional (`Resultado = PENDIENTE` o el estado del pedido). La segunda marca recibe 409 "Ya estaba marcada por …".
- **Caja (`CAJA-3`, `CAJA-6`):** la NC y el cobro van en la caja abierta del **depósito del pedido** que el usuario puede usar. Sin ella, se marca la parada igual y lo que necesita caja queda como `PendienteCaja` (D15).
- **Rutas:**
  - `getAuthContext({ permission, tipoComercio: PROVEEDOR })` y `handleError`;
  - el módulo nuevo `entregas` (`:page`, `:get`, `:set`);
  - la NC y el cobro piden, además, `ventas:set` (D14);
  - entradas en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit cuando Albano lo pida, y la suite E2E completa (toca caja, NC, cuenta corriente y stock).

## Punto de partida (código en `d7b39de`)

| Tema | Hoy |
|---|---|
| **Estados del pedido** | `EstadoPedidoB2B` tiene `EN_REVISION`, `PENDIENTE`, `CANCELADO`, `RECHAZADO` y `FACTURADO`. Faltan `EN_REPARTO`, `ENTREGADO`, `ENTREGADO_PARCIAL`, `NO_ENTREGADO` y `ANULADO`. Las acciones ya existen en el enum: `ARMAR_CARGA`, `QUITAR_DE_CARGA`, `ENTREGAR`, `ENTREGAR_PARCIAL`, `NO_ENTREGAR`, `ENTREGAR_EN_LOCAL`, `ANULAR`, `ENVIAR_A_ENTREGAS`, `DESHACER_ENTREGA`, `COBRO_REGISTRADO`, `NC_POR_EMITIR`, `NC_EMITIDA` y `RECEPCION_CONFIRMADA`. `TRANSICIONES` (`pedidos/estado.ts`) llega hasta T8. |
| **Cobro aplicado a una factura (D9)** | **Ya hecho por la spec 3:**<br>• `Comprobante_CuentaCorriente.FacturaImputadaId`;<br>• `registrarPagoCuentaCorriente(…, { facturaImputadaId })`;<br>• la imputación primero a esa factura (`estado.ts`);<br>• el selector "Aplicar a la factura" en Cuentas corrientes;<br>• el estado por factura `PAGADA`, `PARCIAL` o `PENDIENTE` (D10).<br>Lo de esta spec es usarlo. |
| **Vencimiento del contra entrega** | `fijarVencimientoPago()` (`cuentaCorriente/vencimiento.ts`, spec 3). |
| **NC y devolución** | `crearNotaCredito()` y `crearDevolucion()` (spec 25): sucursal explícita, `alConfirmar`, `STOCK-5` y `CTA-2`. La NC exige la factura autorizada en ARCA, si el comercio usa ARCA. |
| **Bajas** | Existen `BajaArticulo` (sin usuario) y `MotivoBajas`, pero **no hay código que registre una baja**. |
| **Caja** | `exigirCajaParaEscritura()` toma la caja dentro de la transacción y responde 403 o 409. `consultarSesionCaja()` dice, sin bloquear, si el usuario puede escribir en la caja de una sucursal. Caja › Cobros existe (`/caja/cobros`). |
| **Pedido** | `DepositoId`, `FormaEntrega` (`REPARTO` o `RETIRO`), `CondicionPago`, `FechaEntregaEstimada`, `ZonaRepartoId`, `ComprobanteVentaId` y `SucursalEntregaId`. La tienda ve los eventos en Mis pedidos. |
| **Artículo** | `RubroId` y `Ubicacion` (texto), para ordenar la hoja (D4). |
| **Recepción de la tienda (spec 12)** | No está implementada: no hay datos de lo que confirmó la tienda. Ver PQ1. |
| **Retiros de devoluciones (spec 13)** | No está implementada. Ver PQ2. |

## Correcciones a la spec (a publicar como 1.5.2 al aprobar)

1. **D9 y D10 ya están hechas:** las implementó la spec 3 (`FacturaImputadaId`, la imputación, el selector y el estado por factura). Esta spec no las rehace: §5.1 no suma `FacturaImputadaId`, y lo que queda es mostrar el estado de pago en el pedido, la parada y Mis pedidos.
2. **Ruta del cobro (§5.2):** `POST /api/CtaCteCliente` ya acepta `facturaImputadaId`, así que no hay cambio de ruta.
3. **Estados nuevos:** `EstadoPedidoB2B` suma `EN_REPARTO`, `ENTREGADO`, `ENTREGADO_PARCIAL`, `NO_ENTREGADO` y `ANULADO`. Hay que sumar sus textos en `resumenPedido()` y en todas las pantallas que listan estados (bandeja, Mis pedidos y filtros).

## Decisiones de Albano (17/12/2026)

- **PQ1 — Lo que confirma la tienda (D17).** ✅ Aprobada como se propuso.
  - La recepción de la tienda es de la spec 12, que todavía no está implementada: hoy no hay de dónde leer "la tienda confirmó 4 de 5".
  - **Propuesta:** esta spec deja el lugar armado, una función `recepcionDeLaTienda(pedido)` que hoy devuelve "sin recepción", con la regla escrita y su test.
  - La spec 12 la completa: la precarga y el bloqueo de "No entregado" se prenden ahí.
- **PQ2 — Retiros de devoluciones en la carga (1.2.0).** ✅ Aprobada como se propuso.
  - La parada que es un retiro (`SolicitudDevolucionId` y la pestaña "Retiros") es de la spec 13, que todavía no existe.
  - **Propuesta:** hoy la parada es siempre un pedido (`PedidoId` obligatorio). La spec 13 suma la columna, la vuelve opcional y agrega la pestaña.
- **PQ3 — Corregir una parada (D12) y la tabla de estados.** ✅ Aprobada como se propuso.
  - **Qué dice D12:** el resultado se puede cambiar si no generó NC ni cobro, con la carga sin cerrar.
  - **Qué dice la tabla:** `ENTREGADO` es un estado final (T18).
  - **Propuesta:** corregir es **deshacer el resultado**: la parada vuelve a "Pendiente" y el pedido a `EN_REPARTO`, con la acción `DESHACER_ENTREGA`, que ya existe en el enum. Después se marca de nuevo.
  - Solo se puede si la parada no generó NC, devolución, cobro, baja ni un pendiente para la caja. Si era un contra entrega, el vencimiento vuelve a "sin vencimiento".
  - Suma una fila a la tabla (T13b: `ENTREGADO` · `NO_ENTREGADO` → `EN_REPARTO`, solo con la carga `EN_CURSO`) en flujo-y-reglas 1.6.3.
- **PQ4 — Avisos a la tienda (D14 y D18).** ✅ Aprobada como se propuso.
  - **Propuesta:** los avisos son eventos del pedido, que la tienda ve en Mis pedidos y en su línea de tiempo, igual que el aviso de facturado de la spec 9: "Tu pedido PED-000123 fue entregado", "… llega el miércoles 16/12", "Retiraste tu pedido … en Casa Central".
  - No se suman mails ni notificaciones push.
- **PQ5 — E2E (fase 14).** ✅ Aprobada como se propuso.
  - **Propuesta:** la fase suma estos pasos con el proveedor E2E:
    1. facturar dos pedidos;
    2. armar la carga y verificar la hoja: el total por artículo y el PDF, que responde 200;
    3. "Salió";
    4. marcar el primero entregado con cobro en efectivo por el total, y ver la factura "Pagada" en el proveedor y en Mis pedidos de la tienda;
    5. marcar el segundo parcial con 1 unidad `FALTANTE` y ver la NC, el stock que vuelve y "Entregado parcial";
    6. verificar que la carga se cierra sola;
    7. con un tercer pedido para retirar, "Entregar en el local" sin cobro;
    8. anular un pedido facturado que no salió.
  - Al final se deja todo como estaba, como en las fases anteriores.

## Decisiones de implementación

- **PD1 — Schema (§5.1, con las correcciones 1 y 3):**
  - enums `EstadoReparto`, `ResultadoParada`, `MotivoDiferencia`, `MotivoNoEntrega`, `TipoPendienteCaja` y `EstadoPendienteCaja`, y los 5 estados nuevos de `EstadoPedidoB2B`;
  - modelos `Reparto`, `ParadaReparto` (con `PedidoId` obligatorio, PQ2) y `PendienteCaja`;
  - `PedidoB2B` suma `RepartoId`, `FechaEntrega`, `UsuarioEntregaId`, `NotaCreditoId`, `EntregaEnLocal` y `RetiroNombre`;
  - `DetallePedidoB2B` suma `CantidadEntregada` y `MotivoDiferencia`;
  - `PerfilProveedor` suma `UltimoNumeroCarga`;
  - `BajaArticulo` suma `UsuarioId` y `ResponsableUsuarioId`;
  - relaciones `Restrict` a `Sucursal`, `ZonaReparto`, `PedidoB2B` y `Comprobante`;
  - migración `…_entregas`, aditiva (`ALTER TYPE … ADD VALUE` para los estados).
- **PD2 — Transiciones:**
  - T11 a T17 en `TRANSICIONES`, y T13b si se aprueba PQ3;
  - `resumenPedido()` y `textoEstado()` con los estados nuevos ("En reparto", "Entregado", "Entregado parcial", "No entregado", "Anulado").
- **PD3 — `registrarBaja()` (D16, núcleo):** recibe `tx` y `{ tenantId, sucursalId, articuloId, cantidad, motivo, usuarioId, responsableUsuarioId?, observacion }`.
  - Busca o crea el `MotivoBajas` del comercio.
  - Crea la `BajaArticulo`.
  - Baja `ArticuloStock.Stock` de esa sucursal si el artículo descuenta stock; los combos, por sus componentes, como la venta.
  - No sabe de pedidos.
- **PD4 — Carga (`carga.ts`):**
  - **Armar:**
    - toma el número de `PerfilProveedor.UltimoNumeroCarga` con una actualización atómica, como el número de pedido;
    - las paradas se ordenan por localidad y dirección;
    - cada pedido pasa por T11;
    - si la fecha de la carga es distinta de `FechaEntregaEstimada`, el pedido toma la fecha nueva y queda el hecho `FECHA_ENTREGA` con su aviso (D14).
  - **Agregar, quitar y ordenar:** solo con la carga `ARMADO`; quitar es T12.
  - **"Salió":** pasa la carga a `EN_CURSO`.
  - **Cerrar:** la carga queda `CERRADO` sola cuando la última parada tiene resultado.
  - **R7:** un pedido no puede estar en dos cargas abiertas.
  - **R13:** un pedido para retirar responde 409.
- **PD5 — Monto a cobrar y estado de pago:** los da el estado de la cuenta corriente del cliente (`estado.ts`), es decir, el pendiente de la factura del pedido. Se calcula en una sola lectura por cliente para la lista, la hoja y la parada. Con `ANTICIPADO` no se cobra.
- **PD6 — Marcar una parada (`parada.ts`), en una transacción:**
  1. Actualización condicional de la parada (R9).
  2. El resultado:
     - **entregado** es T13: `CantidadEntregada = CantidadFacturada`;
     - **parcial** es T14, con renglones y motivo: la NC o la devolución por la diferencia, según el tipo del comprobante, en el depósito, a cuenta corriente, con `alConfirmar` en la misma transacción. Con `ROTURA` o `VENCIDO`, `registrarBaja()` con "Rotura en reparto" o "Vencido en reparto" (R11);
     - **no entregado** es T15, con motivo.
  3. **Cobro:** `registrarPagoCuentaCorriente()` aplicado a la factura, hasta su pendiente después de la NC. Lo que sobra es un segundo cobro sin factura (R4).
  4. **R10:** `fijarVencimientoPago()` con el día de la entrega si el pedido es contra entrega.
  5. **D15:** sin la caja del depósito, o con la factura sin CAE (`COMP-3`), lo que necesita caja se guarda como `PendienteCaja` con sus datos y no se emite. La baja espera con su NC.
  6. Los eventos `ENTREGAR`, `ENTREGAR_PARCIAL`, `NO_ENTREGAR`, `COBRO_REGISTRADO`, `NC_EMITIDA` o `NC_POR_EMITIR`.
  7. Si era la última parada, se cierra la carga.
- **PD7 — Entregar en el local (D18, R12):** usa el mismo código de PD6 sin carga (T16), con `EntregaEnLocal` y `RetiroNombre`. Un pedido `EN_REPARTO` responde 409 con el número de la carga.
- **PD8 — Anular (D7):**
  - Pasa por T17 desde `FACTURADO` o `NO_ENTREGADO`.
  - Emite la NC o la devolución del total en el depósito, a cuenta corriente; si no hay caja, queda como pendiente.
  - Guarda `PedidoB2B.NotaCreditoId`.
  - Va como `accion: ANULAR` en `PATCH /api/portal-proveedor/pedidos`, con `pedidos_b2b:set` y `ventas:set`.
- **PD9 — Pendientes para la caja (`pendientes.ts` y `/api/caja/pendientes-entregas`):**
  - `GET` trae los de la sucursal activa.
  - `PATCH RESOLVER` exige la caja de esa sucursal (`exigirCajaParaEscritura`) y emite con los datos guardados, que se pueden corregir para el monto. Lo resuelve una sola vez (R9).
  - Una NC con `EsperaArca` se habilita sola cuando la factura tiene CAE, porque se calcula al leer.
  - Hay una pestaña "Pendientes de entregas" en Caja › Cobros.
- **PD10 — Enviar a entregas (D13):**
  - `POST /pedidos/desde-factura` crea un pedido `INTERNO` ya `FACTURADO` con la factura y sus renglones. Se crea con `crearPedidoConEstadoInicial`, el alta con el evento `ENVIAR_A_ENTREGAS`, que suma la fila correspondiente.
  - Solo comercios proveedor, solo facturas, presupuestos o remitos de venta a un cliente identificado, y solo si la factura no tiene ya un pedido.
- **PD11 — Hoja de carga (`hoja.ts` + impresión):**
  - Total por artículo ordenado por rubro o por ubicación, a elección.
  - Paradas en orden, con cliente, dirección, teléfono, comprobante, bultos, condición y "Cobrar $…".
  - El A4 se hace con `@react-pdf/renderer` y el ticket de 80 mm con la misma vista de impresión de los tickets de hoy.
  - `GET …/cargas/[id]/imprimir?formato=a4|ticket`.
- **PD12 — Pantallas:**
  - `/portal-proveedor/entregas`, con las pestañas "Para entregar", "Para retirar" y "Cargas";
  - `/portal-proveedor/entregas/cargas/[id]`, con las pestañas "Carga" y "Paradas" y "Cerrar carga" (D11, con totales por medio);
  - el módulo `entregas` en el menú, con su ícono de camión;
  - el detalle del pedido del proveedor muestra la carga, la parada, el estado de pago, "Anular pedido", "Entregar en el local" y los pendientes;
  - en Mis pedidos, la tienda ve los estados nuevos y el estado de pago;
  - "Enviar a entregas" en el detalle de un comprobante del POS, solo para proveedores.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Una parada que deja la NC sin el cobro, o al revés | Una sola transacción por parada (R1), con un test de rollback que hace fallar cada paso. |
| Dos marcas a la vez | Actualización condicional (R9), con un test de concurrencia que se suma al de pedidos (`PEDIDOS_DB_TESTS=1`, con autorización). |
| Cambiar el estado del pedido por fuera de `transicionarPedido()` | El test existente que recorre `src/`. |
| Estados nuevos que rompen pantallas y filtros de las specs 8 a 10 | Tests de caracterización de `resumenPedido()`, la bandeja y Mis pedidos antes de sumarlos. |
| Cobro y NC en la caja equivocada | `exigirCajaParaEscritura` sobre el depósito del pedido, y pendientes si no se puede usar. |
| Tamaño de la spec | 14 tareas en tres tandas (datos y núcleo, dominio y rutas, pantallas), con validación entre tandas. |
