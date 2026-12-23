# Tareas — SPEC-PROV-006: del pedido a la venta

Fase 3 SDD. Spec: [spec.md](spec.md) v1.5.3 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 16/12/2026 (PD1 a PD8; PQ1 a PQ5 = D16 a D20 de la spec).

**Estado:** 🟢 Implementada y ✅ cerrada el 16/12/2026.
**Base:** `master` en `36aca98` (hasta PROV-005 integrada).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.

**Fases E2E afectadas:** la 14 suma pasos (D20); la 7 y la 8 (caja y ventas) por el cambio de `crearVenta()`, el POS y Caja › Cobros: tienen que seguir en verde sin cambios.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `crearVenta.ts` (+ tests) → T02;
  - `estado.ts`, `vencimiento.ts`, `crearPedido.ts` (+ tests) → T03;
  - `facturarPedido.ts` (+ test), `src/lib/pedidos/index.ts` → T04;
  - `api/comprobantes/route.ts`, `services/comprobantes.ts` (schema), `api/portal-proveedor/pedidos`, `api/marketplace/pedidos`, `api/caja/pedidos-para-facturar`, `api/portal-proveedor/perfil`, `proveedor/perfil.ts`, `pedido.schema.ts` → T05;
  - `api/cron/reservas-pedidos`, `vercel.json` → T06;
  - `pedidos.concurrent.test.ts` → T07;
  - `ventaStore.ts`, `VentasScreen.tsx`, `VentaFooter.tsx`, `VentaGrid.tsx`, `/ventas/page.tsx` → T08;
  - `components/portal-proveedor/pedidos/*`, `PerfilComercialForm.tsx`, `CobrosScreen.tsx` → T09;
  - `components/marketplace/pedidos/*` → T10;
  - `permisos-rutas.test.ts` y `errors/types.ts` → los integra el Líder.
- **R1/D6:** reservar y liberar solo con `src/lib/stock/disponible.ts`, dentro de la transacción.
- **D18 (PROV-005):** `PedidoB2B.Estado` solo se escribe en `src/lib/pedidos/estado.ts`.
- **R7:** sin las opciones nuevas, `crearVenta()` da exactamente el mismo resultado que hoy (tests de caracterización).
- **D2:** el POS precarga los precios del pedido y se pueden cambiar con los permisos de siempre del POS; el agregado toma la lista del cliente. El servidor no traba el precio de un renglón del pedido (corregido por el Líder al validar T04).
- **R4:** cada ruta filtra por el tenant de su lado.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod, caso en `permisos-rutas.test.ts` y línea en `docs/API.md` (T12).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-006-T01 | Esquema y migración | — |
| PROV-006-T02 | `crearVenta()`: opciones nuevas | — |
| PROV-006-T03 | Ciclo de vida (T8), vencimiento y volver a reservar | T01 |
| PROV-006-T04 | `facturarPedido.ts` | T02, T03 |
| PROV-006-T05 | Rutas | T04 |
| PROV-006-T06 | Tarea diaria de reservas | T03, T04 |
| PROV-006-T07 | Test de concurrencia ampliado | T05, T06 |
| PROV-006-T08 | POS en modo pedido | T05 |
| PROV-006-T09 | Interfaz del proveedor y Caja › Cobros | T05 |
| PROV-006-T10 | Interfaz de la tienda | T05 |
| PROV-006-T11 | E2E: fase 14 y suite completa | T08, T09, T10 |
| PROV-006-T12 | Documentación y cierre | T11 |

Orden: (T01 ∥ T02) → T03 → T04 → (T05 ∥ T06) → (T07 ∥ T08 ∥ T09 ∥ T10) → T11 → T12.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/20261216140000_pedidos_venta/migration.sql` (nueva).
- **Criterios de aceptación:** PD1 y §5.1 de la spec: `EstadoPedidoB2B.FACTURADO` (las acciones `FACTURAR`, `RESERVA_VENCIDA`, `VOLVER_A_RESERVAR` y `AVISO_FACTURA` ya están en `AccionPedidoB2B` desde la spec 8); `PerfilProveedor.DiasVigenciaReserva Int @default(3)`; `PedidoB2B.ReservaVenceEn`, `ReservaVencida` (default false), `ComprobanteVentaId @unique` con su relación a `Comprobante`, `FechaFacturacion`, `UsuarioFacturacionId`, `AvisoFacturaPendiente` (default false) y el índice `[Estado, ReservaVencida, ReservaVenceEn]`; `DetallePedidoB2B.CantidadFacturada` (default 0, §5.1) y `AgregadoAlFacturar` (default false). Aditiva. `prisma validate`/`generate` limpios.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`.
- ✅ **Escrita 16/12/2026** (`20261216140000_pedidos_venta`, aditiva; `validate` y `generate` limpios). ✅ **Aplicada 16/12/2026** en la base Supabase de prueba, autorizada por Albano; sin drift.

### Tarea 2 — `crearVenta()`: opciones nuevas

- **Archivos:** `src/lib/ventas/crearVenta.ts`, `src/lib/ventas/crearVenta.test.ts` (o un test nuevo `crearVenta.pedido.test.ts`).
- **Criterios de aceptación:** PD2. `reservaPropia` suma al disponible del control previo (con combos, a sus componentes); `antesDeComprobante(tx)` corre al empezar la transacción, antes del comprobante y del descuento de stock; `permitirDiferido: false` impide la venta diferida (si correspondería diferirla, error claro); `permitirCtaCteSinActivar` saltea el control de `ActivarCtaCte`. Sin opciones, el resultado es idéntico (R7): los tests existentes de `crearVenta` y de `/api/comprobantes` pasan sin tocarlos.
- **Pruebas:** tests de cada opción y de caracterización.
- ✅ **Hecha 16/12/2026.** `crearVenta()` suma `reservaPropia`, `antesDeComprobante`, `permitirDiferido` y `permitirCtaCteSinActivar` (todas apagadas por defecto), con 29 tests nuevos en `crearVenta.pedido.test.ts`; los tests existentes pasan sin tocarlos.

### Tarea 3 — Ciclo de vida (T8), vencimiento y volver a reservar

- **Archivos:** `src/lib/pedidos/estado.ts` (+ test), `src/lib/pedidos/vencimiento.ts` (nueva, + test), `src/lib/pedidos/crearPedido.ts` (+ test).
- **Criterios de aceptación:** PD3. T8 desde `PENDIENTE` o `EN_REVISION` (D16) con el `ComprobanteId` en el evento; `textoEstado` y la visibilidad para la tienda incluyen `FACTURADO`. `reservaVenceEn` = 23:59 hora Argentina del día de la reserva + días (`null` con 0). `liberarReservaVencida` es condicional (corre dos veces y libera una) y registra `RESERVA_VENCIDA`. `volverAReservar` reserva lo que alcance, fija un vencimiento nuevo, apaga `ReservaVencida` y registra `VOLVER_A_RESERVAR`; solo en `PENDIENTE` con la reserva vencida. `crearPedido.ts` guarda `ReservaVenceEn` donde guarda `FechaReserva`.
- **Pruebas:** unitarios con la hora fijada (bordes del día en UTC y en Argentina).
- ✅ **Hecha 16/12/2026.** T8 en `estado.ts`; `vencimiento.ts` nueva (`reservaVenceEn`, `calcularReservaVenceEn`, `seleccionarVencidas`, `seleccionarPorVencerHoy`, `liberarReservaVencida`, `volverAReservar`, `liberarReservas` compartida con rechazar y cancelar); `crearPedido.ts` guarda `ReservaVenceEn` al enviar, al cargar el interno y al aceptar. Tests nuevos en `vencimiento.test.ts`, `estado.test.ts` y `crearPedido.test.ts`; `PERFIL_BASE` de `src/test/pedidosDb.ts` suma `DiasVigenciaReserva`.

### Tarea 4 — `facturarPedido.ts`

- **Archivos:** `src/lib/pedidos/facturarPedido.ts` (nueva, + test), `src/lib/pedidos/index.ts`.
- **Criterios de aceptación:** PD4: `prepararVentaPedido` (pertenencia, estado, depósito con el 400 de D1, cliente del pedido, opciones para `crearVenta()`), `alConfirmar` (T8, comprobante, cantidades facturadas, agregados marcados, `FechaAceptacion` si estaba en revisión, `AvisoFacturaPendiente` si es fiscal), `avisarFactura` después del commit (link solo con CAE o no fiscal, aviso con el texto de D17, evento `AVISO_FACTURA`; si falla, la venta queda) y `datosParaVenta`. Una venta que falla no cambia el pedido.
- **Pruebas:** unitarios con Prisma mockeado.
- ✅ **Hecha 16/12/2026.** `facturarPedido.ts` nueva: `prepararVentaPedido` (controles, opciones por condición, `reservaPropia`, `antesDeComprobante` con lock y liberación, `alConfirmar` con T8, cantidades facturadas y agregados), `avisarFactura` (después del commit, nunca lanza), `datosParaVenta` y los textos del aviso; `index.ts` exporta solo sus tipos. 85 tests en `facturarPedido.test.ts`.

### Tarea 5 — Rutas

- **Archivos:** `src/app/api/comprobantes/route.ts` (+ test), `src/lib/services/comprobantes.ts` (schema), `src/app/api/portal-proveedor/pedidos/route.ts` (+ test), `src/app/api/marketplace/pedidos/route.ts` (+ test), `src/app/api/caja/pedidos-para-facturar/route.ts` (nueva, + test), `src/app/api/portal-proveedor/perfil/route.ts` y `src/lib/proveedor/perfil.ts` (+ tests), `src/lib/validations/pedido.schema.ts`.
- **Criterios de aceptación:** PD5 completo, incluidos el permiso alternativo con caja abierta en el depósito (D14) y el 409 de la caja abierta en otra sucursal. Sin `pedidoB2BId`, `/api/comprobantes` responde igual que hoy.
- **Pruebas:** tests de ruta con `getAuthContext` y Prisma mockeados; casos nuevos en `permisos-rutas.test.ts` (Líder).
- ✅ **Mitad A hecha 16/12/2026** (comprobantes y caja). `POST /api/comprobantes` con `pedidoB2BId` (permiso `pedidos_b2b:set` o caja abierta, 409 con la caja en otra sucursal, `prepararVentaPedido` y `avisarFactura`) y `GET /api/caja/pedidos-para-facturar`; 49 tests nuevos en `route.pedido.test.ts` y `pedidos-para-facturar/route.test.ts`. Falta la otra mitad (pedidos del proveedor, de la tienda y perfil).
- ✅ **Mitad B hecha 16/12/2026** (pedidos, tienda y perfil). `GET /api/portal-proveedor/pedidos` suma la venta, la reserva, `textoAviso`, lo facturado por renglón, el filtro `FACTURADO` y `porVencerHoy`, y `?Id=&paraVenta=true`; el `PATCH` suma `VOLVER_A_RESERVAR`; `/api/marketplace/pedidos` suma la factura (con "se está corrigiendo"), lo facturado por renglón y `reservaVencida`; el perfil suma `diasVigenciaReserva` (0 a 30). Helper nuevo `src/lib/pedidos/facturaDelPedido.ts` (número, tipo y link de solo lectura). Falta que el Líder sume los casos a `permisos-rutas.test.ts`.

### Tarea 6 — Tarea diaria de reservas

- **Archivos:** `src/app/api/cron/reservas-pedidos/route.ts` (nueva, + test), `vercel.json`.
- **Criterios de aceptación:** `CRON_SECRET` como `cron/suscripciones`; libera las vencidas (una transacción por pedido), avisa a proveedor y tienda, avisa las que vencen hoy y manda los avisos de factura pendientes que ya tienen CAE. Correrla dos veces no repite nada. `0 9 * * *` en `vercel.json`.
- **Pruebas:** test de ruta (sin token 401; idempotencia con mocks).
- ✅ **Hecha 16/12/2026.** `GET /api/cron/reservas-pedidos` nueva (Bearer `CRON_SECRET`, como `cron/suscripciones`): libera cada vencida en su transacción con `liberarReservaVencida` y avisa a proveedor y tienda después del commit; avisa una vez por proveedor y día cuántas reservas vencen hoy (se deduplica con `Notificacion` `RESERVAS_VENCEN_HOY` + fecha argentina, como el resumen diario); manda los avisos de factura pendientes solo si `evaluarCompartible` da que sí (CAE autorizado o sin ARCA) con `avisarFactura(... usuarioId: null ...)`. Cada fase y cada pedido fallan sin cortar a los demás. Responde `{ liberadas, avisosVencenHoy, avisosFactura, errores }`. `vercel.json` suma `0 9 * * *`. 10 tests en `route.test.ts`.

### Tarea 7 — Test de concurrencia ampliado

- **Archivos:** `src/lib/pedidos/pedidos.concurrent.test.ts`.
- **Criterios de aceptación:** D18: dos facturaciones a la vez dejan una venta; la tarea corrida dos veces a la vez libera una vez; una venta que falla deja el pedido `PENDIENTE` con su reserva y el stock intacto. Se corre con `PEDIDOS_DB_TESTS=1` solo con autorización de Albano.
- ✅ **Escrita 16/12/2026.** Escenarios 6 (dos y tres facturaciones simultáneas del mismo pedido), 7 (tarea de reservas dos veces a la vez) y 8 (venta que falla: `alConfirmar`, `antesDeComprobante`, formas de pago y stock insuficiente) en `pedidos.concurrent.test.ts`; 7 tests nuevos, se saltean sin `PEDIDOS_DB_TESTS` (24 salteados en total). ✅ **Corrida 16/12/2026** contra la base de prueba, autorizada por Albano: 24/24 en verde (451 s).

### Tarea 8 — POS en modo pedido

- **Archivos:** `src/store/ventaStore.ts`, `src/app/(dashboard)/ventas/page.tsx`, `src/components/ventas/VentasScreen.tsx`, `VentaGrid.tsx`, `VentaFooter.tsx` (+ tests).
- **Criterios de aceptación:** PD6 y D19: `/ventas?pedido={id}` (y `&desde=caja`), franja, "Salir del pedido", "pedido: N", "Agregado", cliente fijo, aviso y cobro deshabilitado con otra sucursal, forma de pago precargada con el aviso de cambio, `pedidoB2BId` en la venta y vuelta al detalle o a Caja › Cobros. Sin `?pedido`, el POS igual que hoy.
- ✅ **Hecha 16/12/2026.** `/ventas?pedido={id}[&desde=caja]`: la página lee los params (con `Suspense`) y pasa `pedidoId` y `desde` a `VentasScreen`; el hook `usePedidoVenta` pide `datosParaVenta` (portal del proveedor, o `caja/pedidos-para-facturar` con `desde=caja`), trae cada artículo del POS y los datos completos del cliente, y carga todo con `cargarPedido()` del store (estado nuevo `pedido`, que no se persiste y se limpia al facturar, al salir o al entrar a `/ventas` sin `?pedido`). Si había un carrito, un modal pide confirmar antes de pisarlo. Franja `FranjaPedido` con "Salir del pedido" y el aviso de sucursal (el cobro queda deshabilitado); cliente fijo; "pedido: N" y "Agregado" en `VentaGrid`; el disponible de un artículo del pedido suma lo que el propio pedido reservó. Forma de pago (D19): `CTA_CTE` y `CONTRA_ENTREGA` precargan cuenta corriente por el total (contra entrega la ofrece aunque no esté activada), y si se cambia aparece "La condición del pedido es …". La venta manda `pedidoB2BId`, nunca queda diferida y, al terminar de imprimir, vuelve a `/portal-proveedor/pedidos/{id}` o a `/caja/cobros?tab=pedidos`. Tests: `VentasScreen.pedido.test.tsx` (19) y `ventaStore.pedido.test.ts` (7); los de siempre no se tocaron.

### Tarea 9 — Interfaz del proveedor y Caja › Cobros

- **Archivos:** `src/components/portal-proveedor/pedidos/*` (+ tests), `src/components/portal-proveedor/PerfilComercialForm.tsx` (+ test), `src/components/cobros/CobrosScreen.tsx` (+ test).
- **Criterios de aceptación:** PD7 y PD8 (proveedor): "Generar venta" en `PENDIENTE` y `EN_REVISION`, factura y link, pedido frente a facturado, quién facturó, reserva vencida con "Volver a reservar", "Compartir aviso", pestaña "Facturados", columna "Reserva vence", filtro "Por vencer hoy", "Días de vigencia de la reserva"; Caja › Cobros con las pestañas "Cobros" y "Pedidos para facturar".
- ✅ **Hecha 16/12/2026.** Detalle del pedido: "Generar venta" (`/ventas?pedido={id}`), tarjeta de la factura con "Ver factura" y aviso de ARCA pendiente, pedido frente a facturado con "Agregado" y diferencias resaltadas, "Compartir aviso" (WhatsApp), "Reserva hasta/vencida el dd/MM" y "Volver a reservar". Bandeja: pestaña "Facturados", columna "Reserva vence" y filtro "Por vencer hoy" (solo en Pendientes). Perfil: "Días de vigencia de la reserva" (0 a 30). Caja › Cobros: pestañas "Cobros" y "Pedidos para facturar" (solo proveedor, `?tab=pedidos`) con `PedidosParaFacturar.tsx` nuevo y "Facturar" a `/ventas?pedido={id}&desde=caja`; `caja/cobros/page.tsx` envuelve la pantalla en `Suspense`. Tests nuevos en `PedidoDetalle`, `PedidosBandeja`, `SeccionPedidosPerfil`, `PerfilComercialForm` y `CobrosScreen.test.tsx`.

### Tarea 10 — Interfaz de la tienda

- **Archivos:** `src/components/marketplace/pedidos/*` (+ tests).
- **Criterios de aceptación:** PD8 (tienda): "Facturado", la factura con su link (o "la factura se está corrigiendo"), facturado frente a pedido, agregados y "Reserva vencida".

✅ **Hecha 16/12/2026.** "Facturado" en chips y filtro de Mis pedidos; marca "Reserva vencida" en la lista y aviso en el detalle. Detalle facturado: tarjeta de la factura (tipo, número, total, fecha, "Ver factura" en otra pestaña; con `corrigiendo`, "Facturado: la factura se está corrigiendo" sin link) y tabla Pedido / Facturado con "Agregado", "Menos de lo pedido", "Más de lo pedido" y "Sin facturar". "Repetir pedido" repite lo pedido y salta los renglones agregados (pedido 0). Tocó además `src/hooks/useMarketplace.ts` (tipos y `renglonesParaRepetir`) y `fixtures-pedidos.ts`.

### Tarea 11 — E2E: fase 14 y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts`.
- **Criterios de aceptación:** D20: "Generar venta" con un renglón reducido y un artículo agregado (stock, reserva en 0, la tienda ve "Facturado", lo facturado frente a lo pedido y el link) y "Volver a reservar" con la reserva vencida. Fase 14 en verde dos veces y la suite completa en verde.
- ✅ **Fase 14 en verde 16/12/2026** (30 tests, dos corridas). ✅ **Suite E2E completa 16/12/2026:** 223 pasaron, 1 salteado, 0 fallaron (52,9 min).

### Tarea 12 — Documentación y cierre

- **Archivos:** `docs/modules/pedidos-b2b.md`, `docs/API.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`, módulos de ventas y caja; spec, plan, task y mapa cerrados.
- ✅ **Hecha 16/12/2026.** `docs/modules/pedidos-b2b.md` (sección 10 "Del pedido a la venta", estados, datos, código, API, pantallas, permisos, tests y limitaciones), `docs/API.md` (2 rutas nuevas: 127 rutas y 213 operaciones), `docs/CHANGELOG.md`, `docs/ROADMAP.md` (spec 9 tachada y "Retoques de SPEC-PROV-006"), `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md` (fase 14 con 30 tests, `e2e/journey/` 209, concurrencia 24/24), `docs/README.md`, `docs/modules/{README,ventas,caja,portal-proveedor}.md`; spec 1.5.3, plan, tareas y mapa cerrados.
