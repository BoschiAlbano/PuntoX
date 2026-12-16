# SPEC-PROV-005 — Plan de implementación

> **Estado (16/12/2026):** ✅ **plan APROBADO por Albano el 16/12/2026**, con PQ1 a PQ6 como se propusieron (D22 a D27 de la spec 1.7.2). [Tareas](task.md) aprobadas el 16/12/2026; 🟢 **implementada y ✅ cerrada el 16/12/2026** (spec 1.7.5).
>
> El plan parte del código de `master` en `2891c15`, que ya integra PROV-002, CTA-001, PROV-003 y PROV-004, relevado el 16/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que la tienda vinculada arme un carrito por proveedor y envíe el pedido, y que el pedido **reserve el stock** en el depósito de pedidos. La reserva vale contra otra tienda y contra el mostrador del propio proveedor. El proveedor recibe los pedidos en una bandeja, acepta o rechaza los que están en revisión y carga pedidos internos.

**Arquitectura:**

- **Stock (núcleo):** `src/lib/stock/disponible.ts` es el único lugar del **disponible** (`Stock − CantidadReservada`, `STOCK-1`). Ahí viven también reservar y liberar, con SQL condicional y atómico, y `disponibleParaVenta()`, que usan el POS, el catálogo y los pedidos.
- **Pedidos:** `src/lib/pedidos/` reúne el ciclo de vida, el armado y la revisión:
  - `estado.ts`: la tabla única de transiciones, `transicionarPedido()` y el historial (D18, D19, `SIS-5`);
  - `revision.ts`: los motivos de D7;
  - `carrito.ts`: la validación de renglones, el total y el mínimo;
  - `crearPedido.ts`: el envío de la tienda y el pedido interno, en una transacción.
- **Rutas:**
  - las de la tienda (`/api/marketplace/*`) y las del proveedor (`/api/portal-proveedor/pedidos`) solo llaman a estas funciones;
  - el precio que ve la tienda sale de la misma resolución de lista que el catálogo (spec 7, D12).

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, Zustand, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.7.1: D1 a D21, R1 a R11, 32 escenarios y la tabla de [flujo-y-reglas §4.1](../flujo-y-reglas.md).

## Restricciones globales

- **Rutas:** cada lado filtra por su tenant (R4) y nunca toma un tenant del body. Toda ruta usa `getAuthContext({ permission, tipoComercio })` y `handleError`; los Zod van en `src/lib/validations/pedido.schema.ts`.
- **R2:** precios, totales, disponible, mínimo y motivos se calculan en el servidor. El body solo trae artículos, cantidades y elecciones.
- **R1:** la reserva y la liberación van siempre dentro de la transacción del pedido. `CantidadReservada` nunca baja de 0.
- **D18:** ninguna ruta escribe `PedidoB2B.Estado` directo. Lo controla un test.
- **R9:** sin pedidos, el POS y el stock se comportan como hoy. Lo cubren tests de caracterización.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit al cerrar la spec, cuando Albano lo pida. E2E completa al cerrar, con las fases 7 y 8 incluidas, porque la spec toca el schema y el POS.

## Punto de partida (código en `2891c15`)

| Tema | Hoy |
|---|---|
| **Stock del POS** | **Control previo:** `crearVenta()` (`src/lib/ventas/crearVenta.ts:255-307`) controla contra `ArticuloStock.Stock` de la sucursal, acumulando los renglones y los componentes de los combos. Lo saltea si el artículo permite stock negativo o no descuenta stock. El mensaje es "Stock insuficiente para X. Requerido: N, Disponible: M".<br>**Descuento atómico:** lo hace `createBaseComprobante()` (`src/lib/services/comprobantes.ts:446-470`), con `updateMany where Stock >= cantidad` (INV-01). Esa función la usan también otros comprobantes. |
| **Escrituras de stock** | • **Edición manual:** `PATCH /api/productos` (`route.ts:776-806`), con la diferencia sobre `StockAnterior` (INV-02). También el alta (`:463`).<br>• **Compras:** `crearCompra.ts:208` (suma).<br>• **Bajas manuales:** no hay pantalla (D15 solo alcanza a la edición de stock). |
| **Stock en pantalla** | • **POS:** el stock sale de `/api/ventas/productos` (`ArticuloStock` de la sucursal) y lo muestra `VentaProductoCard`.<br>• **Artículos:** muestra el stock de la sucursal activa; no hay otra pantalla de "stock por sucursal". |
| **Catálogo (spec 7)** | `disponibleEnDeposito(fila)` (`src/lib/marketplace/stock.ts`) devuelve el `Stock` del depósito. `armarCatalogo()` resuelve la lista de cada tienda con `listaParaCliente()`. |
| **Cuenta corriente (spec 3)** | `estadoDeClientes(db, tenantId, clienteIds, hoy)` (`src/lib/cuentaCorriente/movimientos.ts:173`) devuelve `{ saldo, vencido, diasAtraso, enEspera, ... }` por cliente, con el saldo único y la deuda vencida (`CTA-8`).<br>`Persona_Cliente` tiene `ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte` y `DiasPlazoPago`. |
| **Perfil del proveedor** | `leerPerfilProveedor()` y `guardarPerfilProveedor()` (`src/lib/proveedor/perfil.ts`), la ruta `/api/portal-proveedor/perfil` y `PerfilComercialForm.tsx`. El depósito se puede cambiar libremente: la R6 de la spec 2 queda abierta hasta D16. |
| **Sucursales** | `DELETE /api/sucursales?Id=` hace la baja lógica (`route.ts:235-305`) y no mira el depósito de pedidos. |
| **Avisos** | `notificarAdministradores(tenantId, datos)` (`src/lib/notificaciones/notificar.ts:62`). |
| **Concurrencia** | Patrón de tests contra la base DEV, salteados salvo una variable: `src/lib/caja/caja.concurrent.test.ts` (`CAJA_DB_TESTS=1`), con un comercio propio aislado. |
| **Percepciones** | La spec 4 (`SPEC-FISC-001`) está **pospuesta**: no hay cálculo de percepciones (`FISC-3`). |
| **Lo que está en la calle** | No existe todavía (spec 19). |
| **E2E** | La fase 14 tiene al proveedor y la tienda vinculados y dos artículos publicados ("E2E Pub"), uno pausado. |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Se publican como 1.7.2 al aprobar el plan:

1. **Estados que existen hoy:** `EstadoPedidoB2B` nace con los cuatro de esta spec. Por eso `TRANSICIONES` tiene hoy solo las filas cuyos estados existen: T1, T2, T5, T6 y T7. Las specs 9, 11, 19, 22 y 24 suman las suyas cuando agregan sus estados.
   - El escenario "Transición que no está en la tabla" (cancelar un `FACTURADO`) se prueba con la spec 9.
   - Acá se prueba con transiciones inválidas entre los cuatro estados, por ejemplo cancelar un `CANCELADO` o aceptar un `PENDIENTE`.
2. **`AccionPedidoB2B`:** se crea con todas las acciones de §5.1 y suma **`ENTREGAR_SIN_SENAL`** (T19, flujo-y-reglas 1.4.0), que faltaba en la lista. Así las specs siguientes no tienen que tocar el enum.
3. **D1, D13 y D15, partes que dependen de specs futuras:**
   - **D1 y D15:** todavía no existe lo que está en la calle (spec 19). El disponible es `Stock − CantidadReservada`, y el aviso de D15 habla solo de lo reservado.
   - **D13:** no hay cobros a rendir (spec 20). "Lo que debe" muestra saldo, vencido y "A cuenta de pedidos sin facturar" (`enEspera` de la spec 3).
   - Las specs 19 y 20 lo completan en el mismo lugar.
4. **D2, alcance del cambio en el núcleo:**
   - **Control previo:** `crearVenta()` pasa a controlar contra el disponible de la **sucursal de la venta**.
   - **Descuento atómico:** también cambia, porque si no dos ventas simultáneas podrían llevarse lo reservado. Pasa a `Stock − CantidadReservada >= cantidad`, con SQL directo (PD2).
   - **Otros comprobantes:** el descuento de `createBaseComprobante()` sigue como hoy para el resto (la spec 9 resuelve cómo la factura de un pedido usa su propia reserva).
5. **§9 Estructura:** faltan estos archivos:
   - `src/lib/marketplace/stock.ts` (`disponibleEnDeposito` resta lo reservado);
   - `src/app/api/ventas/productos/route.ts` y `VentaProductoCard.tsx` (el POS muestra el disponible);
   - `src/lib/proveedor/perfil.ts` y `PerfilComercialForm.tsx` (la sección "Pedidos");
   - `src/lib/services/comprobantes.ts` (descuento contra el disponible);
   - el test de concurrencia `src/lib/pedidos/pedidos.concurrent.test.ts`.

## Decisiones de Albano (16/12/2026)

- **PQ1 — Percepción estimada en el carrito (D3, Q5).** ✅ Aprobada como se propuso. Depende de la spec 4, que está pospuesta: no hay cálculo de percepciones.
  - **Propuesta:** por ahora el carrito **no muestra percepción**, y la respuesta de validar trae `percepcionEstimada: null`.
  - Cuando se implemente la spec 4, se suma en ese mismo campo, sin tocar el resto. El mínimo ya no las cuenta (D5).
- **PQ2 — Qué ve la tienda cuando no alcanza el stock (D4).** ✅ Aprobada como se propuso. El escenario dice "Quedan 0 cajas de Coca-Cola". Pero si la publicación muestra el stock por **rango**, ese texto revela el número exacto que la spec 7 oculta (`TIENDA-1`).
  - **Propuesta:**
    - con `EXACTO`: "Quedan N cajas de Coca-Cola";
    - con `RANGO`: "No hay stock suficiente de Coca-Cola para esa cantidad", sin número.
  - Vale en el carrito, al enviar y al repetir un pedido.
- **PQ3 — Test de concurrencia contra la base de prueba (R1, §7 "Integración").** ✅ Aprobada como se propuso. La reserva condicional solo se puede probar de verdad en PostgreSQL.
  - **Propuesta:** `pedidos.concurrent.test.ts`, como el de caja:
    - corre solo con `PEDIDOS_DB_TESTS=1`;
    - usa un proveedor y una tienda **propios y aislados** ("PROV-005 concurrencia"), y borra sus pedidos al empezar y al terminar.
  - **Qué prueba:**
    1. dos pedidos simultáneos por el último stock;
    2. una venta del POS contra un pedido;
    3. cancelar y rechazar liberan la reserva;
    4. la reserva nunca queda negativa.
  - Lo corro al cerrar la spec, con tu autorización de usar la base de prueba.
- **PQ4 — Aviso de stock negativo en el POS (D2, Q2).** ✅ Aprobada como se propuso. Un artículo que permite stock negativo se puede vender aunque esté reservado, "con aviso".
  - **Propuesta:**
    - la venta responde además `avisosStock: ["Hay 8 reservadas para pedidos de Coca-Cola"]`;
    - el POS lo muestra como aviso amarillo después de cobrar, sin frenar la venta;
    - el buscador ya muestra "(8 reservadas)" antes de cobrar.
- **PQ5 — Dónde se guarda el carrito (D3, Q4).** ✅ Aprobada como se propuso. El carrito vive en el navegador.
  - **Propuesta:** se guarda en el almacenamiento local, separado por comercio y usuario, para que dos usuarios de la misma computadora no se mezclen. Al cerrar sesión no se borra.
  - Cada renglón guarda solo el artículo, la cantidad y el proveedor; el resto se pide de nuevo a `validar`.
- **PQ6 — E2E de esta spec.** ✅ Aprobada como se propuso. La spec dice que suma el recorrido "pedir → reserva → cancelar" a la fase 14.
  - **Propuesta:** sumar también, porque la fase ya tiene todo armado:
    1. un pedido aceptado desde la bandeja;
    2. uno rechazado con motivo;
    3. la prueba de que el POS del proveedor no vende lo reservado.
  - La fase completa del circuito (facturar y entregar) sigue siendo de la spec 9.

## Decisiones de implementación

- **PD1 — `src/lib/stock/disponible.ts`:**
  - **`disponible(fila)`:** `Stock − CantidadReservada`. La spec 19 le resta lo que está en la calle.
  - **`disponibleParaVenta(db, { tenantId, sucursalId, articuloIds })`:** el disponible por artículo y sucursal.
  - **`reservar(tx, { articuloId, sucursalId, cantidad })`:** un `UPDATE … SET "CantidadReservada" = "CantidadReservada" + $c WHERE … AND "Stock" - "CantidadReservada" >= $c` con `$executeRaw`. Devuelve si alcanzó.
  - **`reservarHasta(tx, …)`:** reserva lo que haya, para pedir sin stock y para aceptar (D4, D8). Usa `LEAST(...)` y `RETURNING`.
  - **`liberar(tx, …)`:** resta con `GREATEST(… - $c, 0)`, para que nunca baje de 0 (R1).
  - **`comprometido(db, …)`:** lo reservado, para el aviso de D15.
  - **Sin fila de stock en el depósito** el disponible es 0.
  - **Artículos que no descuentan stock** nunca reservan (`STOCK-11`).
- **PD2 — POS (R7, D2):**
  - **Control previo:** `crearVenta()` lee `CantidadReservada` junto con `Stock` y controla contra el disponible, con los mismos mensajes ("Disponible: M"). Con un artículo que permite stock negativo, deja pasar y arma `avisosStock` (PQ4).
  - **Descuento atómico:** en `createBaseComprobante()`, cuando el artículo no permite negativo, pasa a SQL directo con `"Stock" - "CantidadReservada" >= $c`.
  - **Lo que no cambia:** sin reservas, el resultado es idéntico al de hoy. Lo cubren tests de caracterización (R9) y los tests actuales de `crearVenta`.
  - **Combos:** controlan el disponible de sus componentes.
- **PD3 — `src/lib/pedidos/estado.ts` (D18, D19, D20):**
  - **`TRANSICIONES`:** la tabla como datos `{ id: "T5", desde: ["EN_REVISION"], accion: "ACEPTAR", hacia: "PENDIENTE", lado }`.
  - **`transicionarPedido(tx, { pedidoId, tenantLado, accion, usuarioId, datos })`:**
    1. busca la fila de la tabla; si no existe, 409 "El pedido está X: no se puede Y";
    2. hace el `updateMany where { Id, Estado: desde }`; con 0 filas, 409 con el estado nuevo;
    3. registra el evento en la misma transacción.
  - **`registrarEventoPedido()`:** los hechos sin cambio de estado.
  - **`resumenPedido()`:** arma el estado de la mercadería. El pago y la rendición devuelven "Sin factura" y nada, hasta las specs 9 y 20.
  - **Test de escrituras:** un test busca `Estado:` en escrituras de `pedidoB2B` fuera de `estado.ts`.
  - **Visibilidad de los eventos:** `VisibleTienda` se fija por acción, con la lista de D19.
- **PD4 — `revision.ts` (D7):** `motivosRevision({ vinculo, cliente, estadoCta, perfil, condicionPago, total, enCursoCtaCte })` devuelve `{ motivo, detalle, todos[] }`.
  - **Orden de los motivos:** `VINCULO_SUSPENDIDO`, `DEUDA_VENCIDA` (días de atraso mayores a la tolerancia), `SUPERA_CREDITO` (solo con cuenta corriente y límite) y `REVISION_MANUAL`.
  - **Textos de detalle:** "Debe $85.000 vencidos hace 12 días" y "Supera el crédito disponible de $30.000".
  - **Origen de los datos:** el saldo, lo vencido y lo en curso se leen en la transacción del pedido (R5), con `estadoDeClientes()` y la suma de los `PENDIENTE` a cuenta corriente.
- **PD5 — `carrito.ts` y `crearPedido.ts`:**
  - **`validarCarrito(db, { tienda, proveedorId, renglones })`:**
    - el precio sale de la lista de la tienda, con la misma resolución que el catálogo: se extrae a `src/lib/marketplace/precioTienda.ts`, que también usa `catalogo.ts`;
    - controla publicación, mínimo, múltiplo y disponible, con los textos de PQ2;
    - el total es con IVA y sin percepciones;
    - devuelve el monto mínimo y lo que falta, lo que debe (D13), las condiciones de pago permitidas y si el proveedor ofrece retiro.
  - **`enviarPedido(tx, …)`:**
    1. revalida todo con la transacción;
    2. si no llega al monto mínimo, 400 `MONTO_MINIMO_NO_ALCANZADO`;
    3. calcula los motivos de revisión;
    4. toma el número con `UPDATE "PerfilProveedor" SET "UltimoNumeroPedido" = +1 RETURNING`;
    5. crea el pedido y sus renglones con las fotos (D11);
    6. sin motivos, reserva, y lo que no se puede reservar rechaza el pedido (D4) o queda "a reponer" si la publicación lo permite;
    7. registra el evento y avisa.
  - **`crearPedidoInterno`:** igual, sin revisión (Q3). Con `?validar=true` devuelve los avisos sin guardar.
  - **Número visible:** `PED-` más 6 dígitos.
- **PD6 — Perfil y depósito (D16):**
  - `depositoEnUso(db, tenantId, sucursalId)` en `src/lib/proveedor/depositoEnUso.ts` cuenta los pedidos abiertos: los que no están en un estado final.
  - Lo usan `guardarPerfilProveedor()` (cambiar el depósito) y `DELETE /api/sucursales` (dar de baja la sucursal que es el depósito), con 400 y los textos de D16.
  - El perfil suma los campos de pedidos de §5.1 y la sección "Pedidos" en el formulario.
- **PD7 — D15 en Artículos:**
  - `PATCH /api/productos` con stock: si el stock nuevo de la sucursal queda por debajo de `CantidadReservada` y no viene `confirmarBajoComprometido: true`, responde 400 con `code: "STOCK_BAJO_COMPROMETIDO"` y `details: { reservado }`.
  - El formulario muestra el aviso y reenvía con la confirmación.
  - Sin reservas, nunca aparece.
- **PD8 — Rutas:** las de §5.2, más `GET /api/portal-proveedor/pedidos/resumen`, que da el número de pedidos en revisión para el menú.
  - Las respuestas de la tienda nunca traen nombres de empleados ni eventos internos (D19).
  - El GET del detalle trae la línea de tiempo.
- **PD9 — Interfaz:**
  - **Carrito:** `useCarritoB2BStore` en Zustand, con persistencia (PQ5).
  - **Tarjetas:** `TarjetaCatalogo` suma la cantidad (de a múltiplo, desde el mínimo) y "Agregar", solo si el vínculo permite pedir.
  - **Páginas de la tienda:** `/compras/marketplace/carrito`, `/compras/marketplace/pedidos` y `/[id]`.
  - **Páginas del proveedor:** `/portal-proveedor/pedidos`, `/[id]` y `/new`.
  - **Menú:**
    - Proveedor → "Pedidos", con el número de pedidos en revisión.
    - Compras → "Mis pedidos" de la tienda y el ícono del carrito.
  - **"Repetir pedido":** sigue D21, Q10 y Q11.
- **PD10 — Permisos:**
  - Módulo `pedidos_b2b` (`page`, `get`, `set`, `tipos: ["PROVEEDOR"]`).
  - La tienda usa `marketplace:get` para ver y `marketplace:set` para enviar y cancelar.
  - Las rutas nuevas se suman a `permisos-rutas.test.ts`.

## Tareas (resumen; el detalle va en task.md al aprobar)

| # | Tarea | Depende de |
|---|---|---|
| T01 | Schema (§5.1 con las correcciones) y migración `…_pedidos_b2b`. La aplica el líder, con autorización. | — |
| T02 | Módulo `pedidos_b2b`, menú y tests de permisos. | — |
| T03 | `src/lib/stock/disponible.ts` y `src/lib/proveedor/depositoEnUso.ts`, con tests. | T01 |
| T04 | `src/lib/pedidos/estado.ts` (tabla, transiciones, eventos y resumen), con el test de escrituras. | T01 |
| T05 | `revision.ts`, `carrito.ts`, `precioTienda.ts`, `crearPedido.ts`, el número y el Zod, con tests. | T03, T04 |
| T06 | Núcleo: POS contra el disponible (PD2), catálogo que resta lo reservado, D15 en productos, D16 en el perfil y en sucursales, y la sección de pedidos del perfil (API). | T03 |
| T07 | API de la tienda: `carrito/validar` y `pedidos` (GET, POST y PATCH). | T02, T05 |
| T08 | API del proveedor: `pedidos` (GET, POST y PATCH) y `resumen`. | T02, T05 |
| T09 | Test de concurrencia contra la base de prueba (PQ3). | T05, T06 |
| T10 | Interfaz de la tienda: carrito, "Agregar" en el catálogo, Mis pedidos, detalle y "Repetir pedido". | T07 |
| T11 | Interfaz del proveedor: bandeja, detalle, pedido interno y sección "Pedidos" del perfil. | T08, T06 |
| T12 | Interfaz del núcleo: el POS con disponible y reservadas, la columna "Reservado" en Artículos y los avisos de D15 y D16. | T06 |
| T13 | E2E: pasos de la fase 14 (PQ6) y suite completa. | T10, T11, T12 |
| T14 | Documentación: módulo nuevo `pedidos-b2b.md`, ventas, productos, API, permisos, CHANGELOG, ROADMAP y ESTADO_ACTUAL. | T13 |

**Qué puede ir en paralelo:**

- T02 con T01.
- T03 y T04 entre sí.
- T06 con T05.
- T07 y T08 entre sí.
- T10, T11 y T12 entre sí.

## Verificación al cerrar

- `npx vitest run` completo, `npx tsc --noEmit`, `npx eslint src --quiet` y `git diff --check`.
- `PEDIDOS_DB_TESTS=1` sobre la base de prueba (PQ3).
- Fase 14 en verde y la suite E2E completa, con las fases 7 y 8 incluidas.
