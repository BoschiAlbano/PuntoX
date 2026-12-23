# SPEC-CAJA-002 — Plan de implementación

> **Estado (11/12/2026):** ✅ **plan APROBADO por Albano el 11/12/2026** con D1 y D3; D2 descartada (sin gate en código: hoy no hay clientes reales y FISC-003 se implementa antes de usar `COMPARTIDA`/`POR_USUARIO` con clientes). Sin `task.md` ni código. Parte del código de SPEC-CAJA-001 tal como quedó integrado en `master` (`4b326c0`, 11/12/2026), no de la spec. Nada de producción: no hay clientes reales; `COMPARTIDA` y `POR_USUARIO` no se usan con clientes hasta implementar SPEC-FISC-003 (regla de proceso, no de código; D2).

**Objetivo:** habilitar `POR_USUARIO` (varias cajas abiertas en una sucursal, una por usuario) sobre el mismo núcleo de CAJA-001, y sumar el monitor de cajas abiertas y los consolidados de sólo lectura por sucursal y por comercio.

**Arquitectura:** ningún servicio nuevo de sesión. Se extienden en el lugar `sesionCaja.ts` (resolver y capacidades), `configuracionModalidad.ts`, `pendientesCaja.ts`, `resumenFinanciero.ts` y las rutas `/api/caja` y `/api/cajas`. El monitor y los consolidados son lecturas nuevas que reutilizan el agregado por `FormaPago.Id` y el snapshot v1.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.4.0 (44 escenarios). Base: [SPEC-CAJA-001](../caja-compartida/spec.md) v2.2.1, [plan](../caja-compartida/plan.md) y [tareas](../caja-compartida/task.md).

## Restricciones globales

- Núcleo transversal: nada depende de `Tenant.Tipo` ni del Portal.
- Sin tablas nuevas, sin segundo ledger, sin `CajaUsuarioService`. Los índices de `Caja` que pide la spec §16 ya existen (`[TenantId, SucursalId, FechaCierre]`, `[TenantId, UsuarioAperturaId, FechaCierre]`): **sin migración**, salvo que T01 encuentre otra cosa.
- `TURNO_UNICO` y `COMPARTIDA` no cambian de comportamiento, salvo D1 (locks).
- Unicidad con locks de Postgres (decisión del 10/12/2026), no con índices.
- La supervisión nunca opera (ventas, gastos, cobros, pagos); sólo consulta y cierra en forma excepcional.
- Consolidados de sólo lectura: sin fondo propio, sin arqueo, sin gastar ni transferir.
- Nada contra producción. La concurrencia real se prueba en la base de prueba (Supabase del deploy de Vercel, confirmada como no productiva el 11/12/2026) con el comercio propio de T18.

## Punto de partida (código de CAJA-001)

| Pieza | Cómo está hoy | Qué cambia |
|---|---|---|
| `configuracionModalidad.ts` | `MODALIDADES_ETAPA_1 = [TURNO_UNICO, COMPARTIDA]`; `POR_USUARIO` da 400 al guardar y `modalidadDisponibleEtapa1()` la marca no disponible. | Las tres modalidades se aceptan y están disponibles; se retiran `MODALIDADES_ETAPA_1`/`modalidadDisponibleEtapa1` y el campo `modalidadCajaPredeterminadaDisponible` queda siempre `true` (o se retira con sus consumidores). |
| `sesionCaja.ts` → `armarSesion()` | Lee hasta 2 cajas abiertas de la sucursal; con 2 aborta (409, invariante de etapa 1). | Con `POR_USUARIO` lee **la caja abierta del usuario** (`UsuarioAperturaId`); la invariante "una por sucursal" sigue para las otras dos modalidades. |
| `sesionCaja.ts` → `calcularCapacidades()` | `POR_USUARIO` = sólo consulta. | `POR_USUARIO`: opera y cierra ordinariamente sólo el titular con `caja:set` vigente; cierre excepcional, supervisión. |
| `resolverSesionCaja()` | Lock exclusivo `caja:{t}:{s}` para todo (escrituras, apertura, cierre). | Según D1. |
| `POST /api/caja` (apertura) | 409 si hay cualquier caja abierta en la sucursal; CAJA-4 por sucursal. | En `POR_USUARIO`, 409 sólo si **el mismo usuario** ya tiene una abierta en esa sucursal. |
| `PATCH /api/caja` (cierre) | Ordinario sobre la caja de la sucursal; excepcional exige `cajaId` = la caja abierta; pendientes bloquean sólo el ordinario (V11). | Ordinario sobre la caja propia; excepcional sobre cualquier caja abierta de la sucursal (validada en servidor); regla de la **última caja operativa** (CAJA2-RN-07). |
| `GET /api/caja?soloAbierta` | Devuelve la caja de la sucursal + `sesion`; crea la notificación "caja abierta por otro usuario" (`route.ts:1120`). | Devuelve la caja propia en `POR_USUARIO`; esa notificación no se crea en `POR_USUARIO` (ahí es normal). |
| `GET /api/caja?resumenDia` | Ya por sucursal y en hora Argentina (T13); **sin consumidores** en la UI desde T16. | Se retira: lo reemplaza el consolidado (escenario 42). |
| `buscarCajaAbierta.ts` | Sin consumidores de producción desde T07–T11. | Se retira con su test (escenario 41). |
| `GET /api/cajas` | Alcance por sucursal y `pagination` (T14). | Filtros de responsable, modalidad, estado, tipo de cierre y usuario de cierre; sin N+1 en `GananciaVentas`. |
| `leerFilasMonetarias()` | Una caja por llamada. | Acepta varias cajas en una sola consulta (monitor y consolidados, sin N+1). |
| Gate de producción | No existe en el código. | Sigue sin existir (D2 descartada): es una regla de proceso. |

## Decisiones para aprobar

### D1 — Locks: ventas en paralelo entre cajeros de una misma sucursal ✅ aprobada (11/12/2026)

Hoy toda escritura toma `caja:{t}:{s}` **exclusivo**. En `POR_USUARIO` eso pone en fila a todos los cajeros de la sucursal: es exactamente el riesgo que midió T18 (una venta retiene el lock ~6 s con la base remota y la segunda espera hasta el `lock_timeout` de 5 s → 409).

**Propuesta:** el lock de la sucursal pasa a tener dos modos, para las tres modalidades:

| Quién | `caja:{t}:{s}` |
|---|---|
| Escrituras financieras y venta diferida (`exigirCajaParaEscritura`, `resolverSesionCaja` de writers) | **compartido** |
| Apertura, cierre, cambio de modalidad, baja/desactivación de sucursal | **exclusivo** |

- Escritura contra cierre: el cierre espera a las escrituras en curso y las nuevas esperan al cierre (escenario 18); el reclamo condicional `FechaCierre IS NULL` sigue como segunda barrera.
- Dos escrituras sobre la misma caja (`COMPARTIDA`, o el mismo usuario en dos pestañas) ya se ordenan por la fila de `Caja` en el `updateMany` del reclamo y por el `contador:` del comprobante.
- Cierre de las dos últimas cajas a la vez (escenario 32): ambos cierres son exclusivos, así que se serializan y el segundo ve que es el último.
- **Efecto en `COMPARTIDA`:** los operadores de la caja compartida tampoco se esperan entre sí, lo que reduce el riesgo de T18. Es un cambio sobre CAJA-001 y se vuelve a probar con su suite de concurrencia.
- El orden global no cambia: `caja-config` → `auth-usuario` → `auth-rol` → `caja:{t}:{s}` → `contador` → filas.

*Alternativa (no recomendada):* lock por caja `caja-sesion:{t}:{cajaId}` además del de sucursal. Agrega un nivel al orden global sin ganar nada sobre la propuesta.

### D2 — Gate de producción en el código ❌ descartada (11/12/2026)

Se propuso una variable de entorno (`CAJA_MODALIDADES_HABILITADAS`) para que el código impida elegir `COMPARTIDA`/`POR_USUARIO` en producción. **Albano la descartó:** hoy no hay clientes reales (todo es desarrollo) y SPEC-FISC-003 se implementa antes de usar esas modalidades con clientes. No se agrega ningún interruptor: las tres modalidades quedan disponibles en el código y el gate fiscal es una regla del proceso, registrada en specs y ROADMAP.

### D3 — Dónde viven el monitor y los consolidados ✅ aprobada (11/12/2026)

**Propuesta:** una página nueva **`/caja/supervision`** con dos pestañas, *Cajas abiertas* y *Consolidados*, visible con `caja_supervision:page` (ADMINISTRADOR y SUPERADMIN siempre). El historial sigue en `/caja/historial` con los filtros nuevos. Sidebar: "Supervisión de caja" pasa a apuntar a esta página (hoy apunta al historial). `CajaActual` no cambia de rol: es siempre "mi caja".

## Contratos técnicos

### Resolver y capacidades (`sesionCaja.ts`)

- `armarSesion()` recibe la modalidad efectiva de la sucursal. Con `POR_USUARIO`: `findFirst({ TenantId, SucursalId, UsuarioAperturaId: usuarioId, FechaCierre: null, UsuarioCierreId: null, EstaEliminado: false })`; si aparecen dos del mismo usuario, 409 sin autocorregir (como hoy).
- Con `TURNO_UNICO`/`COMPARTIDA` sigue la lectura actual (máx. una por sucursal).
- Modalidad efectiva para elegir la estrategia: la de la caja si hay alguna abierta en la sucursal (todas comparten modalidad porque no se puede cambiar con cajas abiertas), si no la efectiva de la sucursal. Sin `findFirst` sin titular en `POR_USUARIO` (escenario 41).
- `calcularCapacidades()`: `POR_USUARIO` → `operar` y `cerrarOrdinariamente` = titular con `operarCaja`; `cerrarExcepcionalmente` = `cierreExcepcional`. Titular revocado: su propia autorización ya da `operarCaja = false`, así que su caja queda sin escrituras ni cierre ordinario, sin tocar las de los demás (CAJA2-D09).
- Nueva lectura `consultarCajaPorId(db, { tenantId, usuarioId, cajaId })` para el supervisor y el cierre excepcional: valida tenant, sucursal autorizada y estado, y arma la sesión de **esa** caja (capacidades de supervisión; nunca `operar` si no es el titular).
- Mensajes del catálogo §7.2 de la spec ("No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.", "No podés operar ni cerrar ordinariamente la caja de otro usuario.", etc.).

### Apertura

- Lock `caja-config` compartido → auth → `caja:{t}:{s}` exclusivo (sin cambios).
- `POR_USUARIO`: si el usuario ya tiene una caja abierta en la sucursal → 409 "Ya tenés una caja abierta en esta sucursal." Otras cajas de otros usuarios no impiden abrir.
- `TURNO_UNICO`/`COMPARTIDA`: igual que hoy (una por sucursal).

### Cierre y última caja operativa

- Ordinario: la caja propia del usuario en la sucursal (en `POR_USUARIO`) o la de la sucursal (otras modalidades). Un `cajaId` ajeno en un cierre ordinario → 403.
- Excepcional: `cajaId` obligatorio; debe ser una caja abierta de esa sucursal y del tenant; exige `cierreExcepcional`.
- `pendientesCaja.ts` suma `contarOtrasCajasOperativas(tx, { tenantId, sucursalId, cajaId })`: cajas abiertas de la sucursal distintas de la que se cierra **cuyo titular sigue habilitado** (lectura sin locks del titular, como `responsableHabilitado`). Las suspendidas no cuentan.
- Regla (CAJA2-RN-07 y V11): con pendientes, el cierre ordinario se permite si quedan otras cajas operativas (se informan en `pendientesInformados`) y se bloquea con 409 `COBROS_PENDIENTES` si es la última; el excepcional siempre los exceptúa (`pendientesExceptuados`). En `TURNO_UNICO`/`COMPARTIDA` nunca hay "otras", así que no cambia nada.
- Todo dentro del lock exclusivo de sucursal: dos cierres simultáneos se serializan (escenario 32); la revocación concurrente queda ordenada por los locks de autorización (escenarios 43 y 44).

### Monitor y consolidados (lectura)

- `GET /api/cajas/abiertas` — cajas abiertas de las sucursales autorizadas (filtro opcional por sucursal y responsable): titular, sucursal, modalidad, apertura, fondo inicial, entradas/salidas de efectivo, efectivo esperado, totales por medio, última actividad y estado `ACTIVA`/`SUSPENDIDA` (titular sin `operarCaja`). Una sola lectura de filas para todas las cajas.
- `GET /api/cajas/consolidado?sucursalId=&desde=&hasta=` — sin `sucursalId`, todas las autorizadas (comercio). Tres bloques separados (CAJA2-RN-09):
  - **A. Cajas abiertas:** suma de la lectura del monitor (fondo, entradas, salidas y efectivo esperado; cuenta corriente aparte como crédito).
  - **B. Flujos del período:** filas monetarias de `Movimiento.Fecha`/`Gasto.Fecha` en el rango de `rangoFechas.ts` (hora Argentina), de cajas abiertas o cerradas de esas sucursales, deduplicadas por `(TenantId, FormaPago.Id)`, sin fondo inicial.
  - **C. Arqueos cerrados del período:** valores guardados de cada cierre (fondo, esperado, contado, diferencia, motivo, tipo), sin recalcular; legacy marcado.
- Permiso: `caja_supervision:page+get` o ADMINISTRADOR/SUPERADMIN; alcance por `UsuarioSucursal` (como `/api/cajas`). Con sólo `caja:get` no se ven cajas ajenas en `POR_USUARIO` (spec §11).
- `resumenFinanciero.ts`: `leerFilasMonetarias()` acepta `cajaIds[]` y un filtro de fechas opcional; `construirAgregado()` no cambia. Sin consultas por fila (riesgo de N+1 de la spec §20).

### Historial (`/api/cajas`)

Filtros nuevos: `responsableId`, `modalidad`, `estado` (`ABIERTA`/`CERRADA`), `tipoCierre`, `usuarioCierreId`. La ganancia por caja (`calcularGananciaVentasCaja` por fila) pasa a una sola consulta agrupada o se quita de la lista; T01 mide y elige.

### Retiros (escenarios 41 y 42)

- `GET /api/caja?resumenDia`: se retira después de confirmar con `rg` que no hay consumidores (T16 ya los quitó del cliente).
- `src/lib/caja/buscarCajaAbierta.ts` y su test: se retiran (sin consumidores desde T07–T11); se ajusta `lock.test.ts` si lo nombra.

## UI

- **Configuración › Caja** y **Sucursal**: tercera opción "Caja por usuario" con su explicación.
- **Caja actual**: en `POR_USUARIO` muestra siempre la caja propia; "Abrir mi caja" aunque otros tengan la suya abierta; el chip de modalidad dice "Caja por usuario". `EstadoSesionCaja` ya contempla la modalidad.
- **Supervisión (`/caja/supervision`)**: pestaña *Cajas abiertas* (tabla con `GenericTable`, tarjetas en móvil, "Ver" abre el detalle en solo lectura y "Cierre excepcional" reutiliza `ModalCerrarCaja`) y pestaña *Consolidados* (los tres bloques con su rótulo y el selector de sucursal/período).
- **Historial**: filtros nuevos en `Cajas.tsx`.
- Modales con `placement="center"`, `backdrop="opaque"` y `motionProps`; DESIGN.md.

## Bloques de trabajo (borrador para el `task.md`)

| # | Tarea | Depende de |
|---|---|---|
| T01 | Caracterización: tests de lo que hoy hace `POR_USUARIO` (rechazos), medición del costo de los locks y de `GananciaVentas` en el historial, inventario de consumidores de `resumenDia` y `buscarCajaAbierta`. | — |
| T02 | Habilitar `POR_USUARIO` en `configuracionModalidad.ts`, `/api/configuracion` y `/api/sucursales` (retirar la restricción de etapa 1). | T01 |
| T03 | Locks D1: modo compartido para escrituras; tests de que apertura/cierre siguen exclusivos. | T01 |
| T04 | Resolver y capacidades `POR_USUARIO` en `sesionCaja.ts` + `consultarCajaPorId`. | T02, T03 |
| T05 | Apertura `POR_USUARIO` y `GET ?soloAbierta` (caja propia, sin notificación cruzada). | T04 |
| T06 | Writers: verificación de que todos resuelven la caja propia (ventas, cobros, CtaCte, compras, pago a proveedor, gastos, NC/ND) con tests por modalidad; sin cambios de código si T04 alcanza. | T04 |
| T07 | Cierre: caja propia/`cajaId` excepcional, última caja operativa, `pendientesInformados`. | T04 |
| T08 | Lectura multi-caja en `resumenFinanciero.ts` + `GET /api/cajas/abiertas` + `GET /api/cajas/consolidado`. | T04 |
| T09 | Historial: filtros nuevos y ganancia sin N+1. | T01 |
| T10 | Retiros: `resumenDia` y `buscarCajaAbierta`. | T08 |
| T11 | UI de configuración y sucursal (tercera opción). | T02 |
| T12 | UI de caja actual en `POR_USUARIO`. | T05, T07 |
| T13 | UI `/caja/supervision` (monitor + consolidados) y Sidebar. | T08 |
| T14 | UI de filtros del historial. | T09 |
| T15 | Concurrencia en PostgreSQL (escenarios 3–6, 18, 24, 32, 43, 44 y la regresión de CAJA-001 con D1). | T03–T08 |
| T16 | E2E: fase 7 con dos cajeros, monitor y consolidado; después la suite completa. | todas |
| T17 | Documentación: specs, API, módulo de caja, ROADMAP y CHANGELOG. | T16 |

Paralelismo: T02 y T03 en paralelo; después T05/T06/T07/T08/T09 con archivos asignados sin solaparse (la ruta `/api/caja` es de T05 y T07 en serie); las UI (T11–T14) en paralelo entre sí.

## Criterios y estrategia de pruebas

- Unitarios por cada pieza (`sesionCaja`, `configuracionModalidad`, `pendientesCaja`, `resumenFinanciero`), parametrizados por las tres modalidades sin duplicar suites.
- API con `getAuthContext` y Prisma mockeados y el `handleError` real: escenarios 1–31, 33–42.
- PostgreSQL real (T15, `CAJA_DB_TESTS=1`): escenarios 3–6, 18, 24, 32, 43 y 44, y volver a correr los 32 de CAJA-001 con el cambio de locks.
- E2E: fase 7 ampliada (dos cajeros) y la suite completa al cerrar (decisión del 07/12/2026).
- Cierre: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`.

## Gate de producción

`POR_USUARIO` (y `COMPARTIDA`) no se usan con clientes reales hasta tener CAJA-002 implementada y validada, sus pruebas PostgreSQL superadas y SPEC-FISC-003 implementada y aprobada con pruebas reales. Es una regla de proceso: el código no la impone (D2 descartada); hoy no hay clientes reales.

## Riesgos y controles

1. **D1 cambia la concurrencia de CAJA-001:** se vuelve a correr su suite PostgreSQL completa; si algún escenario cambia de resultado, se frena y se revisa antes de seguir.
2. **Sin gate en código (D2 descartada):** si algún día hay clientes reales antes de FISC-003, cualquiera podría elegir estas modalidades; se revisa en ese momento.
3. **Consolidados lentos con mucha historia:** una consulta por bloque, con los índices existentes; T01 mide con el comercio de prueba.
4. **Titulares suspendidos en el monitor:** se calcula el estado de cada titular sin locks (como `responsableHabilitado`); es informativo, cada escritura vuelve a validar con locks.
5. **Rendiciones de calle y Portal (`CAJA-7`):** fuera de alcance; consumen el mismo resolver sin reglas nuevas.
