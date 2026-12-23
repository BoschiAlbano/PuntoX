# Tareas — SPEC-PROV-009: recepción en la tienda

Fase 3 SDD. Spec: [spec.md](spec.md) v1.4.2 · Plan técnico: [plan.md](plan.md) aprobado por Albano el 21/12/2026 (PD1 a PD15; PQ1 a PQ8 = D18 a D25 de la spec).

**Estado:** 🟢 cerrada el 22/12/2026 (plan y tareas aprobados el 21/12/2026).
**Base:** `master` en `d661feb` (hasta SPEC-PROV-008 integrada).
**Migración:** una (T01). Se aplica en la base de prueba solo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.
**Concurrencia:** se suman dos casos al test de pedidos (`PEDIDOS_DB_TESTS=1`): doble confirmación y doble "Registrar pago". Se corre al cerrar, con autorización.

**Fases E2E afectadas:** la 14 (`e2e/journey/13-portal-proveedores.spec.ts`) suma los pasos de PQ8. Compras, proveedores (cuenta corriente), stock, caja y artículos tienen que seguir en verde.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests. El Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- **Tres tandas**, con validación del Líder al final de cada una antes de pasar a la siguiente:
  1. datos y núcleo (T01 a T04);
  2. dominio y rutas (T05 a T10);
  3. pantallas, E2E y cierre (T11 a T15).
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `prisma/schema.prisma` y la migración → T01;
  - `src/lib/constants/comprobantes.ts`, `pedidos/estado.ts` (visibles y textos) y la foto `CodigoBarraGeneradoSnapshot` al pedir → T02;
  - `src/lib/compras/crearCompra.ts`, `registrarPagoProveedor.ts` y `POST /api/proveedores/cta-cte` → T03;
  - `src/lib/compras/notaCreditoProveedor.ts`, `GET /api/proveedores/cta-cte` y la lista de `/api/compras` → T04;
  - `src/lib/marketplace/recepcion/lectura.ts` y `calculos.ts` → T05;
  - `src/lib/marketplace/recepcion/contar.ts`, `confirmar.ts` y `pantalla.ts` → T06;
  - `src/lib/marketplace/recepcion/pendientes.ts` y `asociaciones.ts` → T07;
  - `src/app/api/marketplace/pedidos/[id]/**` y `src/app/api/marketplace/asociaciones/**` → T08;
  - `PATCH /api/portal-proveedor/pedidos` (diferencias), `src/lib/entregas/parada.ts` (`recepcionDeLaTienda`, `marcarParada`) → T09;
  - `src/app/api/cron/recepciones-pendientes/**`, `src/lib/marketplace/recepcion/avisos.ts` y `vercel.json` → T10;
  - `components/marketplace/recepcion/*` y la página de recepción → T11;
  - Mis pedidos, su detalle, el menú, la cuenta corriente del proveedor (pantalla) y `/compras/marketplace/asociaciones` → T12;
  - detalle del pedido, bandeja y parada del proveedor → T13;
  - `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` → los integra el Líder.
- **R1 y R10:** contar no toca stock, compra, caja ni cuenta corriente. **R3 y R11:** una sola vez, con actualización condicional o `FOR UPDATE`. **R4:** la tienda filtra siempre por `TiendaTenantId = sesión`. **`TIENDA-1`:** los datos del proveedor solo por `lectura.ts`.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod y una línea en `docs/API.md` (T15).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-009-T01 | Esquema y migración | — |
| PROV-009-T02 | Constantes, eventos visibles y foto del código autogenerado | T01 |
| PROV-009-T03 | `crearCompra()` con cantidad para el stock y `registrarPagoProveedor()` | T01 |
| PROV-009-T04 | Nota de Crédito de proveedor y cuenta corriente | T02, T03 |
| PROV-009-T05 | Lectura acotada y cálculos puros | T01 |
| PROV-009-T06 | Pantalla, contar y confirmar | T03, T04, T05 |
| PROV-009-T07 | Pagos y NC por registrar; asociaciones | T04, T05 |
| PROV-009-T08 | Rutas de la tienda | T06, T07 |
| PROV-009-T09 | El proveedor: diferencias y lo que confirmó la tienda en la parada | T02, T05 |
| PROV-009-T10 | Avisos y tarea diaria | T06, T07, T09 |
| PROV-009-T11 | Pantalla de recepción | T08 |
| PROV-009-T12 | Mis pedidos, detalle después de confirmar, cuenta corriente del proveedor y asociaciones | T08 |
| PROV-009-T13 | Pantallas del proveedor | T09 |
| PROV-009-T14 | E2E: fase 14, concurrencia y suite completa | T10 a T13 |
| PROV-009-T15 | Documentación y cierre | T14 |

---

## Tanda 1 — Datos y núcleo

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma` y `prisma/migrations/…_recepcion_tienda/migration.sql`.
- **Qué:** PD1.
- **Aceptación:**
  - `prisma generate` sin errores y la migración aditiva (solo `ADD VALUE`, `ADD COLUMN`, `CREATE`);
  - el Líder la aplica con autorización y no queda drift.

✅ **Hecha 21/12/2026.** Esquema (`AsociacionArticuloProveedor`, enums `MotivoDiferenciaRecepcion` y `EstadoDiferenciaRecepcion`, campos de recepción de `PedidoB2B` con relaciones `Restrict` a la compra y a la NC de la diferencia, `DetallePedidoB2B`, `Comprobante_Compra`, `Comprobante_CtaCteProveedor` y tres acciones nuevas de `AccionPedidoB2B`) y migración `20261221120000_recepcion_tienda` escritos y aditivos (solo `ADD VALUE`, `ADD COLUMN`, `CREATE`, `ADD CONSTRAINT`); `prisma generate` y `tsc` sin errores. Aplicada por el Líder en la base de prueba el 21/12/2026, con autorización de Albano (`migrate deploy`); sin drift. Después, con autorización, la segunda migración `20261222120000_compra_observacion` (`Comprobante_Compra.Observacion`, D19), aplicada sin drift.

### Tarea 2 — Constantes, eventos visibles y foto del código autogenerado

- **Archivos:** `src/lib/constants/comprobantes.ts`, `src/lib/pedidos/estado.ts` (+ tests) y la creación de renglones del pedido (spec 8).
- **Qué:**
  - `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR = 13` y su texto "Nota de crédito" (PQ1);
  - `RECEPCION_CONFIRMADA`, `DIFERENCIA_INFORMADA`, `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA` en `VISIBLES_PARA_LA_TIENDA`, con sus textos;
  - las tres de diferencia son hechos: no cambian el estado (test de "hechos");
  - al crear un renglón del pedido se guarda `CodigoBarraGeneradoSnapshot` (PQ3).
- **Aceptación:** los tests de estado siguen en verde con las acciones nuevas; un pedido nuevo guarda la foto; los viejos quedan en `false`.

✅ **Hecha 21/12/2026.** `NOTA_CREDITO_PROVEEDOR = 13` ("Nota de crédito"); `RECEPCION_CONFIRMADA`, `DIFERENCIA_INFORMADA`, `ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA` visibles para la tienda y las tres de diferencia en `ACCIONES_HECHO`, con sus textos en la línea de tiempo de la tienda (`presentacion.ts`) y del proveedor (`tipos.ts`); `CodigoBarraGeneradoSnapshot` desde `Articulo.CodigoBarraGenerado` en `carrito.ts`/`crearPedido.ts`, `facturarPedido.ts` (renglón agregado) y `desde-factura`. Tests, `tsc` y ESLint en verde.

### Tarea 3 — `crearCompra()` con cantidad para el stock y `registrarPagoProveedor()`

✅ **Hecha 21/12/2026.** `crearCompra()` acepta `cantidadStock` por renglón (por defecto, la cantidad; 0 no toca el stock; negativa, 400), `pedidoB2BId` (a `Comprobante_Compra.PedidoB2BId`) y `observacion` (a la descripción del `Movimiento`, porque `Comprobante` no tiene campo de observación). `registrarPagoProveedor()` extraído de `POST /api/proveedores/cta-cte` (con `tx` opcional, `pedidoB2BId` y `cobroProveedorId`); la ruta lo usa con el mismo comportamiento. Caracterización, tests de ambas funciones y los de `api/compras` y `proveedores` en verde sin cambios; `tsc` y ESLint limpios.

- **Archivos:** `src/lib/compras/crearCompra.ts` (+ test), `src/lib/compras/registrarPagoProveedor.ts` (nuevo, + test) y `src/app/api/proveedores/cta-cte/route.ts` (`POST`).
- **Qué:**
  - **antes**, tests de caracterización de `crearCompra()` (stock, costo, listas, formas de pago, caja);
  - por renglón, `cantidadStock` opcional (por defecto, la cantidad) para el stock (R2); `PedidoB2BId` y la observación en la compra;
  - extraer el pago tipo 9 de la ruta a `registrarPagoProveedor({ tx, … , pedidoB2BId?, cobroProveedorId? })`; la ruta lo usa.
- **Aceptación:**
  - la caracterización y los tests actuales de `api/compras` y `proveedores/cta-cte` en verde sin cambios;
  - stock por `cantidadStock` distinto de la cantidad de la compra;
  - el pago guarda `PedidoB2BId` y `CobroProveedorId` cuando vienen.

### Tarea 4 — Nota de Crédito de proveedor y cuenta corriente

- **Archivos:** `src/lib/compras/notaCreditoProveedor.ts` (nuevo, + test), `GET /api/proveedores/cta-cte` y la lista de `GET /api/compras` (+ tests).
- **Qué:** PD7 y PD8 (la parte de la API):
  - `crearNotaCreditoProveedor()`: tipo 13, con `CompraOrigenId`, `PedidoB2BId`, `MueveStock = false`, el número de la NC del proveedor en la observación, sin caja (PQ7) y sin percepciones;
  - la cuenta con el proveedor la suma al haber como "Nota de crédito";
  - la lista de compras la devuelve como un comprobante más, con `PedidoB2BId`.
- **Aceptación:**
  - la NC no toca stock, costos ni caja;
  - R6: los renglones suman el total de la NC (a $0,01);
  - el saldo con el proveedor baja por el total de la NC.

✅ **Hecha 21/12/2026.** `crearCompra()` guarda `observacion` en `Comprobante_Compra.Observacion` (recortada a 300; sigue yendo también a la descripción del `Movimiento`). `crearNotaCreditoProveedor()` (`notaCreditoProveedor.ts`): tipo 13 numerado por comercio, `CompraOrigenId`, `PedidoB2BId`, `MueveStock = false`, `Observacion`, un `DetalleComprobante` por renglón; valida proveedor y compra de origen del comercio y del mismo proveedor, y R6 en centavos (400); no toca stock, costos, listas ni caja y no crea `Movimiento` (necesita caja). `GET /api/proveedores/cta-cte` suma la NC al haber como "Nota de crédito". `GET /api/proveedores` (`SaldoCtaCte`) también resta las NC, para coincidir con la cuenta corriente; y `GET /api/proveedores/cta-cte` expone `pedidoB2BId` en las compras y NC que lo tienen y la `Observacion` de la compra en el detalle (para la marca "Marketplace" de la T12). Pendiente para el Líder: `GET /api/compras` (lista) no existe todavía. Tests, `tsc` y ESLint en verde.

**Validación de la tanda 1:** el Líder corre `pnpm test`, `tsc` y ESLint, y revisa que la compra manual no cambió.

---

## Tanda 2 — Dominio y rutas

### Tarea 5 — Lectura acotada y cálculos puros

- **Archivos:** `src/lib/marketplace/recepcion/lectura.ts` y `calculos.ts` (+ tests).
- **Qué:** PD2 y PD3.
  - `leerFacturaDelPedido()` con lista cerrada de campos, siempre con `TiendaTenantId = sesión`; NC de la parada, de anulación, de diferencia y por emitir (`PendienteCaja`); cobros aplicados y estado de pago; el saldo de la tienda en el proveedor (`TIENDA-6`);
  - los cálculos de D3, D4, D5, R2, R6, D8, D17 y R8/PQ5, puros.
- **Aceptación:**
  - un test que verifica que ninguna ruta de `src/app/api/marketplace` importa `Comprobante` del proveedor fuera de `lectura.ts` y `catalogo.ts`;
  - otra tienda recibe 404;
  - los ejemplos de la spec dan los números de §6 (36 unidades, $1.000, "Sube 18 %", 10 kg).

✅ **Hecha 21/12/2026.** `src/lib/marketplace/recepcion/{lectura,calculos,index}.ts` con sus tests (`lectura.test.ts`, `calculos.test.ts`) y el test estático `src/app/api/marketplace/lectura-proveedor.test.ts` (una excepción justificada: `pedidos/route.ts`, spec 8 D10). `vitest` de `src/lib/marketplace` y `src/app/api/marketplace` (462 tests), `tsc` y ESLint sin errores.

### Tarea 6 — Pantalla, contar y confirmar

- **Archivos:** `src/lib/marketplace/recepcion/pantalla.ts`, `contar.ts` y `confirmar.ts` (+ tests).
- **Qué:** PD4, PD5 y PD6, con "Marcar como recibido sin cargar la compra" (PQ2) y el aviso de compra parecida.
- **Aceptación:**
  - contar no toca stock, compra, caja ni cuenta corriente (R1, R10);
  - confirmar: compra por lo facturado × factor, stock por lo recibido × factor, costo de D5, NC de la entrega como NC de proveedor, asociaciones, campos del pedido y `RECEPCION_CONFIRMADA`, todo en una transacción (test de rollback que hace fallar cada paso);
  - segunda confirmación → 409 (R3); sucursal equivocada → 400 con el texto de R7; sin caja → el error de caja de siempre;
  - diferencia `INFORMADA` solo con el pedido entregado y por lo que no cubre una NC (D10); en reparto, el motivo se guarda sin diferencia (PQ5);
  - vínculo bloqueado o cancelado: se confirma igual (`VINC-3`).

✅ **Hecha 21/12/2026.** `src/lib/marketplace/recepcion/{pantalla,contar,confirmar,comun}.ts` con sus tests (`pantalla.test.ts`, `contar.test.ts`, `confirmar.test.ts`, datos de prueba en `fixtures.ts`). `armarPantallaRecepcion()` arma D2 con asociación (D3), factor (D4), costo (D5), precios por lista (D6), avisos de costo (D17), pago sugerido (D8), conteo guardado, `puedeConfirmar` con su motivo (R7, `CAJA-3`) y compra parecida (D19). `guardarConteo()` guarda recibido, motivos, asociaciones y `RecepcionContada` sin tocar stock, compra, caja ni cuenta corriente (R1, R10). `confirmarRecepcion()`: `crearCompra()` + NC de proveedor (observación `NC {n} de {proveedor} [nc:{id}]` de `observacionNcProveedor()`) + asociaciones + campos del pedido + eventos `RECEPCION_CONFIRMADA` y `DIFERENCIA_INFORMADA`, todo en la transacción de `crearCompra()` (el bloqueo `FOR UPDATE` y la actualización condicional van en `alConfirmar`); `soloMarcarRecibido` sin compra ni caja. Se suma `buscarCompraParecida()` a `lectura.ts` (para que `Comprobante` se consulte solo ahí, `TIENDA-1`). Test de rollback que hace fallar cada paso. `vitest` de `src/lib/marketplace` y `src/lib/compras` en verde, `tsc` y ESLint sin errores; solo falla la guardia `lectura-proveedor.test.ts`, por lecturas de `pendientes.ts` (T07), no de esta tarea.

### Tarea 7 — Pagos y NC por registrar; asociaciones

- **Archivos:** `src/lib/marketplace/recepcion/pendientes.ts` y `asociaciones.ts` (+ tests).
- **Qué:** PD9 (dominio) y PD13 (dominio).
  - pendientes de pago por montos (PQ4) y NC por registrar, una vez por NC;
  - registrar pago bloquea el pedido y recalcula (409 "Ese pago ya está registrado");
  - asociaciones: listar por proveedor, cambiar artículo o factor (R5), borrar.
- **Aceptación:** R11 (lo registrado no vuelve a aparecer); R5 (artículo de otra tienda, inactivo o combo → 400); el sobrante sin aplicar no aparece.

✅ **Hecha 21/12/2026.** `pendientes.ts`: `calcularPendientes()` (pago por montos con el medio y el recibo del último cobro no cubierto, NC por registrar y saldo "Según {proveedor}"; sin recepción confirmada o sin compra cargada no hay pendientes), `registrarPagoPendiente()` y `registrarNcPendiente()` (transacción con el pedido bloqueado `FOR UPDATE` por `TiendaTenantId`, recalculo adentro, 409 "Ese pago ya está registrado" / "Esa nota de crédito ya está registrada", 400 sin asociación, NC sin caja y en unidades de la tienda con `repartirTotal`). Convención de la NC ya registrada: `observacionNcProveedor({ numero, proveedor, ncId })` y `ncIdDeObservacion(obs)` (`"NC {numero} de {proveedor} [nc:{id}]"`, marca al final, el proveedor se recorta para entrar en los 300 caracteres), exportadas de `pendientes.ts` para la T06. `asociaciones.ts`: `listarAsociaciones` (`{ data, pagination }` con la foto del último renglón), `actualizarAsociacion` (R5, factor > 0 con 2 decimales) y `borrarAsociacion` (404 si no es del comercio). Tests, `tsc` y ESLint en verde.

### Tarea 8 — Rutas de la tienda

- **Archivos:** `src/app/api/marketplace/pedidos/[id]/recepcion`, `pago`, `nota-credito` y `src/app/api/marketplace/asociaciones` (+ tests).
- **Qué:** §5.2 de la spec: `GET`/`POST` de la recepción (`accion: CONTAR | CONFIRMAR | MARCAR_RECIBIDO`), `POST` de pago y de NC, y `GET`/`PATCH`/`DELETE` de asociaciones; todas con `tipoComercio: TIENDA`.
- **Aceptación:** permisos (`marketplace:get`; `marketplace:set` + `compras:set`), otra tienda → 404, Zod, y cada camino de §6 a nivel de API.

✅ **Hecha 21/12/2026.** Rutas `pedidos/[id]/{recepcion (GET, POST), pago (POST), nota-credito (POST)}` y `asociaciones` (GET, PATCH, DELETE), todas con `tipoComercio: TIENDA`, `handleError` y Zod (`src/lib/validations/recepcion.schema.ts`, cuerpos `.strict()`: el tenant nunca viene del body). `GET recepcion` devuelve `{ pantalla, pendientes }` (`pendientes` solo con la recepción confirmada); `POST recepcion` con `accion: CONTAR | CONFIRMAR | MARCAR_RECIBIDO` (`guardarConteo` en transacción / `confirmarRecepcion` con y sin `soloMarcarRecibido`) y un único `avisarRecepcionConfirmada(resultado)` después de la transacción, que si falla se loguea y no rompe la respuesta. Los dos permisos de escritura (`marketplace:set` + `compras:set`) salen de `sesion.ts` (`sesionDeEscritura`, con el empleado y la sucursal activa o por defecto del usuario). Tests de API junto a cada ruta (permisos 403, Zod 400, 404/409/400 propagados, tenant y sucursal de la sesión, aviso solo al confirmar o marcar). `vitest` de `src/app/api/marketplace` y `src/lib/marketplace` (767 tests), `tsc` y ESLint sin errores. `permisos-rutas.test.ts`, `tipo-comercio-rutas.test.ts` y `docs/API.md` quedan para el Líder y la T15.

### Tarea 9 — El proveedor: diferencias y la parada

- **Archivos:** `PATCH /api/portal-proveedor/pedidos` (+ test), `src/lib/pedidos/diferencias.ts` (nuevo) y `src/lib/entregas/parada.ts` (+ test).
- **Qué:** PD10 y PD11.
  - `ACEPTAR_DIFERENCIA` (con `ventas:set`): NC o devolución en el depósito, a cuenta corriente, con `registrarBaja()` si no volvió, o por emitir; reutiliza el código de NC de la parada;
  - `RECHAZAR_DIFERENCIA` con comentario;
  - `recepcionDeLaTienda()` devuelve lo recibido; `marcarParada` deja la diferencia `INFORMADA` según PQ5.
- **Aceptación:** los tests de la spec 11 en verde; "No entregado" sigue bloqueado con recepción; aceptar dos veces → 409; el proveedor nunca escribe en la tienda (R4).

✅ **Hecha 21/12/2026.** `src/lib/pedidos/diferencias.ts` (`aceptarDiferencia()`: NC o devolución por lo entregado menos lo contado, en el depósito y a cuenta corriente con las funciones de NC de `entregas/pendientes.ts`, `registrarBaja()` si no volvió, o `PendienteCaja` sin caja o sin CAE; `rechazarDiferencia()`; ambas solo con `INFORMADA`, pedido bloqueado, 409 la segunda vez). `PATCH /api/portal-proveedor/pedidos` suma `ACEPTAR_DIFERENCIA` (+ `ventas:set`) y `RECHAZAR_DIFERENCIA`; el GET expone `recepcion`, los campos de recepción por renglón y `conDiferencias=true`. `recepcionDeLaTienda()` lee la recepción y `marcarParada` deja `INFORMADA` + `DIFERENCIA_INFORMADA` (`diferenciaInformada` en el resultado, para el aviso de la T10). Retoque mínimo en `entregas/pendientes.ts`: la NC de una diferencia pendiente se guarda en `NotaCreditoDiferenciaId`. Tests existentes, `tsc` y ESLint en verde; los tests nuevos los escribe el agente de tests.

### Tarea 10 — Avisos y tarea diaria

- **Archivos:** `src/lib/marketplace/recepcion/avisos.ts`, `src/app/api/cron/recepciones-pendientes/route.ts` (+ tests) y `vercel.json`.
- **Qué:** PD12 y PQ6: avisos en la campanita una vez por pedido o movimiento; la tarea diaria con `Bearer CRON_SECRET`.
- **Aceptación:** pedido entregado hace 49 h → un aviso, y al correr de nuevo, ninguno (R9); un pago por registrar → un aviso; un aviso que falla no rompe la confirmación.

✅ **Hecha 21/12/2026.** `avisos.ts`: `avisarRecepcionConfirmada(resultado)` (al proveedor, solo con `diferenciaInformada`), `avisarDiferenciaInformadaEnParada({ pedidoId })` (D22), `avisarDiferenciaResuelta({ pedidoId, aceptada })` (a la tienda), `recordarRecepcionesSinConfirmar()` (D12, R9: entregados hace 48 h o más, agrupados por tienda y proveedor, `RecordatorioEnviado` con actualización condicional antes de avisar) y `avisarPendientesDeRegistro()` (D16: `calcularPendientes` de los pedidos confirmados en los últimos 90 días, un aviso por cobro o NC con `EntidadTipo`/`EntidadId`). Ninguna lanza y cada aviso sale una sola vez (se busca la `Notificacion` antes de crearla). Enganchados después de la transacción en `PATCH /api/portal-proveedor/pedidos` (`ACEPTAR_DIFERENCIA` y `RECHAZAR_DIFERENCIA`) y en `entregas/paradas` y `entregas/local` (con `diferenciaInformada`), sin romper la respuesta. `GET /api/cron/recepciones-pendientes` (`Bearer CRON_SECRET`) y la entrada diaria de `vercel.json` (13:00 UTC). `contarPedidosSinConfirmar()` en `sinConfirmar.ts` y `GET /api/marketplace/pedidos` suma `sinConfirmar` (al lado de `data` y `pagination`) y, por fila, `recepcionConfirmada` y `estadoDiferencia`. Tests de avisos, cron, rutas y lista; `tsc` y ESLint limpios.

**Validación de la tanda 2:** el Líder corre `pnpm test`, `tsc`, ESLint y la concurrencia en local (si Albano lo autoriza), e integra `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.

---

## Tanda 3 — Pantallas, E2E y cierre

### Tarea 11 — Pantalla de recepción

- **Archivos:** `src/app/(dashboard)/compras/marketplace/pedidos/[id]/recepcion/page.tsx` y `src/components/marketplace/recepcion/*` (+ tests de componente).
- **Qué:** PD14, la pantalla de D2: factura, NC y pago arriba; renglones con "Sin asociar" en naranja, buscador, "Crear artículo" (PQ3, solo con `productos:set`), factor editable, unidades que entran, costos, precios por lista y avisos de costo con su resumen y filtro (D17); pago sugerido, "Guardar conteo" y "Confirmar recepción" (o "Lo confirma quien tenga la caja abierta en Casa Central").
- **Aceptación:** "Confirmar recepción" deshabilitado con renglones sin asociar; los números de la pantalla coinciden con los del servidor; modales según AGENTS.md.

✅ **Hecha 21/12/2026.** Página `/compras/marketplace/pedidos/[id]/recepcion` y componentes en `src/components/marketplace/recepcion/` (`PantallaRecepcion`, `RenglonRecepcion`, `BuscadorArticulo`, `ModalCrearArticulo`, `PagoRecepcion`, `presentacion.ts`, `useRecepcion.ts`, `tipos.ts`). Arriba: factura o presupuesto, NC emitidas y por aviso "por emitir", estado de pago, resumen de avisos de costo con filtro, aviso de compra parecida y "Marcar como recibido sin cargar la compra" (con confirmación). Tabla de renglones con "Sin asociar" en naranja, buscador (el de compras), "Crear artículo" (solo con `productos:set`), factor, "Entran N unidades", costo anterior → nuevo, porcentaje por lista y avisos. Recalcula en el cliente con las funciones puras de `calculos.ts` y `comun.ts`. Abajo: pago editable (tiene que sumar la factura), "Guardar conteo" (`CONTAR`) y "Confirmar recepción" (`CONFIRMAR`), con el motivo del servidor cuando no puede confirmar; al confirmar vuelve al pedido. Tests de componente, de helpers y de la página; `vitest` de `src/components/marketplace`, `tsc` y ESLint en verde.

### Tarea 12 — Mis pedidos, detalle, cuenta corriente del proveedor y asociaciones

- **Archivos:** `MisPedidos.tsx`, `DetallePedido.tsx`, el menú, la pantalla de la cuenta corriente del proveedor y `src/app/(dashboard)/compras/marketplace/asociaciones/page.tsx` (+ tests).
- **Qué:** "Sin confirmar" y el número en el menú; después de confirmar, "Recibido el 05/12" con link a la cuenta corriente del proveedor, el estado de la diferencia, "Registrar pago", "Registrar nota de crédito" y el saldo según el proveedor; la marca "Marketplace" con link al pedido y la NC en la cuenta corriente del proveedor (decisión del 21/12/2026: no hay lista de compras; va al ROADMAP); la pantalla de asociaciones con `GenericTable`.
- **Aceptación:** cada estado del detalle tiene su test de componente; la cuenta corriente del proveedor muestra la compra con "Marketplace" y la NC.

✅ **Hecha 21/12/2026.** Mis pedidos (`MisPedidos.tsx`): marca "Sin confirmar" en entregados y entregados parciales sin recepción, y el estado de la diferencia ("Diferencia informada", "Aceptada con NC", "Rechazada"). Menú (`Sidebar.tsx`): el número de `sinConfirmar` como badge de "Mis pedidos" (mismo patrón que los pedidos en revisión del proveedor; consulta liviana en `components/marketplace/pedidos/claves.ts`). Detalle (`DetallePedido.tsx` + `RecepcionDelPedido.tsx`, `RegistrarPagoModal.tsx`, `RegistrarNotaCreditoModal.tsx`): antes de confirmar, "Contar / Confirmar recepción" (link a `/compras/marketplace/pedidos/[id]/recepcion`) y "Conteo guardado el …"; después, "Recibido el 05/12/2026" con link a la cuenta corriente del proveedor (`/proveedores/cuentas-corrientes?proveedorId=…`), "sin cargar la compra", el estado de la diferencia (con el número de la NC y el comentario del rechazo), "Registrar pago" (monto y medio editables), "Registrar nota de crédito" (una por NC, con confirmación) y "Según Distribuidora Norte: $…"; los 400/409 salen en toast. Datos de `GET …/recepcion` con hooks nuevos en `src/hooks/useRecepcionTienda.ts` (se exportan `leer` y `enviar` de `useMarketplace.ts`). Cuenta corriente del proveedor (`CuentasCorrientesProveedorCRUD.tsx` + `DetalleMovimientoCtaCte.tsx`): marca "Marketplace" con link a `/compras/marketplace/pedidos/{id}`, NC como "Nota de crédito" en el haber (columna "Pagos y NC") sin la marca interna `[nc:N]`. `/compras/marketplace/asociaciones` (`ArticulosAsociados.tsx`, `EditarAsociacionModal.tsx`, `BorrarAsociacionModal.tsx`): tabla con filtro por proveedor, búsqueda y orden en el servidor, editar (buscador de artículo y factor) y borrar con confirmación; acceso desde el encabezado de Mis pedidos; la ruta ya pedía `marketplace:page` por el prefijo `/compras/marketplace` (se suma un test en `routePermissions.test.ts`). Tests de componente de cada estado; `vitest` de `src/components`, `src/lib/constants` y `src/lib/permissions`, `tsc` y ESLint sin errores.

### Tarea 13 — Pantallas del proveedor

- **Archivos:** detalle del pedido del proveedor, bandeja de pedidos y pantalla de la parada (+ tests).
- **Qué:** PD15: "Recepción confirmada por la tienda el 05/12" o "Sin confirmar"; "Diferencias informadas" con "Aceptar con NC" y "Rechazar"; el filtro "Con diferencias"; "La tienda confirmó 4 de 5" y la precarga en la parada.
- **Aceptación:** los botones solo con los permisos de D11; tests de componente de cada bloque.

✅ **Hecha 21/12/2026.** Detalle del pedido: tarjeta `RecepcionDeLaTienda` ("Recepción confirmada por la tienda el 05/12" o "Sin confirmar", solo en pedidos de una tienda con PuntoX en reparto o entregados) con el bloque "Diferencias informadas" (entregado, recibido, motivo y comentario), "Aceptar con NC" (modal Sí/No de `volvioAlDeposito`, muestra la NC con ARCA, "por emitir en la caja" y la baja; pide `pedidos_b2b:set` y `ventas:set`) y "Rechazar" (comentario obligatorio, máx. 500; pide `pedidos_b2b:set`), y los estados "Aceptada con nota de crédito", "NC por emitir en la caja" y "Rechazada" con el comentario; errores en toast y refresco del detalle, la bandeja y los pendientes. Bandeja: filtro "Con diferencias" (`conDiferencias=true`, en todas las pestañas) y marca "Diferencia informada" en la fila. Parada: "La tienda confirmó 4 de 5" por parada y por renglón, formulario que abre en parcial con las cantidades y motivos de la tienda precargados (editables), "No entregado" deshabilitado con su motivo (también en "Cerrar carga"). Una lectura mínima nueva: `datosHojaDeCarga()` (`src/lib/entregas/hoja.ts`) suma `recepcionTienda` por parada, solo lectura, ausente si la tienda no confirmó. Tests de componente, de la hoja y de las funciones puras; `vitest` de portal-proveedor, `api/portal-proveedor` y `lib/entregas` (1258 tests) en verde; ESLint limpio; `tsc` solo falla en un archivo de la T11 (`components/marketplace/recepcion/fixtures-recepcion.ts`).

### Tarea 14 — E2E: fase 14, concurrencia y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts` y el test de concurrencia de pedidos.
- **Qué:** los pasos de PQ8 en la fase 14; doble confirmación y doble pago en la concurrencia; la suite E2E completa.
- **Aceptación:** fase 14 en verde dos veces seguidas; concurrencia en verde (con autorización); suite completa sin fallas; la base queda como estaba.

✅ **Cerrada 22/12/2026 por decisión de Albano**, con estos resultados (la base de prueba respondía en ~300 ms por consulta desde la PC de desarrollo):

- **Tests nuevos:** fase 14, pasos 14.34 a 14.40 con su preparación y limpieza (`13-portal-proveedores.spec.ts`, [README de la fase 14](../../../e2e/journey/README-fase-14.md)); concurrencia, sección 10 de `pedidos.concurrent.test.ts`: 10a y 10b (dos y tres "Confirmar recepción" a la vez: una sola compra, un solo movimiento de stock y un solo evento; las otras, 409) y 10c (dos "Registrar pago" a la vez del mismo cobro: un solo pago, el otro 409).
- **Fase 14:** 55/55 en dos corridas (41,8 min en la madrugada del 22/12/2026, y 39,1 min dentro de la suite completa del mismo día).
- **Concurrencia** (`PEDIDOS_DB_TESTS=1`, con autorización): 36/39 en 37 min, con los casos nuevos en verde. Fallaron 6 "facturar el mismo pedido a la vez" (dos casos: el que pierde recibe el 409 genérico de concurrencia en lugar de "Este pedido ya fue facturado") y 9d "las dos últimas paradas a la vez" (la segunda recibe ese 409 en lugar de esperar), igual en una segunda corrida. Pasan con el `lock_timeout` de `src/lib/db/lock.ts` subido solo para probar (15 s la facturación, 60 s el 9d; se volvió a 5 s): la transacción que gana tarda más de 5 s por la latencia. Ningún 500 ni dato roto. Queda en el ROADMAP ("Retoques de SPEC-PROV-009").
- **Suite completa** (1,1 h): 143 pasaron, 12 fallaron y 85 no corrieron. La fase 14 y las fases 1 a 3 y 13 pasaron; los 12 fallos fueron en las fases 4 a 12, todos por tiempo (inicios de sesión de más de 25 s, pantallas que no cargaron en 10 a 30 s y la caja sin abrir en cadena). **Fases 4 a 12 repetidas:** 92 pasaron, 5 fallaron y 24 no corrieron, en otros tests y otra vez por tiempo (incluido `PUT /api/configuracion` con 500 por una transacción vencida, P2028, ya anotado en el ROADMAP). Ningún fallo en lo que tocó esta spec.
- **La base:** la limpieza de la fase 14 (y su `afterAll`) borra compras, NC, pagos y asociaciones y restaura el artículo, el saldo y la caja de la tienda; los pedidos, eventos y comprobantes del proveedor quedan como historia, como en las demás specs.

### Tarea 15 — Documentación y cierre

- **Qué:**
  - `docs/API.md` (rutas nuevas), `docs/modules/compras.md`, `docs/modules/proveedores.md` y el documento del portal;
  - ROADMAP (tachar) y CHANGELOG con la fecha; `README.md` del portal (spec 12 cerrada);
  - la spec como 1.4.3 (correcciones del plan aprobadas) y el estado de plan y tareas;
  - el commit, cuando Albano lo pida.
- **Aceptación:** `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` sin errores.

✅ **Hecha 22/12/2026.** `docs/API.md` (5 rutas nuevas y los cambios de las existentes; 143 rutas y 240 operaciones), `docs/modules/recepcion-tienda.md` (nuevo, el documento del portal), `compras.md`, `proveedores.md` y `entregas.md`, los índices (`docs/README.md`, `docs/modules/README.md`), ROADMAP (spec 12 tachada, "Retoques de SPEC-PROV-009" con la concurrencia con la base lenta, la región de Vercel y la NC de proveedor a mano), CHANGELOG, `ESTADO_ACTUAL.md`, `TESTING.md`, los README de la E2E, el `README.md` del portal (spec 12 cerrada), la spec 1.4.3 y el estado de plan y tareas. Unitarios: 9735 pasaron, 137 salteados; `tsc` y ESLint sin errores. El commit queda para cuando Albano lo pida.
