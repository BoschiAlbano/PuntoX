# Tareas — SPEC-CAJA-002: `POR_USUARIO`, monitor y consolidados

Fase 3 SDD. Spec: [spec.md](spec.md) v1.4.2 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 11/12/2026 (D1 y D3; D2 descartada).

**Estado:** 🟢 **IMPLEMENTADA EN DEV (11/12/2026), T01–T17 completas.** Aprobada por Albano el 11/12/2026. Verificación de cierre (11/12/2026): `pnpm test` 4103 pasan (58 salteados de PostgreSQL), concurrencia PostgreSQL 58/58, `tsc` y `eslint` sin errores, E2E completa 182 pasan y 1 salteado (40,7 min). Queda el commit único, cuando Albano lo pida.
**Base:** código de SPEC-CAJA-001 integrado en `master` (`4b326c0`). No hay migración prevista: los índices que pide la spec ya existen (T01 lo confirma).
**Gate:** sin interruptor en código (D2 descartada). No hay clientes reales; `COMPARTIDA` y `POR_USUARIO` no se usan con clientes hasta implementar SPEC-FISC-003.

**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`), 10 Empleados y Roles (`09-empleados-roles.spec.ts`), 11 Sucursales (`10-sucursales.spec.ts`).
**Suite completa:** sí, al cierre (decisión del 07/12/2026): setup 0 y fases 1–13, Chromium, un worker. Antes de correrla, precompilar las rutas de la API (lección de CAJA-001 T19).

## Reglas de ejecución

- Una tarea por Implementador (Sonnet); Tests (Sonnet) escribe pruebas sin tocar producción; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `src/app/api/caja/route.ts` lo tocan T05, T07 y T10 **en serie**; `src/lib/caja/sesionCaja.ts`, T03 y T04 en serie.
- Sin servicios paralelos de caja, sin tablas nuevas, sin segundo ledger. Toda escritura financiera resuelve la caja dentro de su transacción con `exigirCajaParaEscritura`.
- ARCA siempre después del commit; nunca dentro de la transacción.
- Base de prueba (Supabase del deploy de Vercel) sólo para T15 y T16, en serie, con el comercio propio "CAJA-001 concurrencia" para concurrencia y el comercio E2E para los E2E. Sin seeds ni resets.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| CAJA-002-T01 | Caracterización y mediciones | — |
| CAJA-002-T02 | Habilitar `POR_USUARIO` en configuración y sucursales | T01 |
| CAJA-002-T03 | Locks D1: escrituras con el lock de sucursal compartido | T01 |
| CAJA-002-T04 | Resolver y capacidades `POR_USUARIO` | T02, T03 |
| CAJA-002-T05 | Apertura y caja propia en `GET /api/caja` | T04 |
| CAJA-002-T06 | Writers en `POR_USUARIO` (verificación) | T04 |
| CAJA-002-T07 | Cierre y última caja operativa | T05 |
| CAJA-002-T08 | Lectura multi-caja, monitor y consolidados (API) | T04 |
| CAJA-002-T09 | Historial: filtros y ganancia sin N+1 (API) | T01 |
| CAJA-002-T10 | Retiros: `resumenDia` y `buscarCajaAbierta` | T07, T08 |
| CAJA-002-T11 | UI de configuración y sucursal | T02 |
| CAJA-002-T12 | UI de caja actual en `POR_USUARIO` | T05, T07 |
| CAJA-002-T13 | UI de supervisión (`/caja/supervision`) | T08 |
| CAJA-002-T14 | UI de filtros del historial | T09 |
| CAJA-002-T15 | Concurrencia en PostgreSQL | T03–T08 |
| CAJA-002-T16 | E2E focales y suite completa | T01–T15 |
| CAJA-002-T17 | Documentación y cierre | T16 |

**Paralelismo previsto:** T02 ∥ T03 · después de T04: T05 → T07 (misma ruta) ∥ T06 ∥ T08 ∥ T09 · UI: T11 ∥ T12 ∥ T13 ∥ T14 con sus contratos congelados.

---

### Tarea 1 — Caracterización y mediciones

- **Objetivo:** fijar con tests lo que hoy hace el código con `POR_USUARIO` antes de cambiarlo, y medir lo que el plan dejó para T01.
- **Archivos:** `src/lib/caja/sesionCaja.test.ts`, `src/lib/caja/configuracionModalidad.test.ts`, `src/app/api/caja/route.test.ts`, `src/app/api/cajas/route.test.ts` (sólo tests) y `caracterizacion.md` (nuevo, en esta carpeta).
- **Criterios de aceptación:** tests marcados "cambia en CAJA-002" para: `POR_USUARIO` rechazado al guardar (400), caja `POR_USUARIO` sólo consultable, dos cajas abiertas en una sucursal → 409, apertura con otra caja abierta en la sucursal → 409, cierre excepcional sólo sobre la caja de la sucursal. `caracterizacion.md` con: consumidores reales de `resumenDia`, `buscarCajaAbierta` y `modalidadCajaPredeterminadaDisponible` (`rg` en `src/` y `e2e/`); confirmación de índices de `Caja` (sin migración); cuánto tarda `GET /api/cajas` con `GananciaVentas` por fila sobre el comercio E2E (lectura); writers que llaman `resolverSesionCaja`/`exigirCajaParaEscritura` y dónde la venta diferida toma el lock de sucursal.
- **Pruebas:** `npx vitest run src/lib/caja src/app/api/caja src/app/api/cajas`.
- **Restricciones:** sin cambios de producción; mediciones sólo de lectura.
- ✅ **Implementada 11/12/2026.** 28 tests de caracterización y `caracterizacion.md`. Decisiones del líder a partir de los hallazgos: (1) el modo por defecto del resolver queda **exclusivo** y sólo `exigirCajaParaEscritura` y la venta diferida (`crearVenta.ts:88`) pasan `"escritura"`; así apertura y cierre siguen exclusivos sin tocar `caja/route.ts`. (2) `modalidadCajaPredeterminadaDisponible` tiene consumidor de UI: T02 la deja siempre `true` y T11 la retira. (3) T09 agrupa la ganancia en una consulta y mantiene la columna. Sin migración.

### Tarea 2 — Habilitar `POR_USUARIO` en configuración y sucursales

- **Objetivo:** que las tres modalidades se puedan elegir para el comercio y por sucursal.
- **Archivos:** `src/lib/caja/configuracionModalidad.ts` + test, `src/app/api/configuracion/route.ts` + test, `src/app/api/sucursales/route.ts` y `src/app/api/sucursales/[id]/route.ts` + tests.
- **Criterios de aceptación:** `PUT /api/configuracion` y alta/edición de sucursal aceptan `POR_USUARIO`; el cambio sigue bloqueado con 409 y la lista de sucursales si hay cajas abiertas afectadas (escenario 33); herencia propia/comercio intacta (escenario 34). `modalidadDisponibleEtapa1()` devuelve `true` para las tres (T04 la retira de `sesionCaja.ts`); `modalidadCajaPredeterminadaDisponible` queda `true` o se retira según los consumidores de T01. Mensajes sin "etapa 1".
- **Pruebas:** `npx vitest run src/lib/caja/configuracionModalidad.test.ts src/app/api/configuracion src/app/api/sucursales`.
- **Restricciones:** no tocar `sesionCaja.ts` (T03/T04).
- ✅ **Implementada 11/12/2026.** Configuración y sucursales aceptan `POR_USUARIO`; 409 con lista de sucursales y herencia intactos; `modalidadDisponibleEtapa1` y `modalidadCajaPredeterminadaDisponible` quedan en `true` (los retiran T04 y T11). Deja 6 tests de `sesionCaja.test.ts` en rojo que reescribe T04: no se integra sin T04.

### Tarea 3 — Locks D1: escrituras con el lock de sucursal compartido

- **Objetivo:** que las escrituras de distintos cajeros (y los operadores de una caja compartida) no se esperen entre sí.
- **Archivos:** `src/lib/caja/sesionCaja.ts` + test (parámetro de modo en `resolverSesionCaja`: `"escritura"` → `bloquearClaveCompartida`, `"exclusivo"` → `bloquearClave`); `src/lib/ventas/crearVenta.ts` + test sólo si la venta diferida llama al resolver con otro camino; `src/lib/db/lock.test.ts` (lista de llamadores).
- **Criterios de aceptación:** `exigirCajaParaEscritura` y la venta diferida toman `caja:{t}:{s}` **compartido**; apertura (`POST /api/caja`), cierre (`PATCH`), cambio de modalidad y baja/desactivación de sucursal siguen **exclusivos** (tests que lo fijan, sin cambiar esos archivos si ya usan `bloquearClave`). Orden global intacto: `caja-config` → `auth-usuario` → `auth-rol` → `caja:` → `contador:` → filas. El reclamo condicional `FechaCierre IS NULL` sigue en todos los writers.
- **Pruebas:** `npx vitest run src/lib/caja src/lib/db src/lib/ventas`; la prueba real va en T15.
- **Restricciones:** no cambiar capacidades ni lectura de cajas (T04).
- **Ajuste T01:** modo por defecto `"exclusivo"`; `"escritura"` sólo desde `exigirCajaParaEscritura` y `crearVenta.ts` (diferida). Archivos: `sesionCaja.ts`, `crearVenta.ts` y sus tests, `lock.test.ts` si cambia la lista.
- ✅ **Implementada 11/12/2026.** `resolverSesionCaja(tx, params, modo = "exclusivo")`; `exigirCajaParaEscritura` y la venta diferida pasan `"escritura"` (`bloquearClaveCompartida`); apertura y cierre sin modo, exclusivos. `lock.test.ts` sin cambios. La prueba real queda para T15.

### Tarea 4 — Resolver y capacidades `POR_USUARIO`

- **Objetivo:** que cada usuario resuelva su propia caja y que la supervisión lea cualquier caja por id sin poder operarla.
- **Archivos:** `src/lib/caja/sesionCaja.ts` + test; `src/lib/caja/configuracionModalidad.ts` sólo para retirar `MODALIDADES_ETAPA_1`/`modalidadDisponibleEtapa1` si ya no tienen consumidores.
- **Criterios de aceptación:** con modalidad `POR_USUARIO` (la de las cajas abiertas de la sucursal o, si no hay, la efectiva de la sucursal) se lee sólo la caja con `UsuarioAperturaId = usuarioId` (escenario 7); nunca `findFirst` sin titular (escenario 41); dos del mismo usuario → 409. `calcularCapacidades`: titular con `operarCaja` opera y cierra ordinariamente; los demás no (escenarios 8–9, 20); supervisión sólo consulta y cierra en forma excepcional (CAJA2-RN-04); titular revocado sin escrituras ni cierre ordinario, sin afectar otras cajas (escenarios 23–24). `TURNO_UNICO` y `COMPARTIDA` sin cambios (escenarios 1, 2, 25). Nueva `consultarCajaPorId(db, { tenantId, usuarioId, cajaId })`: tenant, sucursal autorizada, estado y capacidades de esa caja. Mensajes del catálogo §7.2.
- **Pruebas:** `npx vitest run src/lib/caja`.

- ✅ **Implementada 11/12/2026.** Resolver por titular en `POR_USUARIO` (sondeo de modalidad + lectura con `UsuarioAperturaId`), capacidades por titular, caja cerrada sólo consulta (RN-05), `consultarCajaPorId`, retirados `MODALIDADES_ETAPA_1`/`modalidadDisponibleEtapa1`. Quedan `modalidadDisponible`/`disponibleEnEtapa1` fijos en `true` y `@deprecated` hasta que T05/T07 retiren los 409 de `caja/route.ts`. Suite completa 3839 verde.

### Tarea 5 — Apertura y caja propia en `GET /api/caja`

- **Archivos:** `src/app/api/caja/route.ts` (POST y GET `soloAbierta`/`?id=`) + test.
- **Criterios de aceptación:** en `POR_USUARIO` abren varios usuarios en la misma sucursal (escenario 3); el mismo usuario no abre dos en la misma sucursal (409, escenario 4) y sí en otra (escenario 5); `TURNO_UNICO`/`COMPARTIDA` igual que hoy. `soloAbierta` devuelve la caja propia y su `sesion`; la notificación "caja abierta por otro usuario" no se crea en `POR_USUARIO`. `?id=` de una caja ajena sólo con supervisión y acceso a su sucursal (escenario 26).
- **Pruebas:** `npx vitest run src/app/api/caja`.

- ✅ **Implementada 11/12/2026.** Apertura de varias cajas por sucursal en `POR_USUARIO` (una por usuario), sin 409 de modalidad; aviso "Caja abierta sin cerrar" sólo en `TURNO_UNICO`; `soloAbierta` con filtro por titular; `?id=` de caja ajena vía `consultarCajaPorId` (esc. 26). 14 tests nuevos.

### Tarea 6 — Writers en `POR_USUARIO` (verificación)

- **Objetivo:** demostrar que cada operación se imputa a la caja propia sin cambiar los writers.
- **Archivos:** tests de `crearVenta`, `crearCompra`, `cobros/[id]`, `CtaCteCliente`, `proveedores/cta-cte`, `gastos`, `nota-credito`, `nota-debito` (sólo tests; agente de Tests). Si aparece un writer que no pasa por `exigirCajaParaEscritura`, se reporta y el líder asigna el arreglo.
- **Criterios de aceptación:** escenarios 10–17 con la sesión real de `sesionCaja` y Prisma mockeado: la caja usada es la del usuario que opera (el cobro de una diferida va a la caja de quien cobra, escenario 11); sin caja propia → 409 "No tenés una caja abierta en esta sucursal"; el gasto lleva `Gasto.UsuarioId` del autor.
- **Pruebas:** `npx vitest run src/lib/ventas src/lib/compras src/app/api/cobros src/app/api/CtaCteCliente src/app/api/proveedores src/app/api/gastos src/app/api/comprobantes`.

- ✅ **Implementada 11/12/2026.** 62 tests nuevos (`*.porUsuario.test.ts` + helper `src/test/cajaPorUsuario.ts`) con la sesión real: cada writer imputa a la caja propia, 409 sin caja propia, lock `caja:` compartido, cobro de diferida a la caja de quien cobra. Ningún writer fuera de `exigirCajaParaEscritura`.

### Tarea 7 — Cierre y última caja operativa

- **Archivos:** `src/app/api/caja/route.ts` (PATCH) + test, `src/lib/caja/pendientesCaja.ts` + test.
- **Criterios de aceptación:** ordinario sobre la caja propia; un `cajaId` ajeno en ordinario → 403 (escenarios 8 y 20). Excepcional con `cajaId` de cualquier caja abierta de la sucursal y del tenant, con motivo (escenario 21). `contarOtrasCajasOperativas()` cuenta cajas abiertas de la sucursal distintas de la que se cierra con titular habilitado (sin locks del titular); las suspendidas no cuentan. Con pendientes: ordinario permitido si quedan otras operativas (devuelve `pendientesInformados`, escenario 30), 409 `COBROS_PENDIENTES` si es la última (escenario 31); el excepcional los exceptúa (`pendientesExceptuados`). Todo bajo el lock exclusivo de sucursal. Arqueo, snapshot y correo como CAJA-001 (escenarios 19, 22, 36).
- **Pruebas:** `npx vitest run src/app/api/caja src/lib/caja/pendientesCaja.test.ts`.

- ✅ **Implementada 11/12/2026.** `contarOtrasCajasOperativas` y `resolverPendientesCierre` en `pendientesCaja.ts`; ordinario sobre la caja propia, excepcional sobre cualquier caja abierta de la sucursal; `pendientesInformados` / 409 `COBROS_PENDIENTES` en la última operativa. Retirados `modalidadDisponible` y `disponibleEnEtapa1`. `soloAbierta` suma `modalidadCajasAbiertas`. `cajaId` en el body sigue implicando excepcional (schema intacto): un `cajaId` ajeno sin supervisión da 403. Pendiente para T08: unificar `sinLocks`/estado del titular (hoy duplicado en `pendientesCaja.ts`). Suite completa 3942 verde.

### Tarea 8 — Lectura multi-caja, monitor y consolidados (API)

- **Archivos:** `src/lib/caja/resumenFinanciero.ts` + test (`leerFilasMonetarias` con `cajaIds[]` y rango de fechas opcional), `src/lib/caja/consolidadoCaja.ts` + test (nuevo), `src/app/api/cajas/abiertas/route.ts` + test (nuevo), `src/app/api/cajas/consolidado/route.ts` + test (nuevo), `src/app/api/permisos-rutas.test.ts`.
- **Criterios de aceptación:** monitor con titular, sucursal, modalidad, apertura, fondo, entradas/salidas de efectivo, esperado, totales por medio, última actividad y estado `ACTIVA`/`SUSPENDIDA`, de las sucursales autorizadas (escenario 26). Consolidado por sucursal y por comercio con los bloques A (abiertas), B (flujos del período por `Movimiento.Fecha`/`Gasto.Fecha` en hora Argentina, sin fondo inicial, cada `FormaPago.Id` una vez) y C (arqueos cerrados guardados, legacy marcado), escenarios 27–29 y 37–38. Alcance por `UsuarioSucursal`; ADMINISTRADOR y SUPERADMIN todo el comercio; sólo `caja:get` no ve cajas ajenas. Una consulta de filas por bloque, sin N+1. Sólo lectura.
- **Pruebas:** `npx vitest run src/lib/caja src/app/api/cajas src/app/api/permisos-rutas.test.ts`.

- ✅ **Implementada 11/12/2026.** `GET /api/cajas/abiertas` (monitor) y `GET /api/cajas/consolidado` (bloques A/B/C) con `consolidadoCaja.ts`; `leerFilasMonetarias` con `cajaIds[]` y rango; `sinLocks` y `titularesHabilitados` exportados desde `sesionCaja.ts` (sin duplicado en `pendientesCaja.ts`). Importes como número con 2 decimales; período por defecto hoy, máximo 366 días; `SUSPENDIDA` calculado en las tres modalidades. Suite completa 4068 verde.

### Tarea 9 — Historial: filtros y ganancia sin N+1 (API)

- **Archivos:** `src/app/api/cajas/route.ts` + test, `src/hooks/useCajasQuery.ts` + test.
- **Criterios de aceptación:** filtros `responsableId`, `modalidad`, `estado`, `tipoCierre`, `usuarioCierreId` validados con Zod y dentro del alcance por sucursal; `pagination` intacta; la ganancia por caja deja de ser una consulta por fila (agrupada o retirada de la lista según T01).
- **Pruebas:** `npx vitest run src/app/api/cajas src/hooks/useCajasQuery.test.tsx`.

- ✅ **Implementada 11/12/2026.** Filtros validados con Zod dentro del alcance por sucursal (valor inválido → 400); `estado` acepta minúscula y mayúscula; ganancia con una consulta agrupada (`calcularGananciaVentasCajas`, mismos valores que por caja). Sin supervisión, las cajas `POR_USUARIO` ajenas no se listan (regla de permisos de la spec). `tipoCierre=ORDINARIO` no incluye cierres legacy (NULL): **confirmado por Albano el 11/12/2026**, quedan afuera.

### Tarea 10 — Retiros: `resumenDia` y `buscarCajaAbierta`

- **Archivos:** `src/app/api/caja/route.ts` + test (rama `resumenDia`), `src/lib/caja/buscarCajaAbierta.ts` y su test (se borran), `src/lib/db/lock.test.ts` si los nombra.
- **Criterios de aceptación:** `rg` sin consumidores antes de borrar (escenario 42); `GET /api/caja?resumenDia=true` responde 400 de parámetro desconocido o se trata como el GET normal (definir en el test); ningún `findFirst` de caja sin titular ni resolver paralelo (escenario 41).
- **Pruebas:** `npx vitest run src/app/api/caja src/lib/caja src/lib/db`.

- ✅ **Implementada 11/12/2026.** Rama `resumenDia` retirada (el parámetro se ignora); `buscarCajaAbierta.ts` y su test borrados; sin `findFirst` de caja sin titular ni resolver paralelo. Ampliación: el listado/`?historial` de `GET /api/caja` aplica la misma regla que T09 (sin supervisión no lista cajas `POR_USUARIO` ajenas). Pendiente T17: referencias en `docs/`.

### Tarea 11 — UI de configuración y sucursal

- **Archivos:** `src/components/configuracion/ventas/ConfiguracionCaja.tsx` + test, `src/components/sucursales/SucursalForm.tsx` + test, `src/hooks/useConfiguracion.ts` si cambia el DTO.
- **Criterios de aceptación:** tercera opción "Caja por usuario" con su explicación ("cada cajero abre y cierra su propia caja"); 409 con la lista de sucursales como hoy; selector accesible.
- **Pruebas:** `npx vitest run src/components/configuracion src/components/sucursales src/hooks`.

- ✅ **Implementada 11/12/2026.** Opción "Caja por usuario" habilitada en configuración y sucursal, con su explicación; retirado `modalidadCajaPredeterminadaDisponible` de UI, hook y API. Pendiente T17: `docs/API.md` (~línea 212) todavía menciona el flag y el 400 de `POR_USUARIO`.

### Tarea 12 — UI de caja actual en `POR_USUARIO`

- **Archivos:** `src/components/caja/CajaActual.tsx`, `ModalAbrirCaja.tsx`, `EstadoSesionCaja.tsx`, `ModalCerrarCaja.tsx` + tests, `src/hooks/useCaja.ts` + test.
- **Criterios de aceptación:** siempre la caja propia; "Abrir mi caja" aunque otros tengan la suya; aviso de `pendientesInformados` al cerrar; sin acciones sobre cajas ajenas; mensajes del catálogo §7.2.
- **Pruebas:** `npx vitest run src/components/caja src/hooks`.

- ✅ **Implementada 11/12/2026.** "Tu caja está cerrada" + "Abrir mi caja" cuando otros tienen caja en `POR_USUARIO`; toast de `pendientesInformados`; aviso de última caja operativa con pendientes en el modal de cierre; mensajes §7.2 en `EstadoSesionCaja`; retirado el texto de modalidad no disponible. Sin cajas abiertas en la sucursal queda el rótulo genérico "Abrir Caja" (la API no expone la modalidad efectiva).

### Tarea 13 — UI de supervisión (`/caja/supervision`)

- **Archivos:** `src/app/(dashboard)/caja/supervision/page.tsx` (nuevo), `src/components/caja/SupervisionCajas.tsx`, `MonitorCajas.tsx`, `ConsolidadoCajas.tsx` + tests (nuevos), `src/hooks/useSupervisionCaja.ts` + test (nuevo), `src/components/dashboard/Sidebar.tsx` + test.
- **Criterios de aceptación:** pestañas *Cajas abiertas* y *Consolidados*; tabla con `GenericTable` y tarjetas en móvil; "Ver" abre el detalle de sólo lectura y "Cierre excepcional" reutiliza `ModalCerrarCaja` con `cajaId`; consolidados con los tres bloques rotulados (abiertas, período, arqueos) y selector de sucursal/período; nada permite operar. Sidebar: "Supervisión de caja" apunta a `/caja/supervision` con `caja_supervision:page` (ADMINISTRADOR y SUPERADMIN siempre).
- **Pruebas:** `npx vitest run src/components/caja src/hooks src/components/dashboard`.

- ✅ **Implementada 11/12/2026.** Página `/caja/supervision` con pestañas *Cajas abiertas* (monitor con Activa/Suspendida, "Ver" de sólo lectura, cierre excepcional con `ModalCerrarCaja`) y *Consolidados* (bloques A/B/C, sucursal y período). Sidebar "Supervisión de caja" y entrada en el buscador global. Ampliación: `routePermissions.ts` admite permisos alternativos y la ruta más específica gana: `/caja/supervision` exige `caja_supervision:page`; `/caja/historial` acepta `caja:page` o `caja_supervision:page`.

### Tarea 14 — UI de filtros del historial

- **Archivos:** `src/components/caja/Cajas.tsx` + test.
- **Criterios de aceptación:** filtros de responsable, modalidad, estado, tipo de cierre y usuario de cierre; la selección y la página se reinician al cambiar filtros (patrón GenericTable).
- **Pruebas:** `npx vitest run src/components/caja/Cajas.test.tsx`.

- ✅ **Implementada 11/12/2026.** Filtros de modalidad, responsable, tipo de cierre y usuario de cierre en `Cajas.tsx`, con vuelta a página 1 y "Limpiar filtros". Usuarios de los selectores desde `GET /api/empleados?limit=100` (sin `empleados:get` cae a los usuarios de la página actual). Mejora posible fuera de alcance: endpoint de usuarios para filtros con permiso de caja.

### Tarea 15 — Concurrencia en PostgreSQL

- **Archivos:** `src/lib/caja/caja.concurrent.test.ts` (se amplía; sigue salteado sin `CAJA_DB_TESTS=1`).
- **Criterios de aceptación:** escenarios 3–6 (aperturas), 18 (escritura vs cierre), 24 (revocación de un titular sin frenar a otro), 32 (cierre simultáneo de las dos últimas cajas con pendientes), 43 y 44 (revocación vs último cierre en los dos órdenes); dos ventas de dos cajeros en la misma sucursal **no se esperan** (D1, con tiempos); y los 32 escenarios de CAJA-001 siguen pasando con D1.
- **Pruebas:** `CAJA_DB_TESTS=1 npx vitest run src/lib/caja/caja.concurrent.test.ts` con el `.env` cargado; `pnpm test` sigue verde sin la variable.
- **Restricciones:** sólo el comercio "CAJA-001 concurrencia"; sin otros procesos sobre la base.

- ✅ **Implementada 11/12/2026.** 26 escenarios nuevos (58 en total) en PostgreSQL: aperturas `POR_USUARIO` (3–6), escritura vs cierre (18), revocación (24), cierre simultáneo de las dos últimas con pendientes (32), revocación vs último cierre (43, 44) y D1 medido (dos cajeros no se esperan; apertura y cierre sí). Los 32 de CAJA-001 siguen verdes. Bug encontrado y corregido por el líder: un `lock_timeout` de una consulta del ORM (fila de `Caja`) llegaba como `PrismaClientUnknownRequestError` sin `code` y salía 500; `isConcurrencyError` lo reconoce por el mensaje y responde 409 `CONCURRENCIA`. Observaciones: en `COMPARTIDA` los operadores de una misma caja siguen ordenados por la fila de `Caja` (D1 paraleliza entre cajas, no dentro de una); más de 4–5 aperturas simultáneas en una sucursal pueden dar 409 por `lock_timeout` con la latencia actual.

### Tarea 16 — E2E focales y suite completa

- **Archivos:** `e2e/journey/06-caja.spec.ts` y `e2e/journey/README-fase-07.md`.
- **Criterios de aceptación:** fase 7 ampliada con dos cajeros en `POR_USUARIO` (cada uno abre, vende y cierra su caja), monitor y consolidado, y vuelta a la modalidad original del comercio E2E al terminar; fases afectadas y después la suite completa, un worker, con las rutas precompiladas.
- **Pruebas:** comandos de [Specs/README.md](../../README.md#e2e-fases-afectadas-o-suite-completa).

- ✅ **Implementada 11/12/2026.** Fase 7 ampliada con el bloque "Caja por usuario" (7.17–7.30): modalidad desde la UI, admin y cajero abren, venden y cierran cada uno su caja, "Abrir mi caja", 403 del cajero en supervisión, monitor y consolidado del admin, vuelta a la modalidad original y `afterAll` de limpieza. Fase 7 25/25 y fase 8 7/7. Cajero de prueba permanente `cajero_e2e` (se desbloquea al empezar y se bloquea al terminar; un empleado con ventas no se puede borrar). Sin cubrir en E2E: escenarios 26/28 (una sola sucursal activa) y 31 (requiere venta y cobro separados); los cubren API y T15.

### Tarea 17 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/modules/caja.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `Specs/README.md`, `Specs/portal-proveedores/README.md`, `spec.md` (estado e historial) y este `task.md`.
- **Criterios de aceptación:** rutas nuevas (`/api/cajas/abiertas`, `/api/cajas/consolidado`) y cambios de `/api/caja` y `/api/cajas` verificados contra los handlers; D1 documentada en el módulo; `resumenDia` y `buscarCajaAbierta` retirados de la documentación; gate fiscal como regla de proceso; `git diff --check` limpio.

- ✅ **Implementada 11/12/2026.** Actualizados `docs/API.md` (rutas nuevas, `/api/caja`, `/api/cajas`, locks D1, configuración y sucursales sin el 400 de `POR_USUARIO` ni `modalidadCajaPredeterminadaDisponible`; 101 rutas / 170 operaciones), `docs/modules/caja.md` (modalidad `POR_USUARIO`, D1, última caja operativa, supervisión y permisos de ruta, `resumenDia` y `buscarCajaAbierta` retirados), `docs/ARCHITECTURE.md`, `docs/ROADMAP.md` (CAJA-002 pasa al CHANGELOG; pendientes nuevos), `docs/CHANGELOG.md` (11/12/2026), `docs/TESTING.md` y `e2e/journey/README.md` (fase 7: 11 → 25 tests, cajero `cajero_e2e`, concurrencia 58 escenarios), `Specs/README.md`, `Specs/portal-proveedores/README.md` y `spec.md` (1.4.2). Gate fiscal documentado como regla de proceso (FISC-003 antes de usar `COMPARTIDA`/`POR_USUARIO` con clientes), sin flags en el código.
