# Tareas — SPEC-FISC-003: integridad y concurrencia fiscal

Fase 3 SDD. Spec: [spec.md](spec.md) v1.3.0 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 11/12/2026 (D1 opción A y D2).

**Estado:** ✅ **APROBADA por Albano el 11/12/2026.** 🟢 Implementada y ✅ **cerrada el 14/12/2026** (T01–T16; ver la verificación final al pie).
**Base:** `master` en `a38cc33` (CAJA-001 y CAJA-002 integradas).
**Migración:** una (T03). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento.
**Gate:** al cerrar esta spec queda cumplido el gate para usar `COMPARTIDA` y `POR_USUARIO` con clientes (regla de proceso).

**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 10 Empleados y Roles (`09-empleados-roles.spec.ts`), 12 Analíticas (`11-analiticas.spec.ts`, tablero ARCA).
**Suite completa:** sí, al cierre: setup 0 y fases 1–13, Chromium, un worker, con las rutas precompiladas.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet); Tests (Sonnet) escribe pruebas sin tocar producción; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `src/lib/services/facturacion.service.ts` lo tocan T06 y T07 **en serie**; `src/components/caja/CajaActual.tsx`, sólo T12.
- Nunca transacción ni lock abierto durante una llamada a ARCA. Nada se borra (ni FE ni intentos). Ningún rechazo se inventa.
- Tests: ARCA siempre simulado; nunca ARCA real.
- Base de prueba sólo para T03 (migración, con autorización), T14 y T15, en serie, con el comercio propio "FISC-003 concurrencia" para concurrencia y el comercio E2E para los E2E.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| FISC-003-T01 | Caracterización, timeout del SDK y preflight | — |
| FISC-003-T02 | Permisos `comprobantes`, `facturacion`, `facturacion_supervision` | T01 |
| FISC-003-T03 | Esquema, migración y backfill | T01 |
| FISC-003-T04 | ARCA: timeouts y clasificación estricta de respuestas | T01 |
| FISC-003-T05 | Coordinador `SerieFiscal` (lease, fence, reserva) | T03 |
| FISC-003-T06 | `autorizarComprobante()` por fases, sin borrados | T04, T05 |
| FISC-003-T07 | Verificar, Recuperar y Resolver (servicio) | T06 |
| FISC-003-T08 | Rutas individuales | T02, T07 |
| FISC-003-T09 | Lotes (`bulk-reprocesar` → lote, D1) | T08 |
| FISC-003-T10 | `GET/PATCH /api/comprobantes` y tablero ARCA | T02, T06 |
| FISC-003-T11 | Consumidores: venta, cobro, NC y ND | T06 |
| FISC-003-T12 | UI `CajaActual`: estados, acciones y lote | T08, T09 |
| FISC-003-T13 | UI detalle: historial fiscal y resolución supervisada | T08 |
| FISC-003-T14 | Concurrencia PostgreSQL con ARCA simulado | T09, T11 |
| FISC-003-T15 | E2E focales y suite completa | T12, T13, T14 |
| FISC-003-T16 | Documentación y cierre | T15 |

Paralelismo: T02 ∥ T03 ∥ T04 después de T01; T08 ∥ T10 ∥ T11; T12 ∥ T13.

---

### Tarea 1 — Caracterización, timeout del SDK y preflight

- **Objetivo:** fijar con tests lo que hoy hace la facturación antes de cambiarlo, y medir lo que el plan dejó abierto.
- **Archivos:** `src/lib/services/facturacion.service.test.ts`, `src/lib/services/arca.service.test.ts`, tests de `src/app/api/facturacion/electronica/**` y `src/app/api/comprobantes/route.test.ts` (sólo tests); `caracterizacion.md` (nuevo, en esta carpeta).
- **Criterios de aceptación:** tests marcados "cambia en FISC-003 (Tn)" para: borrado de la FE propia no autorizada, borrado de `feConflicto` antes de validar, respuesta vacía de ARCA = `RECHAZADO`, `RECHAZADO` sintético `DocTipo 99` del masivo, fecha UTC 00:00 del masivo, reprocesar/masivo/PATCH sin validar sucursal, tablero ARCA sin permiso. `caracterizacion.md` con: cómo pasar un timeout/`AbortSignal` a `@arcasdk/core` 1.3.1 (o confirmar que no se puede), consumidores reales de `autorizarComprobante()`, y el preflight de sólo lectura de la base de prueba: cantidad de FE por clase de §11 de la spec.
- **Pruebas:** `npx vitest run src/lib/services src/app/api/facturacion src/app/api/comprobantes`.
- **Restricciones:** sin cambios de producción; la base sólo se lee.

- ✅ **Implementada 11/12/2026.** +76 tests de caracterización y `caracterizacion.md`. Hallazgos y decisiones del líder:
  1. **Bug existente:** la recuperación de CAE lee `voucherInfo.ResultGet.*`, pero el SDK 1.3.1 devuelve un DTO plano en camelCase: con ARCA real nunca recupera y reemite (riesgo de doble autorización). Queda fijado con `it.fails`; lo corrige T07.
  2. **El SDK no admite timeout** (ni en el constructor ni por llamada) y su `getVoucherInfo` descarta IVA, tributos, asociados y fechas de servicio que §9.2 manda comparar. Decisión: **T04 arma un cliente WSFEv1 propio** para `FECompUltimoAutorizado`, `FECompConsultar` (respuesta cruda) y `FECAESolicitar`, con `soap` como dependencia directa (hoy transitiva) y `AbortSignal.timeout(25 s)`; el login WSAA sigue en el SDK.
  3. **Sintéticos reales:** se crean con número máximo + 1, no con `CbteNumero 0`. T03 los identifica por `Estado='RECHAZADO' AND Resultado IS NULL AND ResponseXml IS NULL AND DocTipo=99`.
  4. **Preflight (base de prueba):** 76 FE (74 autorizadas, 2 sintéticas, 0 pendientes con número), 117 comprobantes fiscales sin FE, sin duplicados contra los índices parciales; dos pares (CUIT, entorno) de homologación compartidos por dos comercios cada uno (caso FIS-D08, T14 aísla con CUIT o PV propios).
  5. Fuera de alcance, al ROADMAP: el SDK guarda el ticket WSAA en `node_modules` (sin `ticketStorage`); revisar en el entorno de despliegue.

### Tarea 2 — Permisos

- **Archivos:** `src/lib/constants/permissions.ts`, `src/app/api/permisos-rutas.test.ts`, `src/components/empleados/RolForm.tsx` + test, y una función de autorización fiscal (`src/lib/facturacion/autorizacionFiscal.ts` + test, nueva) con el patrón de `autorizacionCaja.ts`.
- **Criterios de aceptación:** módulos `comprobantes`, `facturacion` y `facturacion_supervision` con `page/get/set` y su ayuda en `RolForm`; ADMINISTRADOR y SUPERADMIN tienen todo; los roles existentes no reciben `:set` nuevos (§7, FIS-D09); acceso a la sucursal del comprobante (no sólo `x-sucursal-id`).
- **Pruebas:** `npx vitest run src/lib/facturacion src/components/empleados src/app/api/permisos-rutas.test.ts`.

- ✅ **Implementada 11/12/2026.** Módulos `comprobantes`, `facturacion` y `facturacion_supervision` (page/get/set) con descripciones y ayuda en `RolForm`; `autorizacionFiscal.ts` (`resolverAutorizacionFiscal`, `exigirCapacidadFiscal`) con acceso por `UsuarioSucursal` a la sucursal del comprobante; ADMIN/SUPERADMIN todo; ningún rol existente recibe permisos nuevos. Las claves se crean en la base al guardar un rol o con `scripts/sync-permisos.ts`.

### Tarea 3 — Esquema, migración y backfill

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/<fecha>_fisc003_serie_fiscal/migration.sql` (nuevo).
- **Criterios de aceptación:** modelos `SerieFiscal`, `IntentoFacturaElectronica`, `EventoIntentoFiscal`, `LoteAutorizacionFiscal` y `LoteAutorizacionFiscalItem`, y columnas nuevas de `FacturaElectronica`, como en el plan. Índices parciales en SQL: dueño vivo único por número en intentos; FE autorizadas únicas por identidad real y, sin identidad, por `(TenantId, PV, tipo, número)`. Backfill idempotente de `EstadoTecnico` según §11, sin inventar CUIT, entorno ni intentos. `prisma generate` y `tsc` limpios.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`. Aplicación en la base de prueba **sólo con autorización de Albano**; después `prisma migrate status` y reinicio de `next dev`.

- ✅ **Escrita y aplicada 11/12/2026** (base Supabase de prueba, autorizada por Albano; `migrate deploy`). Migración `20261211120000_fisc003_serie_fiscal`: 7 enums, 5 modelos, columnas nuevas de FE (`CbteNumero` opcional), 3 CHECK y 3 únicos parciales en SQL (Prisma 6.19 los ignora al comparar: `migrate diff` vacío), backfill idempotente de `EstadoTecnico` (default `HISTORICO_SIN_EVIDENCIA` hasta que T06 lo setee en cada alta). Probada en un PostgreSQL local desechable. Verificado después de aplicar: 74 FE `AUTORIZADO` y 2 sintéticas `HISTORICO_SIN_EVIDENCIA`/`RECHAZADO` (FE 84/85 del tenant 3), los 3 CHECK y los 3 únicos parciales creados, 0 series.

### Tarea 4 — ARCA: timeouts y clasificación estricta

- **Archivos:** `src/lib/services/arca.service.ts` + test.
- **Criterios de aceptación:** timeout de 25 s por llamada SOAP (según T01); `Resultado = "R"` explícito es rechazo confirmado; respuesta vacía o sin CAE ni `R` es resultado incierto; los errores de transporte se distinguen de los de prevalidación; nunca se registran certificados, token ni sign.
- **Pruebas:** `npx vitest run src/lib/services/arca.service.test.ts`.

- ✅ **Implementada 11/12/2026.** Cliente propio `wsfev1.client.ts` (`soap@1.9.3` directa) para último autorizado, consulta cruda y solicitud de CAE, con timeout de 25 s por llamada (también en el login WSAA) y errores tipados (`ArcaTransporteError`, `ArcaPrevalidacionError`, `ArcaRespuestaError`) sin secretos; `clasificacion` = `AUTORIZADO` / `RECHAZO_CONFIRMADO` / `INCIERTO` (vacía, `P` o `A` sin CAE = incierto); último autorizado sin número = error; `consultarComprobanteCrudo` (602 = inexistente). Se dejó de loguear el error completo de axios (llevaba token y sign). Depende de clases internas de `@arcasdk/core` 1.3.1. Pendientes fuera de alcance: `verificarConexionArca` sin timeout; ticket WSAA en `node_modules`. Suite completa 4217 verde.

### Tarea 5 — Coordinador `SerieFiscal`

- **Archivos:** `src/lib/facturacion/serieFiscal.ts` + test (nuevos).
- **Criterios de aceptación:** `adquirirLease`, `reservarNumero` y `consolidar` según el plan: TX cortas, `FOR UPDATE`, reclamo condicional con `FenceToken + 1`, barrera de reserva activa, escrituras fenced; un fence vencido sólo registra `EventoIntentoFiscal`; incierto libera el lease y conserva la reserva; 409 reintentable con lease vigente. Serie sin `TenantId`.
- **Pruebas:** `npx vitest run src/lib/facturacion`.

- ✅ **Implementada 11/12/2026.** `serieFiscal.ts`: `claveSerie`, `adquirirLease` (lease vigente → `SERIE_OCUPADA` reintentable; reserva activa con lease no vigente → `SERIE_CON_RESERVA_ACTIVA` (orden corregido el 14/12 por el bug 1 de T14); opción `recuperarIntentoId` para que T07 tome la serie reservada por ese mismo intento), `renovarLease`, `reservarNumero` (fenced; bloquea dueño vivo, FE autorizada e histórica `PENDIENTE` del mismo comercio; guarda contra segundo número del mismo comprobante), `consolidar` (fenced por reserva; tardía = evento sin tocar nada), `liberarReservaConEvidencia` (motivo y evidencia; nunca rechazo ARCA). Errores 409 tipados. 101 tests unitarios con un `db` falso que respeta las condiciones; el SQL crudo se valida en PostgreSQL real en T14.

### Tarea 6 — `autorizarComprobante()` por fases

- **Archivos:** `src/lib/services/facturacion.service.ts` + test.
- **Criterios de aceptación:** fases 1–4 de §9.1; sin `delete` de FE propia ni ajena; prevalidación sin número ni reserva (`ERROR_PREVALIDACION`); incierto con número deriva a recuperación y nunca pide número nuevo; payload normalizado y congelado antes del SOAP; ninguna TX abierta durante ARCA; resultado con `estadoVisible` e `intentoId` sin romper la forma actual. Los tests de caracterización "cambia en FISC-003 (T06)" se actualizan.
- **Pruebas:** `npx vitest run src/lib/services src/lib/facturacion`.

- ✅ **Implementada 11/12/2026.** `autorizarComprobante()` por fases sobre el coordinador, sin ningún borrado (test que lo verifica); incierto o intento vivo nunca piden número; prevalidación sin número ni reserva; transporte caído o respuesta ambigua = `Por verificar` con reserva; `R` explícita = `Rechazada` con número liberado; respuesta tardía = evidencia. Nuevo `estadoVisible.ts` (mapeo puro §8.1). Resultado suma `estadoVisible`, `intentoId` y `motivo`. Suite completa 4373 verde. **Aviso:** hasta T09 el masivo viejo borra una FE con rechazo confirmado: no usar el masivo con ARCA hasta T09. Para T07: `liberarLease`, refrescar `FacturaElectronicaIva` al reutilizar la FE, exponer `FchProceso`, y fallo en etapa WSAA = no envío demostrado.

### Tarea 7 — Verificar, Recuperar y Resolver

- **Archivos:** `src/lib/services/facturacion.service.ts` (o `src/lib/facturacion/recuperacion.ts`, nuevo) + test.
- **Criterios de aceptación:** Verificar es sólo lectura y no cuenta como intento; Recuperar con lease y matching canónico de §9.2 (rango, importes, IVA, tributos, fechas, asociados; campos no devueltos no se fabrican), casos A–D; Resolver con motivo obligatorio y las prohibiciones de FIS-D10.
- **Pruebas:** `npx vitest run src/lib/services src/lib/facturacion`.

- ✅ **Implementada 12/12/2026.** `recuperacion.ts` (`verificarEnArca` solo lectura + evento; `recuperarAutorizacion` casos A–D con lease fenced; `resolverInconsistencia` con dos acciones: `REVERIFICAR_Y_CONSOLIDAR` y `DERIVAR_A_SOPORTE` con exportación sanitizada; nunca CAE manual ni liberar reserva) y `matchingArca.ts` (matching estricto; `NO_CONCLUYENTE` = ambigüedad → INCONSISTENTE). En `serieFiscal.ts`: `liberarLease`, `marcarInconsistente`, IVA reescrito al reutilizar la FE. `FchProceso` → `FechaAutorizacionArca` (hora ART). WSAA caído → `No` con `ERROR_AUTENTICACION_ARCA`. FE históricas sin intento: Verificar/Recuperar responden 409. Suite completa 4668 verde, tsc y eslint limpios. **Decisión abierta:** los intentos `RECUPERACION`/`RESOLUCION_SUPERVISADA` se guardan con `EstadoIntento = ERROR_PREVALIDACION` (único estado fuera del índice `dueno_vivo`); T08/T13 deben guiarse por `TipoAccion`. Alternativa: valor neutro nuevo en el enum (requiere otra migración).

### Tarea 8 — Rutas individuales

- **Archivos:** `src/app/api/facturacion/electronica/[id]/reprocesar/route.ts` + test; nuevas `verificar`, `recuperar`, `resolver` e `intentos` bajo `[id]/` + tests; `src/app/api/permisos-rutas.test.ts`.
- **Criterios de aceptación:** permisos de la tabla del plan; acceso a `comprobante.SucursalId`; 403 sin adquirir lease ni mutar (escenario de pérdida de permisos); historial sin secretos.
- **Pruebas:** `npx vitest run src/app/api/facturacion src/app/api/permisos-rutas.test.ts`.

- ✅ **Implementada 13/12/2026.** Helper `accesoComprobante.ts` (id, comprobante por tenant → 404, capacidad + sucursal del comprobante → 403 antes de cualquier servicio; sin sucursal solo ADMIN/SUPERADMIN). Reprocesar con `comprobantes:set`, idempotente, bloque `fiscal`; HTTP 200 `Sí`, 400 `Rechazada`/`No`, 409 `Por verificar`/`Procesando`/`Pendiente`/`Inconsistente`. Nuevas verificar (`comprobantes:get`), recuperar (`comprobantes:set`), resolver (`facturacion_supervision:set`, Zod `.strict()`) e intentos (`comprobantes:get`, sin secretos, registros de acción con `esRegistroAccion: true` y `estadoIntento: null`). Rate limit `arcaComercio` en las que llaman a ARCA; verificar/recuperar/resolver no exigen plan ni ARCA habilitada (permite consolidar un CAE ya emitido). 432 tests de facturación, comprobantes y permisos verdes; tsc y eslint limpios.

### Tarea 9 — Lotes

- **Archivos:** `src/app/api/facturacion/electronica/bulk-reprocesar/route.ts` + test; `src/lib/facturacion/lotes.ts` + test (nuevo); `src/app/api/facturacion/lotes/[id]/route.ts` + test (nueva).
- **Criterios de aceptación:** el masivo crea un lote y responde enseguida; procesa por tramos con `after()` y continuación firmada (D1 opción A), con lease del lote; un lote frenado lo retoma la consulta de su estado; valida sucursal por ítem; excluye `AUTORIZADO`, `Pendiente`, `Procesando`, `Por verificar`, `Inconsistente` e históricos sin evidencia; orden `CbteFch, Fecha, Id`; fecha al mediodía ART; **sin `RECHAZADO` sintético ni borrados**; cancelar sólo afecta ítems pendientes.
- **Pruebas:** `npx vitest run src/app/api/facturacion src/lib/facturacion`.

- ✅ **Implementada 13/12/2026.** `lotes.ts` (alta en una TX corta con exclusiones y sucursal por ítem, orden día ART/`Fecha`/`Id`, mediodía ART con `updateMany` condicional; lease del lote con TTL 120 s; tramos de 35 s con `after()` y continuación firmada `Bearer CRON_SECRET`; cancelar solo `PENDIENTE`). `bulk-reprocesar` responde 202 con `loteId`, `GET/PATCH /api/facturacion/lotes/[id]` (progreso, retoma frenados, cancelar), `.../continuar` firmada y cron diario `/api/cron/lotes-fiscales` en `vercel.json`. Sin sintéticos ni borrados. Desvíos aceptados por el líder: serie bloqueada → ítem `OMITIDO` con "Serie aguardando verificación" (se reintenta con un lote nuevo; `PENDIENTE` dejaba el lote en loop); prevalidación local `No` → `OMITIDO`; comprobante sin sucursal excluido; sin FE = elegible. El líder endureció la firma: sin `CRON_SECRET` solo acepta localhost en desarrollo y fuera de Vercel. Suite completa 4919 verde, tsc y eslint limpios. **Pendiente para T12:** `CajaActual.tsx` todavía lee `resumen.exitosos` del masivo viejo (rompe hasta T12). Para T14: lease del lote y filtros `FacturaElectronica: { is }` contra PostgreSQL real.

### Tarea 10 — `GET/PATCH /api/comprobantes` y tablero ARCA

- **Archivos:** `src/app/api/comprobantes/route.ts` + test, `src/app/api/dashboard/arca/route.ts` + test.
- **Criterios de aceptación:** GET y PATCH validan la sucursal; PATCH sólo en `RECHAZO_ARCA_CONFIRMADO`, `ERROR_PREVALIDACION` o `NO_SOLICITADA`, limpia la FE y conserva el intento viejo en el historial; tablero con permiso y conteos por estado visible.
- **Pruebas:** `npx vitest run src/app/api/comprobantes/route.test.ts src/app/api/dashboard`.

- ✅ **Implementada 11/12/2026.** GET valida acceso a la sucursal del comprobante (sin sucursal: solo ADMIN/SUPERADMIN) y suma `estadoVisible`. PATCH exige `comprobantes:set` + `gestionarComprobantes` en la sucursal; solo sobre `RECHAZO_ARCA_CONFIRMADO`/`ERROR_PREVALIDACION`/`NO_SOLICITADA` (409 en el resto, incluidos sintéticos); `updateMany` condicional en una TX (409 si otro proceso tomó la FE), limpia la FE a `NO_SOLICITADA` sin borrar nada y registra un evento `OBSERVACION`. Tablero ARCA: `facturacion:get` o `comprobantes:get` (o ADMIN), `porEstado` con los 8 estados; sintéticos cuentan como `No`. Abierto: PATCH sobre comprobante sin FE sigue en 400; `SOLICITANDO` con lease vencido cuenta como `Procesando` en el tablero; roles con `ventas:set` sin `comprobantes:set` pierden el PATCH (aviso para T16).

### Tarea 11 — Consumidores

- **Archivos:** `src/lib/ventas/crearVenta.ts`, `src/app/api/cobros/[id]/route.ts`, `src/app/api/comprobantes/nota-credito/route.ts`, `nota-debito/route.ts` + tests.
- **Criterios de aceptación:** siguen post-commit; devuelven el estado visible real (sin "RECHAZADO" engañoso ni `null`); una falla fiscal nunca revierte la operación comercial.
- **Pruebas:** `npx vitest run src/lib/ventas src/app/api/cobros src/app/api/comprobantes`.

- ✅ **Implementada 11/12/2026.** Nuevos `respuestaFiscal.ts` (bloque `fiscal` uniforme, mensajes, `arcaStatusCompat`: `Sí`→AUTORIZADO, `Rechazada`→RECHAZADO, `No aplica`→null, resto→PENDIENTE) y `autorizarPostCommit.ts` (no lanza; ante excepción relee la FE y nunca asume no envío). Venta, cobro, NC y ND devuelven `fiscal` + compat. Diferida: `No` + `PENDIENTE` (ya no compartible sin CAE). ARCA deshabilitada: `No aplica`. Hasta T12 las pantallas viejas solo avisan con RECHAZADO: un `Por verificar` muestra toast de éxito; T12 debe leer `fiscal.estadoVisible`/`fiscal.mensaje` (VentaFooter, CobrarModal, NotaCreditoModal, NotaDebitoModal; ampliar el tipo de los modales de nota). 968 tests de comprobantes, componentes y ventas verdes.

### Tarea 12 — UI `CajaActual`

- **Archivos:** `src/components/caja/CajaActual.tsx` + test, hooks de facturación que hagan falta + tests.
- **Criterios de aceptación:** chip con los 8 estados y sus tonos; acciones según estado y permiso (Autorizar, Verificar en ARCA, Recuperar); el masivo crea un lote y muestra su progreso; nada sobre `Procesando`, `Inconsistente` ni `No aplica`.
- **Pruebas:** `npx vitest run src/components/caja src/hooks`.

- ✅ **Implementada 13/12/2026.** CajaActual: `EstadoFiscalChip`, acciones Autorizar/Verificar/Recuperar por estado y permiso (`accionesFiscales.ts`, puro), masivo con card de progreso del lote (`LoteFiscalProgreso`, sondeo cada 2 s, cancelar); fecha fuera de ±5 días → lote de uno con modal de fecha. Consumidores (VentaFooter, CobrarModal, NC, ND) con `avisoFiscal.ts`: éxito solo en `Sí`/`No aplica`, rojo en `Rechazada`, amarillo en el resto. Literales de resolución unificados en `accionesResolucion.ts`. El líder sumó `EstadoTecnico` y `CbteNumero` a los dos selects de FE de `GET /api/caja` (sin eso CajaActual caía al fallback conservador). Suite completa 5006 verde, tsc y eslint limpios.

### Tarea 13 — UI detalle: historial fiscal y resolución

- **Archivos:** pantalla de detalle del comprobante (la que use hoy la app) + test; componente `HistorialFiscal` + test (nuevo).
- **Criterios de aceptación:** intentos y eventos en orden, sin secretos; "Resolver inconsistencia" sólo con `facturacion_supervision:set`, motivo obligatorio y acciones permitidas.
- **Pruebas:** `npx vitest run src/components`.

- ✅ **Implementada 13/12/2026.** `EstadoFiscalChip` (8 estados, reutilizable por T12), `HistorialFiscal` (intentos y eventos plegados; registros de acción como "Acción realizada"; "Verificar en ARCA" en `Por verificar`/`Inconsistente`) y `ResolverInconsistenciaModal` (motivo 10–500 con contador, dos acciones, descarga JSON para soporte). El detalle usa `estadoVisible`. Permisos: historial con `comprobantes:get`, resolver con `facturacion_supervision:set` (ADMIN todo). 88 tests de `src/components/comprobantes` verdes. Pendiente menor: los literales de acción y el mínimo de 10 están duplicados en el cliente (`recuperacion.ts` importa Prisma); el historial muestra "Usuario #id" sin nombre.

### Tarea 14 — Concurrencia PostgreSQL con ARCA simulado

- **Archivos:** `src/lib/facturacion/fiscal.concurrent.test.ts` (nuevo; salteado sin `FISC_DB_TESTS=1`).
- **Criterios de aceptación:** los 12 escenarios de §12 de la spec, más dos emisiones simultáneas en la misma serie desde dos cajas (`POR_USUARIO`) que terminan con números distintos y sin borrar evidencia; comercio propio "FISC-003 concurrencia"; mock de WSFEv1 con demoras, timeouts, respuestas tardías y `FECompConsultar` igual, distinto o inexistente.
- **Pruebas:** `FISC_DB_TESTS=1 npx vitest run src/lib/facturacion/fiscal.concurrent.test.ts` con el `.env` cargado; `pnpm test` sigue verde sin la variable.

- ✅ **Implementada 14/12/2026.** `fiscal.concurrent.test.ts` + `fiscal.testutils.ts` (simulador WSFEv1 con demoras, timeouts, tardías, `R`, WSAA y `FECompConsultar` igual/distinto/inexistente; comercios propios Id 6 y 7, CUIT ficticios, PV por escenario). 40/40 contra la base de prueba (≈10 min): los 12 escenarios de §12, dos cajas `POR_USUARIO` simultáneas (números 1 y 2), cuatro emisiones (1–4), incierto bloquea serie y lote, fencing, lease del lote, filtros `FacturaElectronica: { is }`, índices y CHECK. Bugs encontrados y corregidos: (1) `adquirirLease` daba `SERIE_CON_RESERVA_ACTIVA` ante una emisión normal en vuelo → ahora `SERIE_OCUPADA`; (2) Recuperar con consolidación tardía dejaba el lease colgado hasta el TTL → se libera y responde `YA_AUTORIZADO` sin evento tardío espurio; (3) contadores del lote desfasados tras perder el lease → `recalcularContadoresLote`. `caja.concurrent.test.ts` §10 adaptada al flujo nuevo: 58/58. `pnpm test` 5013 verde, tsc y eslint limpios. En la base quedan solo las filas maestras de los comercios de prueba (0 transaccionales). Riesgo residual: ventana de milisegundos entre lectura y escritura de contadores del lote (solo la columna agregada; el progreso se calcula desde los ítems).

### Tarea 15 — E2E focales y suite completa

- **Archivos:** `e2e/journey/06-caja.spec.ts`, `09-empleados-roles.spec.ts`, `11-analiticas.spec.ts` y sus `README-fase-XX.md` según haga falta.
- **Criterios de aceptación:** el comercio E2E no usa ARCA: se comprueban estados visibles, permisos nuevos en roles y el tablero ARCA con permiso; fases afectadas y después la suite completa, un worker, con las rutas precompiladas.
- **Pruebas:** comandos de [Specs/README.md](../README.md#e2e-fases-afectadas-o-suite-completa).

- ✅ **Hecha 14/12/2026.** Specs E2E: 7.24b (chip de estado fiscal en Caja, sin acciones fiscales sin ARCA), venta/NC/ND con `fiscal.estadoVisible = "No aplica"`, 10.17 (permisos fiscales en el formulario de roles), 12.5c (tablero ARCA con permiso y `porEstado`). Hallazgo corregido por el líder: Caja y `GET /api/comprobantes` mostraban `No` y ofrecían "Autorizar" en un comercio sin ARCA mientras la venta respondía `No aplica`; ahora una factura sin FE en un comercio que no emite con ARCA es `No aplica` y no ofrece Autorizar (`estadoVisibleDeMovimiento(..., arcaActiva)`). Se endurecieron tres pruebas con fallos de entorno (5.10 sin `networkidle`, ND con 90 s, 12.5c reintenta si el navegador descarta el cuerpo). Fases afectadas 59/59; caja y ventas repetidas tras la corrección 33/33. **Suite completa final: 183 pasaron, 1 salteado (40,2 min)**; el único fallo (PWA, doble render transitorio del login, sin relación con la spec) pasó solo 5/5.

### Tarea 16 — Documentación y cierre

- **Archivos:** `docs/modules/facturacion-afip.md`, `docs/API.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/TESTING.md`, `Specs/README.md`, `Specs/portal-proveedores/README.md`, `spec.md` y este `task.md`.
- **Criterios de aceptación:** rutas nuevas y cambios verificados contra los handlers; coordinador, estados y permisos documentados; aviso de `comprobantes:set` para roles existentes; **gate cumplido** para `COMPARTIDA` y `POR_USUARIO`; `git diff --check` limpio.
- ✅ **Hecha 14/12/2026.** `facturacion-afip.md` reescrito (coordinador, estados, Verificar/Recuperar/Resolver, lotes, históricos, permisos, limitaciones); `API.md` verificado contra los handlers (8 discrepancias corregidas); aviso de `comprobantes:set` para roles existentes en `permisos.md` y `empleados-roles.md`; CHANGELOG, ROADMAP (pendientes a FISC-004 y prueba del cliente WSFEv1 en homologación), ESTADO_ACTUAL, TESTING, `caja.md`, `ventas.md`, `analiticas.md` y los README de Specs. **Gate cumplido** para `COMPARTIDA` y `POR_USUARIO` (regla de proceso).

**Verificación final (14/12/2026):** `pnpm test` 5017 verdes (98 salteados: concurrencia sin variable); `npx tsc --noEmit` y `npx eslint src --quiet` limpios; concurrencia PostgreSQL 40/40 fiscal y 58/58 caja; E2E completa 183 pasaron, 1 salteado.

