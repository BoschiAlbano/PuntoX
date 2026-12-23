# SPEC-FISC-003 — Plan de implementación

> **Estado (11/12/2026):** ✅ **plan APROBADO por Albano el 11/12/2026** con D1 opción A (lotes por tramos con `after()`) y D2 como se propone. Implementada y cerrada el 14/12/2026 (ver `task.md`). Parte del código de `master` en `a38cc33` (CAJA-001 y CAJA-002 integradas). No hay clientes reales: todo corre en DEV y en la base de prueba. Con FISC-003 cerrada se cumple el gate para usar `COMPARTIDA` y `POR_USUARIO` con clientes (regla de proceso).

**Objetivo:** que nunca dos comprobantes pidan o consoliden el mismo número en una serie fiscal real `(CUIT, entorno, PV, tipo)`, aunque emitan varias cajas a la vez. Se conserva toda la evidencia: ningún intento se borra y ningún rechazo se inventa. Una falla de ARCA no toca la venta, la caja ni el stock.

**Arquitectura:** coordinador persistente por serie en PostgreSQL (`SerieFiscal`) con lease, *fencing token* y reserva durable, en transacciones cortas y nunca abierto durante la llamada a ARCA. `autorizarComprobante()` se reescribe en el lugar por fases (§9.1 de la spec) sobre ese coordinador. Cada solicitud, verificación, recuperación o resolución queda como `IntentoFacturaElectronica` con eventos append-only. Las operaciones masivas pasan a ser lotes (`LoteAutorizacionFiscal`). Permisos nuevos `comprobantes`, `facturacion` y `facturacion_supervision`.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL (Supabase con pooler transaccional), Zod, TanStack Query, HeroUI, Vitest y Playwright. ARCA vía `@arcasdk/core` 1.3.1.

**Spec:** [spec.md](spec.md) v1.3.0 (12 escenarios Gherkin + matriz de estados §8 + permisos §7). Relevamiento del código: commit `a38cc33` (las líneas que cita la spec son de otro commit; las de este plan están verificadas).

## Restricciones globales

- Núcleo transversal: nada depende de `Tenant.Tipo` ni del Portal.
- **Nunca** transacción ni lock abierto durante `FECAESolicitar`/`FECompConsultar`/`FECompUltimoAutorizado`. Sólo locks de transacción (`pg_advisory_xact_lock` o `SELECT … FOR UPDATE`) en TX cortas; nada de locks de sesión (pooler).
- Nada se borra: ni `FacturaElectronica` ajena (`feConflicto`), ni intentos, ni la FE propia no autorizada.
- Independencia financiera: la autorización sigue siendo post-commit; ninguna rama fiscal escribe en `Caja`, `FormaPago`, stock ni cuenta corriente.
- Sin crons por minuto ni colas externas (ver D1). Sin CAEA ni contingencia offline. Sin listado `/comprobantes` (es FISC-004) ni políticas de delegación (FISC-005).
- Preservación histórica (FIS-D12): no se infiere CUIT ni entorno de la configuración actual para filas viejas.
- La migración se aplica en la base de prueba sólo con autorización explícita de Albano en el momento (T03).
- Concurrencia real: PostgreSQL de prueba con un comercio propio de los tests y **ARCA simulado** (mock controlado de WSFEv1); nunca ARCA real en tests.

## Punto de partida (código en `a38cc33`)

| Pieza | Cómo está hoy | Qué cambia |
|---|---|---|
| `facturacion.service.ts` → `autorizarComprobante()` (200-601) | Secuencial, sin TX ni lock. Lee `FECompUltimoAutorizado`, calcula `ultimo + 1`, **borra la FE propia no autorizada** (428-441) y **la FE ajena en conflicto** (`feConflicto`, 444-461, antes de validar), crea la FE `PENDIENTE` y llama `FECAESolicitar`. | Se reescribe por fases (§9.1): prevalidación → lease/fence → número + snapshot + reserva (TX 3B) → SOAP fuera de TX → consolidación fenced. Sin borrados. |
| Recuperación de `PENDIENTE` (359-426) | Compara sólo `ImpTotal`, `DocTipo`, `DocNro` y CAE; si no coincide, borra y reemite. Con `ultimo < CbteNumero` también reemite. | Matching completo de §9.2 (rango `CbteDesde/Hasta`, importes, IVA, tributos, fechas, asociados) con casos A–D. Inexistencia **no** libera la reserva. |
| Clasificación de respuestas (`arca.service.ts:310-313`) | Respuesta sin CAE (incluso vacía) = `R` = `RECHAZADO`. Excepción = queda `PENDIENTE`. | `RECHAZO_ARCA_CONFIRMADO` sólo con `Resultado = "R"` explícito; respuesta vacía o ambigua = `RESULTADO_INCIERTO`. |
| Timeouts ARCA | No hay: el SDK usa `fetch` sin `AbortSignal`. | Timeout explícito por llamada (T04 confirma cómo pasarlo al SDK). |
| `FacturaElectronica` (`schema.prisma:1491-1564`) | Sin CUIT ni entorno; `Estado` texto libre; `@@unique([TenantId, PuntoVenta, CbteTipo, CbteNumero])`. | Suma identidad congelada y subestado técnico; la unicidad real pasa a índices parciales (ver Modelo). |
| Coordinador, intentos y lotes | No existen. | `SerieFiscal`, `IntentoFacturaElectronica`, `EventoIntentoFiscal`, `LoteAutorizacionFiscal` + ítems. |
| `bulk-reprocesar` | Sin validar sucursal, sin orden, fecha UTC 00:00 (26-29), escribe `Fecha`/`Tipo` antes de ARCA sin TX, borra FE fallidas (230-245) y **crea `RECHAZADO` sintético `DocTipo 99`** con `Configuracion.PuntoVenta` (260-331). Permiso `ventas:set`. | Pasa a lote; valida sucursal por ítem; excluye estados no elegibles; orden `CbteFch, Fecha, Id`; mediodía ART; sin sintéticos ni borrados. Permiso `comprobantes:set`. |
| Reprocesar individual | `ventas:set`; no valida acceso a `comprobante.SucursalId`. | `comprobantes:set` + acceso a la sucursal del comprobante. |
| `GET/PATCH /api/comprobantes` | Sólo `TenantId`. PATCH edita fecha/tipo de un `RECHAZADO` y deja `CbteNumero`/`DocNro`. | Valida sucursal; PATCH sólo en `RECHAZO_ARCA_CONFIRMADO`, `ERROR_PREVALIDACION` o `NO_SOLICITADA`; limpia la FE y el intento viejo queda en el historial. |
| `GET /api/dashboard/arca` | Sin permiso. | `facturacion:get` (o `comprobantes:get`), con los estados nuevos. |
| Consumidores (`crearVenta`, cobros, NC, ND) | Atrapan excepciones de forma distinta: cobros devuelve "RECHAZADO" engañoso; NC/ND devuelven `arcaStatus: null`. | Todos devuelven el estado visible real (`Sí`, `Por verificar`, `Rechazada`, `No` con detalle…). |
| `CajaActual.tsx` | Sin chequeo de permisos; botón "Emitir" oculto en `PENDIENTE`; estados binarios. | 8 estados visibles; acciones por estado y permiso (Autorizar, Verificar, Recuperar). |
| Permisos | No existen `comprobantes`, `facturacion`, `facturacion_supervision`. | Se agregan a `PERMISSION_DEFINITIONS` con la matriz §7; ADMINISTRADOR y SUPERADMIN todo; roles existentes no reciben `:set` nuevos. |

## Decisiones para aprobar

### D1 — Cómo se procesa un lote sin depender del navegador ✅ aprobada opción A (11/12/2026)

La spec pide que un lote masivo (por ejemplo, "Emitir Facturas Electrónicas" de varias ventas) siga aunque se cierre la pestaña, sin imponer crons ni colas. Hoy el proyecto sólo tiene crons diarios (`vercel.json`), así que un cron por minuto no es una opción segura.

- **Opción A (recomendada): procesar en tramos con `after()` de Next.** La request que crea el lote responde enseguida con el lote `Pendiente`, y con `after()` procesa ítems en orden hasta un tope de tiempo (holgado respecto del `maxDuration` de la función). Si quedan ítems, el mismo proceso dispara el siguiente tramo con una llamada interna firmada (`CRON_SECRET`). Cada tramo toma un lease del lote, así que nunca hay dos procesándolo. Si un tramo muere, el lote queda con lease vencido y lo retoma la siguiente consulta de su estado (o el cron diario como red de seguridad).
- **Opción B: el lote se procesa sólo mientras alguien consulta su estado.** Más simple, pero si nadie mira, el lote queda frenado hasta que alguien abra la pantalla.

### D2 — Qué parte de la interfaz entra en FISC-003 ✅ aprobada (11/12/2026)

FISC-004 es el listado general `/comprobantes` y la vista de actividad fiscal. FISC-003 necesita igual mostrar los estados y dar las acciones donde hoy se factura.

- **Propuesta:** FISC-003 incluye (1) `CajaActual` con los 8 estados y las acciones por permiso (Autorizar, Verificar en ARCA, Recuperar), (2) en el detalle del comprobante, la sección "Historial fiscal" con los intentos y la acción "Resolver inconsistencia" para supervisión, y (3) el progreso del lote en el modal masivo de `CajaActual`. El listado `/comprobantes`, filtros y la vista "Actividad fiscal" quedan para FISC-004.

### Decisiones técnicas del líder (informativas)

- **Timeouts:** 25 s por llamada SOAP y lease de 60 s (renovable antes del envío). Un timeout siempre deja `RESULTADO_INCIERTO`, nunca rechazo.
- **Históricos `PENDIENTE` con número** (sin CUIT ni entorno guardados): se clasifican `RESULTADO_INCIERTO` sin inventar identidad. Protegen la serie por `(TenantId, PV, tipo, número)`: ninguna emisión nueva asigna ese número en ese comercio hasta verificarlos. "Recuperar" sobre ellos usa la configuración vigente sólo como consulta y exige coincidencia completa; si no alcanza, quedan para supervisión.
- **Consecuencia de FIS-D09 a tener presente:** la emisión automática al vender sigue con `ventas:set`/`caja:set`, pero **reprocesar, autorizar pendientes y Recuperar** pasan a pedir `comprobantes:set`. Los roles actuales no lo reciben solos: el administrador tiene que dárselo a quien corresponda.

### Decisiones confirmadas durante la implementación (13/12/2026, Albano)

- **Históricos `PENDIENTE` con número sin intento** (reemplaza lo dicho arriba sobre "Recuperar" con la configuración vigente): Verificar y Recuperar responden 409 y no consultan ARCA con la configuración actual; siguen protegiendo la serie. Hoy hay 0 casos en la base de prueba.
- **Registro de las acciones Recuperar y Resolver:** sus intentos (`RECUPERACION`, `RESOLUCION_SUPERVISADA`) se guardan con `EstadoIntento = ERROR_PREVALIDACION`, el único estado fuera del índice `dueno_vivo`; sin migración nueva. Rutas y UI se guían por `TipoAccion` y no los muestran como errores de prevalidación.
- **Comprobante sin `FacturaElectronica`:** el PATCH de `/api/comprobantes` sigue respondiendo 400.

## Modelo de datos (T03, una migración)

- **`SerieFiscal`**: `Id`, `CuitEmisor`, `EntornoProduccion`, `PuntoVenta`, `CbteTipo` (único compuesto, **sin `TenantId`**), `LeaseOwner` (uuid del intento o del proceso), `FenceToken BigInt`, `LeaseExpiraEn`, `ReservaActivaIntentoId`, `UltimoCbteAutorizado`, `UltimaFechaCbte`, fechas.
- **`IntentoFacturaElectronica`**: `Id`, `IntentoId` (uuid), `TenantId`, `ComprobanteId`, `FacturaElectronicaId?`, `SerieFiscalId?`, `IntentoNumero`, `TipoAccion` (`SOLICITUD_INICIAL` | `NUEVO_INTENTO` | `VERIFICACION` | `RECUPERACION` | `REPROCESO` | `RESOLUCION_SUPERVISADA`), `EstadoIntento`, `FenceTokenUsado`, identidad congelada (`CuitEmisor`, `EntornoProduccion`, `PuntoVenta`, `CbteTipo`, `CbteNumero`, `CbteFch`), `PayloadNormalizado Json` (sin secretos), `Resultado`, `CodigosError`, `Mensaje`, `Evidencia Json?`, `Motivo?`, `UsuarioId?`, `ProcesoOrigen`, `LoteId?`, `CreatedAt`. **Índice único parcial** (SQL en la migración) sobre `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo, CbteNumero)` cuando `EstadoIntento IN ('SOLICITANDO','RESULTADO_INCIERTO','AUTORIZADO','INCONSISTENTE')`: la base misma impide dos dueños vivos de un número.
- **`EventoIntentoFiscal`** (append-only): respuestas tardías, verificaciones y observaciones, vinculadas al intento, con token usado, resultado y huella sanitizada.
- **`LoteAutorizacionFiscal`** + **`LoteAutorizacionFiscalItem`**: según §10.1, más `LeaseOwner`/`LeaseExpiraEn` del lote (D1).
- **`FacturaElectronica`**: suma `CuitEmisor?`, `EntornoProduccion?`, `CbteFch?`, `EstadoTecnico` (subestado de §8.1), `IntentoVigenteId?`, `FechaAutorizacionArca?`; `CbteNumero` pasa a opcional (un rechazo confirmado libera el número y el dato queda en el intento). El `@@unique([TenantId, PuntoVenta, CbteTipo, CbteNumero])` se reemplaza por índices parciales: autorizadas con identidad → únicas por `(CUIT, entorno, PV, tipo, número)`; históricas sin identidad → únicas por `(TenantId, PV, tipo, número)` cuando `Estado = 'AUTORIZADO'`. `Estado` (`PENDIENTE | RECHAZADO | AUTORIZADO`) se conserva por compatibilidad (F3-D07).
- **Backfill** (en la misma migración, idempotente): clasifica cada FE según §11 en `EstadoTecnico`; no crea intentos inventados ni completa CUIT/entorno de filas viejas. Antes de aplicarla, un preflight de sólo lectura cuenta cada clase en la base de prueba.

## Contratos técnicos

### Coordinador (`src/lib/facturacion/serieFiscal.ts`, nuevo)

- `adquirirLease(db, serie, owner)`: TX corta, `SELECT … FOR UPDATE` de la fila (la crea si falta), barrera de reserva activa y lease vigente (409 reintentable), reclamo condicional `FenceToken = FenceToken + 1`. Devuelve `{ serieId, fence }`.
- `reservarNumero(db, { serieId, owner, fence, intento })`: TX 3B fenced (`WHERE LeaseOwner = :owner AND FenceToken = :fence AND LeaseExpiraEn > now()`); verifica que el número no tenga dueño vivo (también históricos del mismo comercio); crea el intento `SOLICITANDO` con payload congelado y fija `ReservaActivaIntentoId`. 0 filas = abortar sin llamar a ARCA.
- `consolidar(db, { serieId, owner, fence, intento, resultado })`: TX 4 fenced. `A` → autorizado, libera lease y reserva, recalcula `DatosImpresion`. `R` explícito → rechazo confirmado, libera ambos. Incierto → libera lease y **conserva la reserva**. Fence vencido → sólo registra `EventoIntentoFiscal` (respuesta tardía), sin tocar serie ni FE.
- Todo con `configurarTimeoutLocks`; errores de concurrencia salen 409 por `handleError` (ya mapea 55P03/40P01/40001 y, desde CAJA-002, el lock_timeout del ORM).

### Autorización (`facturacion.service.ts`)

- `autorizarComprobante()` conserva su firma y su resultado para no romper consumidores, pero devuelve además `estadoVisible` y `intentoId`. Fase 1 valida permiso/sucursal en la ruta y precondiciones locales (si fallan: `ERROR_PREVALIDACION`, sin número ni reserva). Si el comprobante tiene un incierto con número, deriva a recuperación y **nunca** pide número nuevo.
- `verificarEnArca(comprobanteId)`: sólo lectura, identidad congelada, `FECompConsultar`; no escribe nada salvo un `EventoIntentoFiscal` de verificación (no cuenta como intento de emisión).
- `recuperarAutorizacion(comprobanteId, usuario)`: con lease; matching completo y canónico (§9.2, manual WSFEv1 v4.8); casos A (consolida), B (`INCONSISTENTE`), C y D (sigue `RESULTADO_INCIERTO` con reserva).
- `resolverInconsistencia(comprobanteId, { motivo, accion }, usuario)`: `facturacion_supervision:set`; sólo acciones con evidencia verificable; prohibido CAE manual, vincular CAE ajeno, alterar importes o liberar reservas sin sustento. Lo irresoluble queda bloqueado con exportación sanitizada para soporte.

### Rutas

| Ruta | Permiso | Cambio |
|---|---|---|
| `POST /api/facturacion/electronica/[id]/reprocesar` | `comprobantes:set` + sucursal del comprobante | Usa el flujo nuevo; idempotente si ya está autorizado. |
| `POST /api/facturacion/electronica/[id]/verificar` (nueva) | `comprobantes:get` + sucursal | Solo lectura. |
| `POST /api/facturacion/electronica/[id]/recuperar` (nueva) | `comprobantes:set` + sucursal | Recuperación segura. |
| `POST /api/facturacion/electronica/[id]/resolver` (nueva) | `facturacion_supervision:set` + sucursal | Motivo obligatorio. |
| `GET /api/facturacion/electronica/[id]/intentos` (nueva) | `comprobantes:get` + sucursal | Historial fiscal sin secretos. |
| `POST /api/facturacion/electronica/bulk-reprocesar` | `comprobantes:set` | Crea un lote (D1) y devuelve su id. |
| `GET /api/facturacion/lotes/[id]` (nueva) | `comprobantes:get` | Progreso y detalle por ítem; retoma un lote frenado (D1). |
| `GET/PATCH /api/comprobantes` | `ventas:get`/`comprobantes:set` + sucursal | PATCH según §9.3. |
| `GET /api/dashboard/arca` | `facturacion:get` o `comprobantes:get` | Permiso y estados nuevos. |

## UI (según D2)

- `CajaActual.tsx`: chip por estado visible (8, con los tonos de §8.1); acciones según estado y permiso; el masivo crea un lote y muestra su progreso; sin acciones sobre `Procesando`, `Por verificar` (salvo Verificar/Recuperar), `Inconsistente` ni `No aplica`.
- Detalle del comprobante: sección "Historial fiscal" (intentos y eventos) y, para supervisión, "Resolver inconsistencia" con motivo.
- `RolForm.tsx`: los tres módulos nuevos con su ayuda.
- Mensajes de los consumidores (venta, cobro, NC, ND) con el estado real.

## Bloques de trabajo (borrador para el `task.md`)

1. **T01 Caracterización:** tests que fijan el comportamiento actual (borrado de `feConflicto`, borrado de la FE propia, respuesta vacía = R, sintético `DocTipo 99`, fecha UTC del bulk, rutas sin sucursal); confirmar cómo pasar timeout al SDK; preflight de sólo lectura de las FE de la base de prueba por clase §11.
2. **T02 Permisos:** módulos nuevos, `permisos-rutas.test.ts`, `RolForm`, ADMIN/SUPERADMIN.
3. **T03 Esquema y migración** (con autorización de Albano para aplicarla): modelos, índices parciales, backfill.
4. **T04 ARCA:** timeouts y clasificación estricta de respuestas en `arca.service.ts`.
5. **T05 Coordinador** `serieFiscal.ts` + tests unitarios.
6. **T06 `autorizarComprobante()` por fases** (sin borrados) + tests.
7. **T07 Verificar, Recuperar y Resolver** (servicio) + matching canónico + tests.
8. **T08 Rutas individuales** (reprocesar, verificar, recuperar, resolver, intentos) con sucursal y permisos.
9. **T09 Lotes** (`bulk-reprocesar` → lote, procesamiento según D1, `GET` de progreso).
10. **T10 `GET/PATCH /api/comprobantes` y dashboard ARCA.**
11. **T11 Consumidores** (`crearVenta`, cobros, NC, ND): estado visible real.
12. **T12 UI `CajaActual`** (estados, acciones, lote).
13. **T13 UI detalle:** historial fiscal y resolución supervisada.
14. **T14 Concurrencia PostgreSQL** con ARCA simulado: los 12 escenarios de §12 más dos emisiones concurrentes en la misma serie desde dos cajas.
15. **T15 E2E** (fases afectadas + suite completa).
16. **T16 Documentación y cierre** (módulo `facturacion-afip.md`, API, ROADMAP, CHANGELOG, gate cumplido).

Orden: T01 → T02 ∥ T04 → T03 → T05 → T06 → T07 → T08 ∥ T10 ∥ T11 → T09 → T12 ∥ T13 → T14 → T15 → T16.

## Criterios y estrategia de pruebas

- Unitarios por fase con Prisma mockeado y el `handleError` real; cada regla de §8 y §9 con su test.
- PostgreSQL real (base de prueba, comercio propio "FISC-003 concurrencia", salteado sin `FISC_DB_TESTS=1`) con un mock de WSFEv1 controlable: demoras, timeouts, respuestas tardías, `FECompConsultar` con payload igual, distinto o inexistente.
- E2E: el comercio E2E no usa ARCA (`07-ventas.spec.ts:4`); se agregan comprobaciones de estados y permisos en las fases de caja y ventas sin ARCA real, y la suite completa al cerrar.
- Siempre: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`.

## Gate de producción

Al cerrar FISC-003 (tests de PostgreSQL de §12 en verde y la generación sintética retirada) queda cumplido el gate: `COMPARTIDA` y `POR_USUARIO` pueden usarse con clientes. Se registra en ROADMAP, CHANGELOG y los README de specs.

## Riesgos y controles

| Riesgo | Control |
|---|---|
| Un incierto bloquea la serie hasta verificarse y frena la facturación de esa caja. | Mensaje claro ("Serie aguardando verificación"), acción Verificar/Recuperar a mano y la venta sigue sin factura (independencia financiera). |
| El SDK no acepta timeout. | T01 lo confirma; si no, se envuelve la llamada y el resultado vencido se trata como incierto. |
| Índices parciales fuera de Prisma. | Se crean con SQL en la migración y se documentan; tests de PostgreSQL los ejercitan. |
| Latencia de la base remota (≈125–260 ms por consulta) alarga las TX cortas. | TX mínimas, `lock_timeout` de 5 s y medición en T14. |
| Roles actuales pierden reprocesar al pasar a `comprobantes:set`. | Avisarlo en el CHANGELOG y en la ayuda de `RolForm`; ADMIN conserva todo. |
