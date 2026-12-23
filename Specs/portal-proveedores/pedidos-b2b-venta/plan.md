# SPEC-PROV-006 — Plan de implementación

> **Estado (16/12/2026):** ✅ **plan APROBADO por Albano el 16/12/2026**, con PQ1 a PQ5 como se propusieron (D16 a D20 de la spec 1.5.2). 🟢 **Ejecutado y cerrado el 16/12/2026:** las [tareas](task.md) T01 a T12 están hechas y la spec quedó en 1.5.3. Al validar T04 el Líder corrigió PD4: el servidor no compara los precios con los del pedido (D2).
>
> El plan parte del código de `master` en `36aca98`, que ya integra hasta SPEC-PROV-005 (pedidos con reserva), relevado el 16/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que el proveedor facture un pedido en un clic. "Generar venta" abre el POS en **modo pedido** con el cliente, los renglones, los precios y la forma de pago de la condición. En la misma transacción de la venta se descuenta el stock, se libera la reserva y el pedido queda `FACTURADO`. La tienda recibe el aviso con el link a su factura. Además, la reserva vence a los días que configure el proveedor, una tarea diaria la libera y el proveedor puede volver a reservar.

**Arquitectura:**

- **Venta (núcleo):** `crearVenta()` no sabe que viene de un pedido (R7 de la spec 1). Solo suma opciones genéricas: contar una reserva propia, un paso al empezar la transacción, no diferir y permitir la cuenta corriente sin activar.
- **Pedidos:** `src/lib/pedidos/facturarPedido.ts` valida la venta del pedido y arma lo que se le pasa a `crearVenta()`; `src/lib/pedidos/vencimiento.ts` calcula y libera las reservas vencidas.
- **Rutas:** `POST /api/comprobantes` suma `pedidoB2BId`; la tarea diaria vive en `/api/cron/reservas-pedidos`; Caja › Cobros suma "Pedidos para facturar".

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, Zustand, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.5.1: D1 a D15, R1 a R11, 25 escenarios y las filas T8 y T9 de [flujo-y-reglas §4.1](../flujo-y-reglas.md).

## Restricciones globales

- **R1:** la factura, el descuento de stock, la liberación de la reserva y el paso a `FACTURADO` van en la misma transacción.
- **R2 / D18:** el estado del pedido solo cambia con `transicionarPedido()`; ninguna ruta escribe `PedidoB2B.Estado` (el test de escrituras de la spec 8 sigue vigente).
- **R7:** una venta sin `pedidoB2BId` se comporta exactamente como hoy, incluida la venta diferida. Lo cubren tests de caracterización y los tests actuales de `crearVenta`.
- **Rutas:** `getAuthContext({ permission, tipoComercio })` y `handleError`; el tenant sale de la sesión; los ids del body se validan contra el comercio.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit al cerrar la spec, cuando Albano lo pida. Suite E2E completa al cerrar, porque toca el POS.

## Punto de partida (código en `36aca98`)

| Tema | Hoy |
|---|---|
| **`crearVenta()`** | `src/lib/ventas/crearVenta.ts:52-80`: `{ tenantId, usuarioId, empleadoId, sucursalId, datos, opciones?, alConfirmar? }`. `opciones` ya tiene `descuentaStock` (fuerza el descuento con cualquier comprobante, `:253-255`) y `vencimientoPago` (`PLAZO_CLIENTE`, `SIN_VENCIMIENTO` o `FECHA`, spec 3). `alConfirmar(tx, comprobante)` corre dentro de la transacción, **después** de crear el comprobante.<br>**Stock:** el control previo (`:325-340`) usa `disponible()` = `Stock − CantidadReservada`, sin reserva propia. El descuento atómico (`services/comprobantes.ts:451-457`) exige `Stock − CantidadReservada >= cantidad` y ocurre **antes** de `alConfirmar`.<br>**Diferido:** `:376-392`, con `PuestoCajaSeparado` y Factura A, B o C.<br>**Cuenta corriente:** exige `ActivarCtaCte` dentro de la transacción (`:434-449`).<br>**ARCA:** después del commit (`:637-678`); el resultado sale en `fiscal.estadoVisible` (`Sí`, `Por verificar`, `No`, `No aplica`). |
| **Vencimiento (spec 3)** | `calcularVencimientoPago()` (`services/comprobantes.ts:132-148`), `fijarVencimientoPago()` (`lib/cuentaCorriente/vencimiento.ts:19`) y `resolverCobrosEnEspera()` (`lib/cuentaCorriente/cobrosEnEspera.ts:24`) existen. |
| **`POST /api/comprobantes`** | Pide `ventas:set`, parsea con `createComprobanteBaseSchema` (`services/comprobantes.ts:50-73`, no estricto: un campo de más se descarta) y llama a `crearVenta()` sin `opciones` ni `alConfirmar`. |
| **Interruptores de stock** | `comprobanteDescuentaStock()` (`lib/comprobantes/reglasVenta.ts:30-45`), con `FacturaDescuentaStock`, `PresupuestoDescuentaStock` y `RemitoDescuentaStock`. |
| **Link público (COMP-002)** | `crearOReutilizarEnlace(comprobanteId, tenantId, usuarioId)` (`lib/comprobantes/enlaces.ts:65`) abre **su propia transacción** y `evaluarCompartible()` exige CAE en un comprobante fiscal. URL `/c/{token}`. |
| **Tareas programadas** | `src/app/api/cron/{suscripciones,resumen-diario,lotes-fiscales}` con `Authorization: Bearer CRON_SECRET`; `vercel.json` con 4 tareas diarias (UTC). Fechas en hora Argentina: `rangoFechas.ts` (`fechaArgentina`, `sumarDias`, `parseFechaHasta`). |
| **Caja › Cobros** | `/caja/cobros` → `CobrosScreen.tsx`: una tabla, sin pestañas, con `GET /api/cobros`. La caja se exige con `exigirCajaParaEscritura()` (`lib/caja/sesionCaja.ts:544`), por la sucursal del header; el mensaje es "No hay una caja abierta en esta sucursal". |
| **POS** | `useVentaStore` (`src/store/ventaStore.ts`, persistido) con `items`, `cliente`, `tipoComprobante`, `listaPrecios` y `pagos`. La página `/ventas` no lee parámetros y no hay ningún precedente de precargar una venta. |
| **Pedidos (spec 8)** | `estado.ts` con T1, T2, T5, T6 y T7; `AccionPedidoB2B` ya tiene `FACTURAR`, `RESERVA_VENCIDA`, `VOLVER_A_RESERVAR` y `AVISO_FACTURA`. `aceptarPedido()` reserva con `reservarHasta()` (sirve para volver a reservar). `FechaReserva` se fija al enviar, al cargar el interno y al aceptar. `disponibleParaVenta()` ya acepta `reservaPropia`. |
| **Avisos** | `notificarAdministradores(tenantId, datos)`: con el tenant de la tienda le avisa a la tienda (así lo hace `crearPedido.ts`, después del commit). |
| **Specs 10, 19 y 20** | No existen la fecha de entrega, lo entregado en la calle ni los cobros a rendir. |
| **E2E** | La fase 14 ya existe (specs 6, 7 y 8: 26 tests) y el `global-setup` ya crea el proveedor E2E. |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Se publican como 1.5.2 al aprobar el plan:

1. **§2 desactualizado:** el diferido se decide en `crearVenta.ts:376-392`, no en la ruta (E2); el backend **sí** controla `ActivarCtaCte` desde la spec 1 (E3); los interruptores de stock están en `reglasVenta.ts` (§9); la fase 14 **ya existe** con las specs 6 a 8 y esta spec le suma la facturación (§7 y §9 decían "nuevo" y "15 fases").
2. **D6, la reserva propia:** hoy la propia reserva del pedido frenaría su venta, en el control previo y en el descuento atómico, porque el descuento corre antes de `alConfirmar`. Se resuelve con PD2: la reserva del pedido se libera **al empezar** la transacción de la venta, antes de crear el comprobante, y el control previo cuenta la reserva propia.
3. **D3, contra entrega sin cuenta corriente activa:** `crearVenta()` hoy lo rechaza. Se suma una opción genérica (PD2).
4. **D10, el link:** el link de una factura solo existe con CAE, y `crearOReutilizarEnlace()` abre su propia transacción. Por eso el link y el aviso salen **después del commit** de la venta (y después de ARCA), no dentro de `alConfirmar` (PD4). Es lo que ya pide `COMP-3`.
5. **Estados:** esta spec suma solo **`FACTURADO`** y la fila **T8**. `ENTREGADO` y la fila T9 (pedido entregado en la calle) llegan con las specs 11 y 19.

## Decisiones de Albano (16/12/2026)

- **PQ1 — Facturar un pedido en revisión (D1, D5 vs T8).** ✅ Aprobada como se propuso. La spec dice que "Generar venta" está en `PENDIENTE` y `EN_REVISION`, y que facturar un pedido en revisión cuenta como aceptado (con su escenario). Pero la fila T8 de la tabla única dice solo desde `PENDIENTE`.
  - **Propuesta:** seguir a la spec 9: T8 pasa a "desde `PENDIENTE` o `EN_REVISION`", y facturar un pedido en revisión guarda `FechaAceptacion` y la queda en el historial. Corrijo T8 en flujo-y-reglas (1.4.2).
- **PQ2 — Lo que depende de specs que todavía no existen.** ✅ Aprobada como se propuso.
  - **Propuesta:**
    - **D15, R10, R11 y T9** (pedido entregado en la calle, recibos a rendir, "Entregado sin facturar"): quedan para las specs 19, 20 y 22, que los suman en `facturarPedido.ts`, en la tarea diaria y en Caja › Cobros. Esta spec deja el lugar preparado.
    - **D14** se hace ahora, sin las marcas de la calle: "Pedidos para facturar" lista los pendientes del Marketplace y los internos.
    - **D10, el día de entrega:** sin la spec 10 no hay fecha. El aviso dice "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega", y si es para retirar, "Listo para retirar en Casa Central". La spec 10 suma la fecha en el mismo texto.
- **PQ3 — Test de concurrencia contra la base de prueba (R2, R5, §7 "Integración").** ✅ Aprobada como se propuso.
  - **Propuesta:** sumar al `pedidos.concurrent.test.ts` de la spec 8 (con `PEDIDOS_DB_TESTS=1`, sus comercios propios):
    1. dos facturaciones simultáneas del mismo pedido: una sola venta;
    2. la tarea de reservas corrida dos veces a la vez: libera una sola vez;
    3. si la venta falla dentro de la transacción, el pedido sigue `PENDIENTE` con su reserva y sin movimiento de stock.
  - Lo corro al cerrar la spec, con tu autorización.
- **PQ4 — Forma de pago cambiada en el POS (D3, "se puede cambiar, con aviso").** ✅ Aprobada como se propuso.
  - **Propuesta:** el POS precarga la de la condición; si el vendedor la cambia, muestra "La condición del pedido es Cuenta corriente" y deja seguir. El servidor acepta cualquier forma de pago válida con las reglas de siempre; la excepción de la cuenta corriente sin activar vale **solo** para un pedido `CONTRA_ENTREGA`. El vencimiento sale de la condición del pedido (D3) cuando la venta tiene una parte en cuenta corriente.
- **PQ5 — E2E de esta spec.** ✅ Aprobada como se propuso.
  - **Propuesta:** la fase 14 suma: "Generar venta" de un pedido con un renglón reducido y un artículo agregado → el stock baja lo facturado, la reserva queda en 0 → la tienda ve el pedido "Facturado" con lo facturado frente a lo pedido y el link a la factura; y "Volver a reservar" en un pedido con la reserva vencida (vencida por la API de prueba o por la tarea con `CRON_SECRET`). El comprobante es el mismo que usa la fase 8.

## Decisiones de implementación

- **PD1 — Schema (§5.1):**
  - `EstadoPedidoB2B` suma `FACTURADO`.
  - `PerfilProveedor.DiasVigenciaReserva Int @default(3)` (0 = no vence).
  - `PedidoB2B`: `ReservaVenceEn`, `ReservaVencida`, `ComprobanteVentaId @unique` (relación con `Comprobante`), `FechaFacturacion`, `UsuarioFacturacionId`, `AvisoFacturaPendiente` y el índice `[Estado, ReservaVencida, ReservaVenceEn]`.
  - `DetallePedidoB2B`: `CantidadFacturada` y `AgregadoAlFacturar`.
  - Migración `…_pedidos_venta`, aditiva: los pedidos que hoy tienen reserva quedan con `ReservaVenceEn` nulo (no vencen) hasta que se vuelvan a reservar.
- **PD2 — `crearVenta()` (núcleo, R7):** opciones nuevas, todas apagadas por defecto:
  - **`reservaPropia?: Map<articuloId, cantidad>`:** el control previo suma esa cantidad al disponible (D6). Con combos, a sus componentes.
  - **`antesDeComprobante?: (tx) => Promise<void>`:** corre al empezar la transacción, antes de crear el comprobante. El pedido lo usa para bloquear su fila (`SELECT … FOR UPDATE`), controlar que sigue `PENDIENTE` o `EN_REVISION` (si no, 409 "Este pedido ya fue facturado") y **liberar su reserva**, así el descuento atómico ve el stock libre (R4).
  - **`permitirDiferido?: boolean`** (por defecto `true`): con `false`, la venta nunca queda diferida (D8).
  - **`permitirCtaCteSinActivar?: boolean`:** saltea el control de `ActivarCtaCte` (D3, contra entrega).
  - Tests de caracterización: sin opciones, el resultado es idéntico al de hoy.
- **PD3 — Ciclo de vida y reserva:**
  - `estado.ts`: T8 `{ desde: ["PENDIENTE", "EN_REVISION"] (PQ1), accion: "FACTURAR", hacia: "FACTURADO", lado: ["PROVEEDOR"] }`, y el evento lleva el `ComprobanteId`.
  - `vencimiento.ts`:
    - `reservaVenceEn(fechaReserva, dias)`: las 23:59 (hora Argentina) del día de la reserva más los días; `null` con 0 (D11, R8);
    - `seleccionarVencidas()` y `seleccionarPorVencerHoy()`;
    - `liberarReservaVencida(tx, pedidoId)`: actualización condicional `ReservaVencida = false → true`, liberación y evento `RESERVA_VENCIDA` (R5);
    - `volverAReservar(db, …)`: como aceptar (lo que falta queda a reponer), con un vencimiento nuevo y el evento `VOLVER_A_RESERVAR` (D13).
  - `crearPedido.ts` guarda `ReservaVenceEn` donde hoy guarda `FechaReserva` (enviar, interno y aceptar).
- **PD4 — `facturarPedido.ts`:**
  - **`prepararVentaPedido(db, { tenantId, usuario, sucursalId, pedidoId, datos })`:**
    - el pedido es del comercio y está `PENDIENTE` o `EN_REVISION`;
    - la sucursal es el depósito (D1): si no, 400 "Este pedido se factura desde Depósito Central. Cambiá de sucursal";
    - el cliente de la venta es el del pedido (R3);
    - devuelve las opciones para `crearVenta()`: `descuentaStock: true` (D6, R9), `permitirDiferido: false` (D8), el `vencimientoPago` de la condición (D3), `permitirCtaCteSinActivar` si es contra entrega, la `reservaPropia` y los dos pasos.
  - **`alConfirmar`:** `transicionarPedido(FACTURAR)` con el comprobante; guarda `ComprobanteVentaId`, `FechaFacturacion`, `UsuarioFacturacionId` y la `CantidadFacturada` de cada renglón; suma los artículos agregados como renglones nuevos (pedido 0, marcados, con su foto y su precio, R3, D5); si estaba en revisión, guarda `FechaAceptacion`; deja `AvisoFacturaPendiente = true` si el comprobante va a ARCA.
  - **Después del commit (`avisarFactura`):** si el comprobante no es fiscal o ARCA lo autorizó: crea el link, avisa a la tienda (lo facturado frente a lo pedido, el texto de PQ2 y el link), registra `AVISO_FACTURA` y apaga `AvisoFacturaPendiente`. Si ARCA no lo autorizó, el aviso queda pendiente para la tarea diaria. Si el aviso falla, la venta igual queda hecha.
  - **`datosParaVenta(db, …)`:** lo que el POS precarga (cliente, renglones con pedido, reservado y precio, condición, depósito y nombre).
- **PD5 — Rutas:**
  - **`POST /api/comprobantes`:** el schema suma `pedidoB2BId` opcional. Con él:
    - pide `pedidos_b2b:set`, o, sin ese permiso, una caja abierta en la sucursal del depósito (D14, `CAJA-3`);
    - si el usuario tiene la caja abierta en otra sucursal, 409 "Tu caja está abierta en Local Centro: cambiá a esa sucursal";
    - llama a `crearVenta()` con lo que arma `prepararVentaPedido()` y, después, a `avisarFactura()`.
  - **`/api/portal-proveedor/pedidos`:** el detalle suma la venta (número, total, link, quién facturó), lo facturado por renglón y la reserva (vence, vencida); `?paraVenta=true`; el `PATCH` suma `VOLVER_A_RESERVAR`; la bandeja suma el estado `FACTURADO` y el filtro "Por vencer hoy".
  - **`/api/marketplace/pedidos`:** suma la factura (número, total, link o "se está corrigiendo") y lo facturado por renglón.
  - **`/api/caja/pedidos-para-facturar`** (`caja:get`): los pendientes cuyo depósito es la sucursal activa, y `?Id=&paraVenta=true` para el POS desde la caja.
  - **`/api/portal-proveedor/perfil`:** suma `diasVigenciaReserva`.
  - **`/api/cron/reservas-pedidos`** (`CRON_SECRET`): libera las vencidas (una transacción por pedido), avisa a proveedor y tienda, avisa las que vencen hoy y manda los avisos de factura pendientes con CAE. Se suma a `vercel.json` a las `0 9 * * *`.
- **PD6 — POS en modo pedido (D1, D2):**
  - `/ventas?pedido={id}` (y `&desde=caja`): pide `datosParaVenta`, carga el pedido en `useVentaStore` (estado `pedido` nuevo, que se limpia al facturar o al salir) y fija el cliente.
  - **Franja:** "Facturando el pedido PED-000123 de Almacén Don Pepe · Cuenta corriente", con "Salir del pedido".
  - **Renglones:** "pedido: 2" al lado de la cantidad, los agregados marcados "Agregado"; el buscador de siempre; los precios del pedido; el agregado toma la lista del cliente.
  - **Sucursal distinta:** el aviso de D1 y el botón de cobrar deshabilitado.
  - La venta manda `pedidoB2BId`; al terminar vuelve al detalle del pedido (o a Caja › Cobros).
- **PD7 — Caja › Cobros (D14):** pestañas "Cobros" y "Pedidos para facturar" (cliente, origen, total, condición, reserva) con "Facturar", que abre el POS en modo pedido.
- **PD8 — Interfaz:**
  - **Proveedor:**
    - detalle: "Generar venta", la factura con el link, lo pedido frente a lo facturado, quién facturó, "Reserva vencida el 05/12" con "Volver a reservar" y "Compartir aviso" (WhatsApp con el texto de PQ2 y el link);
    - bandeja: pestaña "Facturados", columna "Reserva vence" y filtro "Por vencer hoy";
    - perfil: "Días de vigencia de la reserva".
  - **Tienda:** "Facturado", la factura con su link, lo facturado frente a lo pedido, los agregados, "Reserva vencida" y "Facturado: la factura se está corrigiendo".

## Tareas (resumen; el detalle va en task.md al aprobar)

| # | Tarea | Depende de |
|---|---|---|
| T01 | Schema (PD1) y migración `…_pedidos_venta`. La aplica el líder, con autorización. | — |
| T02 | `crearVenta()`: opciones de PD2 con tests de caracterización (R7). | — |
| T03 | `estado.ts` (T8), `vencimiento.ts`, `ReservaVenceEn` en `crearPedido.ts` y volver a reservar, con tests. | T01 |
| T04 | `facturarPedido.ts` (preparar, `alConfirmar`, aviso después del commit, datos para el POS), con tests. | T02, T03 |
| T05 | Rutas: comprobantes con `pedidoB2BId`, pedidos del proveedor y de la tienda, perfil y `caja/pedidos-para-facturar`. | T04 |
| T06 | Tarea diaria `cron/reservas-pedidos` y `vercel.json`. | T03, T04 |
| T07 | Test de concurrencia ampliado (PQ3). | T05, T06 |
| T08 | POS en modo pedido (PD6). | T05 |
| T09 | Interfaz del proveedor y Caja › Cobros (PD7, PD8). | T05 |
| T10 | Interfaz de la tienda (PD8). | T05 |
| T11 | E2E: fase 14 (PQ5) y suite completa. | T08, T09, T10 |
| T12 | Documentación. | T11 |

**Qué puede ir en paralelo:** T02 con T01; T03 con T02; T06 con T05; T08, T09 y T10 entre sí; T07 con la interfaz.

## Verificación al cerrar

- `npx vitest run` completo, `npx tsc --noEmit`, `npx eslint src --quiet` y `git diff --check`.
- `PEDIDOS_DB_TESTS=1` sobre la base de prueba (PQ3).
- Fase 14 en verde y la suite E2E completa, con las fases 7 y 8 incluidas.
