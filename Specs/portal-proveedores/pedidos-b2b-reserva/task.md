# Tareas — SPEC-PROV-005: pedidos B2B con reserva de stock

Fase 3 SDD. Spec: [spec.md](spec.md) v1.7.4 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 16/12/2026 (PD1 a PD10; PQ1 a PQ6 = D22 a D27 de la spec).

**Estado:** ✅ aprobadas por Albano el 16/12/2026. 🟢 Implementada y ✅ **cerrada el 16/12/2026** (T01–T14; ver la verificación final al pie).
**Base:** `master` en `2891c15` (hasta PROV-004 integrada).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.

**Fases E2E afectadas:** la 14 suma pasos (D27); la 7 y la 8 (caja y ventas) por el cambio del POS: tienen que seguir en verde sin cambios.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. Dueños: `permissions.ts`, `routePermissions.ts`, `Sidebar.tsx` → T02; `crearVenta.ts`, `services/comprobantes.ts`, `marketplace/stock.ts`, `catalogo.ts`, `api/productos/route.ts`, `api/sucursales/route.ts`, `proveedor/perfil.ts`, `api/portal-proveedor/perfil` → T06; `useMarketplace.ts`, `TarjetaCatalogo.tsx`, `MisProveedores.tsx` → T10; `PerfilComercialForm.tsx` → T11; `VentaProductoCard.tsx`, `ProductoCRUD.tsx`, `ProductoForm.tsx` → T12; `permisos-rutas.test.ts` → T07 y T08 en secciones distintas (si corren en paralelo, lo integra el Líder).
- **R1:** reservar y liberar solo con las funciones de `src/lib/stock/disponible.ts`, dentro de la transacción del pedido.
- **D18:** `PedidoB2B.Estado` solo se escribe en `src/lib/pedidos/estado.ts`.
- **R2:** nada de precios, totales ni disponible del body.
- **R4:** cada ruta filtra por el tenant de su lado.
- **R9:** sin reservas, el POS y el stock dan el mismo resultado que hoy.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod en `pedido.schema.ts`, caso en `permisos-rutas.test.ts` y línea en `docs/API.md` (T14).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-005-T01 | Esquema y migración | — |
| PROV-005-T02 | Permisos, módulo y menú | — |
| PROV-005-T03 | Disponible, reserva y depósito en uso | T01 |
| PROV-005-T04 | Ciclo de vida: tabla de estados, transiciones e historial | T01 |
| PROV-005-T05 | Revisión, carrito, precio de la tienda y creación del pedido | T03, T04 |
| PROV-005-T06 | Núcleo: POS, catálogo, productos (D15), perfil y sucursales (D16) | T03 |
| PROV-005-T07 | API de la tienda: carrito y pedidos | T02, T05 |
| PROV-005-T08 | API del proveedor: pedidos y resumen | T02, T05 |
| PROV-005-T09 | Test de concurrencia contra la base de prueba | T05, T06 |
| PROV-005-T10 | Interfaz de la tienda | T07 |
| PROV-005-T11 | Interfaz del proveedor | T08, T06 |
| PROV-005-T12 | Interfaz del núcleo: POS, Artículos y avisos | T06 |
| PROV-005-T13 | E2E: fase 14 y suite completa | T10, T11, T12 |
| PROV-005-T14 | Documentación y cierre | T13 |

Orden: (T01 ∥ T02) → (T03 ∥ T04) → (T05 ∥ T06) → (T07 ∥ T08 ∥ T09) → (T10 ∥ T11 ∥ T12) → T13 → T14.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/20261216120000_pedidos_b2b/migration.sql` (nueva).
- **Criterios de aceptación:** §5.1 de la spec 1.7.2: enums `EstadoPedidoB2B` (4), `AccionPedidoB2B` (con `ENTREGAR_SIN_SENAL`), `OrigenPedidoB2B`, `FormaEntregaPedido`, `CondicionPagoPedido`, `MotivoRevisionPedido`; `ArticuloStock.CantidadReservada` (default 0); campos de pedidos en `PerfilProveedor`; `PedidoB2B`, `DetallePedidoB2B` y `PedidoB2BEvento` con sus índices y relaciones (`Tenant` como proveedor y como tienda, `Persona_Cliente`, `Sucursal` de entrega y depósito, `Articulo`, el pedido en el detalle y el evento), borrados `RESTRICT`. Aditiva; deja `CantidadReservada` en 0. `prisma validate`/`generate` limpios.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`.
- ✅ **Escrita y aplicada 16/12/2026** (base Supabase de prueba, autorizada por Albano; después se reinició `next dev`). Migración `20261216120000_pedidos_b2b`, aditiva: deja `CantidadReservada` en 0.

### Tarea 2 — Permisos, módulo y menú

- **Archivos:** `src/lib/constants/permissions.ts` (+ test), `src/lib/tenant/modulos.test.ts`, `src/lib/permissions/routePermissions.ts` (+ test), `src/components/dashboard/Sidebar.tsx` (+ test), `src/components/empleados/RolForm.test.tsx` si cambian los números.
- **Criterios de aceptación:** módulo `pedidos_b2b` (`page/get/set`, `tipos: ["PROVEEDOR"]`); el proveedor pasa a 19 módulos y 54 claves, la tienda sigue con 17 y 48. Menú Proveedor → "Pedidos" (`/portal-proveedor/pedidos`, `pedidos_b2b:page`) después de "Publicaciones". Menú Compras (tienda) → "Mis pedidos" (`/compras/marketplace/pedidos`, `marketplace:page`) después de "Mis proveedores". `routePermissions` mapea `/portal-proveedor/pedidos` a `pedidos_b2b:page`. El número de pedidos en revisión del menú lo agrega T11.
- **Pruebas:** `permissions.test.ts`, `modulos.test.ts`, `routePermissions.test.ts`, `Sidebar.test.tsx`.
- ✅ **Hecha 16/12/2026.** Módulo `pedidos_b2b`: el proveedor ve 19 módulos y 54 claves; la tienda, 17 y 48. Menús "Pedidos" (proveedor) y "Mis pedidos" (tienda).

### Tarea 3 — Disponible, reserva y depósito en uso

- **Archivos:** `src/lib/stock/disponible.ts` (+ test), `src/lib/proveedor/depositoEnUso.ts` (+ test) (nuevos).
- **Criterios de aceptación:** PD1 y PD6. `disponible(fila)`, `disponibleParaVenta(db, …)`, `reservar(tx, …)` (todo o nada, SQL condicional `Stock - CantidadReservada >= c`), `reservarHasta(tx, …)` (lo que haya, con `RETURNING`), `liberar(tx, …)` (nunca debajo de 0), `comprometido(db, …)`; sin fila de stock el disponible es 0; artículos que no descuentan stock no reservan (`STOCK-11`). `depositoEnUso(db, tenantId, sucursalId)` → `{ enUso, pedidosAbiertos }` (abiertos = no `CANCELADO`, `RECHAZADO`, `ENTREGADO`, `ENTREGADO_PARCIAL` ni `ANULADO`; con los estados de hoy, `EN_REVISION` y `PENDIENTE`) y el texto de D16.
- **Pruebas:** unitarias con `$executeRaw`/`$queryRaw` mockeados (forma del SQL y parámetros), multi-tenant en `depositoEnUso`.
- ✅ **Hecha 16/12/2026.** `src/lib/stock/disponible.ts` y `src/lib/proveedor/depositoEnUso.ts`, con sus tests.

### Tarea 4 — Ciclo de vida: tabla de estados, transiciones e historial

- **Archivos:** `src/lib/pedidos/estado.ts`, `src/lib/pedidos/estado.test.ts`, `src/lib/pedidos/estado-escrituras.test.ts` (nuevos).
- **Criterios de aceptación:** PD3 y D18 a D20. `TRANSICIONES` con T1, T2, T5, T6 y T7; `transicionarPedido(tx, …)` (409 "El pedido está X: no se puede Y" si no hay fila; actualización condicional, 409 con el estado nuevo si cambió; evento en la misma transacción, sin evento si falla); `registrarEventoPedido(tx, …)`; `VisibleTienda` por acción (D19); `resumenPedido()`; `textoEstado()` para las pantallas ("En revisión del proveedor", "Pendiente", "Rechazado", "Cancelado"). El test de escrituras recorre `src/` y falla si encuentra una escritura de `Estado` de `pedidoB2B` fuera de `estado.ts`.
- **Pruebas:** cada fila válida, transiciones inválidas entre los cuatro estados, dos usuarios a la vez (la segunda actualización con 0 filas), eventos y visibilidad.
- ✅ **Hecha 16/12/2026.** `src/lib/pedidos/estado.ts` con T1, T2, T5, T6 y T7. Decisiones de Albano durante la tarea (spec 1.7.3): 409 con el texto de pantalla, la cancelación y el pedido interno visibles a la tienda, 403 por una acción del otro lado.

### Tarea 5 — Revisión, carrito, precio de la tienda y creación del pedido

- **Archivos:** `src/lib/pedidos/revision.ts`, `carrito.ts`, `crearPedido.ts`, `numero.ts`, `index.ts`; `src/lib/marketplace/precioTienda.ts` (extraído de `catalogo.ts`: sólo lo crea, `catalogo.ts` lo adopta en T06); `src/lib/validations/pedido.schema.ts`; tests (nuevos).
- **Criterios de aceptación:** PD4 y PD5. Motivos de D7 en orden con su detalle; crédito con pedidos `PENDIENTE` a cuenta corriente; contra entrega sin control de crédito; `validarCarrito` con precio de la lista de la tienda, mínimo, múltiplo, disponible (textos de D23), total con IVA sin percepciones, `percepcionEstimada: null` (D22), monto mínimo y faltante, lo que debe (D13: saldo, vencido, a cuenta de pedidos sin facturar), condiciones permitidas (D6) y retiro (D17); `enviarPedido` (vínculo que permite pedir, `MONTO_MINIMO_NO_ALCANZADO`, R11, número atómico, fotos D11, reserva o revisión, "a reponer" con pedir sin stock, evento, aviso); `crearPedidoInterno` (cualquier artículo activo por unidad, mínimo y múltiplo si está publicado, monto mínimo, sin revisión, `validar` devuelve los avisos); `aceptarPedido`, `rechazarPedido`, `cancelarPedido`, `cambiarFormaEntrega` (con `transicionarPedido` y liberar/reservar). Zod de todas las rutas de §5.2.
- **Pruebas:** unitarias con Prisma mockeado: cada motivo, mínimo, múltiplo, sin stock con y sin "pedir sin stock", `STOCK-11`, precio del momento, monto mínimo, condición no permitida, retiro, interno con avisos, aceptar con menos stock, rechazar y cancelar liberan.
- ✅ **Hecha 16/12/2026.** `src/lib/pedidos/{revision,carrito,crearPedido,numero,index}.ts`, `src/lib/marketplace/precioTienda.ts` y `src/lib/validations/pedido.schema.ts`, con sus tests.

### Tarea 6 — Núcleo: POS, catálogo, productos (D15), perfil y sucursales (D16)

- **Archivos:** `src/lib/ventas/crearVenta.ts`, `src/lib/services/comprobantes.ts`, `src/lib/marketplace/stock.ts`, `src/lib/marketplace/catalogo.ts`, `src/app/api/ventas/productos/route.ts`, `src/app/api/productos/route.ts`, `src/app/api/sucursales/route.ts`, `src/lib/proveedor/perfil.ts`, `src/app/api/portal-proveedor/perfil/route.ts`, y sus tests.
- **Criterios de aceptación:** PD2 (control contra el disponible, mismo mensaje; `avisosStock` con stock negativo permitido, D25; descuento atómico con `Stock - CantidadReservada`; sin reservas, idéntico a hoy); el catálogo resta lo reservado (R6) y usa `precioTienda.ts`; `/api/ventas/productos` devuelve además `CantidadReservada` y `Disponible`; PD7 (`STOCK_BAJO_COMPROMETIDO` en `PATCH /api/productos`); PD6 (perfil con los campos de pedidos y D16 al cambiar el depósito; `DELETE /api/sucursales` con D16).
- **Pruebas:** caracterización de `crearVenta` sin reservas (R9), venta contra lo reservado, stock negativo con aviso, combos; catálogo con reservas; D15 y D16.
- ✅ **Hecha 16/12/2026.** Sin reservas, `crearVenta` da lo mismo que antes (tests de caracterización); el descuento atómico pasó a SQL con `"Stock" - "CantidadReservada" >= cantidad`.

### Tarea 7 — API de la tienda: carrito y pedidos

- **Archivos:** `src/app/api/marketplace/carrito/validar/route.ts`, `src/app/api/marketplace/pedidos/route.ts` (+ tests); `permisos-rutas.test.ts`.
- **Criterios de aceptación:** §5.2: `POST carrito/validar` (`marketplace:get`, no guarda nada); `GET pedidos` (paginado `?estado=&proveedorId=`, `?Id=` con renglones, reservas, a reponer, línea de tiempo sin nombres ni eventos internos), `POST` (envía), `PATCH { id, accion: CANCELAR }`. Pedidos internos de un cliente vinculado aparecen (por `TiendaTenantId`). Sólo pedidos de la tienda de la sesión (R4).
- **Pruebas:** cada camino, 409, multi-tenant, permisos y tipo de comercio.
- ✅ **Hecha 16/12/2026.** `src/app/api/marketplace/{carrito/validar,pedidos}/route.ts`, con sus tests y los casos de `permisos-rutas.test.ts`.

### Tarea 8 — API del proveedor: pedidos y resumen

- **Archivos:** `src/app/api/portal-proveedor/pedidos/route.ts`, `src/app/api/portal-proveedor/pedidos/resumen/route.ts` (+ tests); `permisos-rutas.test.ts`.
- **Criterios de aceptación:** §5.2: `GET` bandeja (`?estado=&origen=&q=&clienteId=`, `?Id=` el detalle con la línea de tiempo completa), `POST` interno (`?validar=true`), `PATCH { id, accion: ACEPTAR | RECHAZAR | CAMBIAR_FORMA_ENTREGA, motivo?, formaEntrega? }`; `GET resumen` → `{ enRevision }`. Sólo pedidos del proveedor de la sesión.
- **Pruebas:** cada camino, 409, multi-tenant, permisos y tipo de comercio.
- ✅ **Hecha 16/12/2026.** `src/app/api/portal-proveedor/pedidos/route.ts` y `resumen/route.ts`, con sus tests y los casos de `permisos-rutas.test.ts`.

### Tarea 9 — Test de concurrencia contra la base de prueba

- **Archivos:** `src/lib/pedidos/pedidos.concurrent.test.ts` (nuevo).
- **Criterios de aceptación (D24):** se saltea sin `PEDIDOS_DB_TESTS=1`; comercio proveedor y tienda propios ("PROV-005 concurrencia"), reutilizados si existen; borra sus pedidos al empezar y terminar; nunca toca otro comercio. Escenarios: dos pedidos simultáneos por el último stock (uno reserva, el otro 400 sin crear pedido); venta del POS contra un pedido; cancelar y rechazar liberan; aceptar y cancelar a la vez (409 al segundo); `CantidadReservada` nunca negativa. Lo corre el Líder con autorización.
- ✅ **Hecha; corrida el 16/12/2026** (madrugada) contra la base de prueba, con autorización de Albano: **17/17 en 264 s**. Crea los comercios "PROV-005 concurrencia" (proveedor y tienda) y el usuario `prov005conc_admin`, que quedan para reutilizar. Variables opcionales: `PEDIDOS_DB_INFORME=<archivo>` (informe completo) y `PEDIDOS_DB_CONSERVAR=1` (no borra los pedidos al terminar). Enviar un pedido tardó ~3,3 s (anotado en el ROADMAP).

### Tarea 10 — Interfaz de la tienda

- **Archivos:** `src/store/useCarritoB2BStore.ts` (nuevo); `src/hooks/useMarketplace.ts`; `src/components/marketplace/TarjetaCatalogo.tsx` y `Catalogo.tsx` ("Agregar"); `src/components/marketplace/carrito/*`, `src/components/marketplace/pedidos/*` (nuevos); páginas `src/app/(dashboard)/compras/marketplace/carrito`, `pedidos` y `pedidos/[id]` (nuevas); `MisProveedores.tsx` si hace falta; ícono del carrito.
- **Criterios de aceptación:** §5.4 Tienda, D3, D17, D21, D22, D23, D26: carrito por proveedor validado en el servidor, barra hacia el mínimo, errores por renglón, lo que debe "Según {proveedor}", condición de pago, sucursal de entrega, forma de entrega si hay retiro, notas, "Enviar pedido" deshabilitado con el motivo; Mis pedidos y detalle con estado, reservado, a reponer, línea de tiempo y "Cancelar pedido"; "Repetir pedido" (sumar o reemplazar, ajustes y no disponibles).
- **Pruebas:** de componente: carrito, mínimo, errores, envío, Mis pedidos, cancelar, repetir.
- ✅ **Hecha 16/12/2026; ajustada el 16/12/2026** por la decisión de Albano (spec 1.7.4): la tienda ve el motivo de la revisión en su línea de tiempo y, con el vínculo suspendido, "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar". El ícono del carrito quedó en el catálogo y en Mis pedidos, no en el encabezado global (ROADMAP).

### Tarea 11 — Interfaz del proveedor

- **Archivos:** `src/components/portal-proveedor/pedidos/*` (nuevos); páginas `src/app/(dashboard)/portal-proveedor/pedidos`, `[id]` y `new` (nuevas); `PerfilComercialForm.tsx` (sección "Pedidos"); `Sidebar.tsx` sólo para el número de pedidos en revisión (después de T02).
- **Criterios de aceptación:** §5.4 Proveedor: bandeja con pestañas (En revisión destacada con el motivo, Pendientes, Rechazados, Cancelados), filtros por origen y cliente, columna "Entrega"; detalle con renglones (pedido, reservado, a reponer), revisión, línea de tiempo completa, "Aceptar", "Rechazar" (con motivo) y "Cambiar a retiro/reparto"; pedido interno con avisos antes de guardar; perfil con monto mínimo, condiciones, tolerancia, "Revisar todos los pedidos" y "Los clientes pueden retirar en el local".
- **Pruebas:** de componente: bandeja, detalle, aceptar y rechazar, interno con avisos, perfil.
- ✅ **Hecha 16/12/2026.** Pendiente anotado en el ROADMAP: un empleado sin acceso al perfil ve "Cambiar a retiro" y las tres condiciones en el pedido interno (la API lo rechaza).

### Tarea 12 — Interfaz del núcleo: POS, Artículos y avisos

- **Archivos:** `src/components/ventas/VentaProductoCard.tsx` (y lo que muestre el stock en el POS), el aviso `avisosStock` después de cobrar; `src/components/productos/ProductoCRUD.tsx` (columna "Reservado" si hay reservas), `ProductoForm.tsx` / `AddStockModal.tsx` (aviso D15 con "Confirmar"); pantalla de sucursales (mensaje D16).
- **Criterios de aceptación:** el POS muestra el disponible y "(N reservadas)"; sin reservas se ve igual que hoy; D15 y D16 como §5.4 Núcleo.
- **Pruebas:** de componente.
- ✅ **Hecha 16/12/2026.** También se corrigió el "[object Object]" del error al cobrar en `VentaFooter` (`extractErrorMessage`). Pendiente anotado: `AddStockModal` no muestra un toast si falla el guardado.

### Tarea 13 — E2E: fase 14 y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts`, `README-fase-14.md`.
- **Criterios de aceptación (D27):** la tienda agrega al carrito y envía → el pedido queda `PENDIENTE` con reserva y el disponible baja en el catálogo; la tienda cancela → se libera; un pedido en revisión (con "Revisar todos los pedidos" prendido) se acepta desde la bandeja; otro se rechaza con motivo y la tienda lo ve; el POS del proveedor no vende lo reservado. Repetible. Fase 14 dos veces en verde y suite completa.
- ✅ **Hecha 16/12/2026.** La fase 14 suma 14.15 a 14.19 más la preparación y la limpieza (7 tests): **26/26 dos veces seguidas** (7,4 y 7,5 min). El 14.12 pasó a 17 claves por `articuloId`. Suite completa de cierre: 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones.

### Tarea 14 — Documentación y cierre

- **Archivos:** `docs/modules/pedidos-b2b.md` (nuevo), `docs/modules/README.md`, `ventas.md`, `productos.md`, `permisos.md`, `portal-proveedor.md`, `publicaciones-proveedor.md`, `docs/API.md`, `CHANGELOG`, `ROADMAP`, `ESTADO_ACTUAL`, `TESTING`; spec 1.7.5, plan y tareas cerrados; mapa del portal.
- ✅ **Hecha 16/12/2026.**
  - Documento nuevo [pedidos-b2b.md](../../../docs/modules/pedidos-b2b.md).
  - Actualizados API.md (125 rutas, 211 operaciones), ventas, productos, permisos, portal-proveedor, publicaciones-proveedor, vínculos, sucursales, CHANGELOG, ROADMAP ("Retoques de SPEC-PROV-005"), ESTADO_ACTUAL, TESTING y los README de módulos y docs.

## Verificación final (16/12/2026)

- `npx vitest run`: 413 archivos, **7206 pasaron**, 115 salteados.
- `npx tsc --noEmit` y `npx eslint src --quiet`: sin errores.
- `PEDIDOS_DB_TESTS=1` contra la base de prueba: **17/17** en 264 s.
- Fase 14: **26/26** dos veces seguidas.
- Suite E2E completa: 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones.
- D18: `estado-escrituras.test.ts` en verde (ninguna escritura de `PedidoB2B.Estado` fuera de `src/lib/pedidos/estado.ts`).
