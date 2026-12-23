# SPEC-CAJA-002 — Caracterización y mediciones (T01)

Fecha: 11/12/2026 · Base: código de CAJA-001 integrado en `master` (`4b326c0`). Sólo lectura y tests; no cambia producción.
Los tests "cambia en CAJA-002" fijan el comportamiento de hoy; el que lo cambie (T02–T10) los reescribe a propósito.

## 1. Tests de caracterización agregados (28)

| Archivo | Tests nuevos | Qué fijan |
|---|---|---|
| `src/lib/caja/sesionCaja.test.ts` | 9 | Titular y supervisor de una caja `POR_USUARIO` sólo consultan (`calcularCapacidades` pura y vía `resolverSesionCaja`); `exigirCajaParaEscritura` 409 "La modalidad de esta caja todavía no está disponible" con `details.modalidad`; dos cajas abiertas (de usuarios distintos) → 409 en `resolverSesionCaja` y en `consultarSesionCaja`, y la lectura no filtra por `UsuarioAperturaId`; `exigirCajaParaEscritura` toma `caja:{t}:{s}` **exclusivo** (un `bloquearClave`, cero `bloquearClaveCompartida`); la firma no tiene parámetro de modo; dos operadores de `COMPARTIDA` toman el mismo lock exclusivo. |
| `src/lib/caja/configuracionModalidad.test.ts` | 7 | `MODALIDADES_ETAPA_1` = `[TURNO_UNICO, COMPARTIDA]`; `modalidadDisponibleEtapa1` = `true, true, false`; el mensaje del schema sólo menciona dos modalidades; `POR_USUARIO` da 400 antes de mirar cajas abiertas (no llega al 409) y aunque ya sea la vigente; salir de un `POR_USUARIO` guardado sí se puede; una sucursal que hereda `POR_USUARIO` queda `disponibleEnEtapa1: false`. |
| `src/app/api/caja/route.test.ts` | 8 | Apertura: `POR_USUARIO` efectivo con la caja de otro usuario → 409 por modalidad (sin alta ni aviso); cualquier caja abierta de la sucursal impide abrir en `TURNO_UNICO`/`COMPARTIDA` sin mirar el titular; la apertura y el cierre llaman `resolverSesionCaja(tx, params)` sin modo y la ruta no toma locks propios de `caja:`. Cierre: excepcional con `cajaId` distinto de la caja abierta de la sucursal → 409 sin buscar otra caja; excepcional de una caja `POR_USUARIO` → 409 "modalidad no disponible". `soloAbierta`: caja `POR_USUARIO` ajena se devuelve con capacidades de sólo consulta y sin la notificación. `resumenDia=true` hoy responde 200. |
| `src/app/api/cajas/route.test.ts` | 4 | `GananciaVentas` = una llamada a `calcularGananciaVentasCaja` por fila (10 filas → 10 llamadas, con el `Id` de cada caja); `count` + `findMany` con el mismo `where`, `skip`/`take`; no existen los filtros `responsableId`/`modalidad`/`tipoCierre`/`usuarioCierreId` (se ignoran); `estado` es minúscula y `ABIERTA` no filtra. |

**Ya cubierto, no duplicado** (cada uno cambia en la tarea indicada):

- `POR_USUARIO` rechazado al guardar con 400 (T02): `configuracionModalidad.test.ts` ("rechaza POR_USUARIO con 400 sin tocar locks ni base", "POR_USUARIO: el mensaje es claro..."), `api/configuracion/route.test.ts:261`, `api/sucursales/route.test.ts:264` y `:484`, `api/sucursales/[id]/route.test.ts:340`.
- Caja `POR_USUARIO` sólo consultable (T04): `sesionCaja.test.ts` ("POR_USUARIO guardado: solo se puede consultar", "modalidad POR_USUARIO guardada: 409 (no disponible)").
- Dos cajas abiertas → 409 (T04): `sesionCaja.test.ts` "más de una caja abierta en la sucursal: 409 sin autocorregir".
- Apertura con otra caja abierta en la sucursal → 409 (T05): `api/caja/route.test.ts` "TURNO_UNICO con caja abierta por otro: 409…", "COMPARTIDA con caja abierta por otro: 409…", "modalidad efectiva POR_USUARIO: 409 claro".
- Cierre excepcional sólo con `cajaId` = la caja abierta (T07): `api/caja/route.test.ts` "excepcional con un cajaId que no es la caja abierta de la sucursal: 409"; ordinario sobre `POR_USUARIO` → 409 ("modalidad no disponible en la etapa 1").
- Notificación sólo en `TURNO_UNICO` (T05): "TURNO_UNICO abierta por OTRO usuario… aviso WARNING" y "COMPARTIDA abierta por otro: sin aviso".
- `resumenDia` (T10): bloque `GET /api/caja?resumenDia=true` (todo el bloque se borra o se reescribe en T10).

## 2. Consumidores reales (`rg` en `src/` y `e2e/`)

| Símbolo | Consumidores de producción | Tests | Conclusión para la spec |
|---|---|---|---|
| `GET /api/caja?resumenDia` | **Ninguno** en `src/` ni en `e2e/`. Sólo la rama de la ruta (`src/app/api/caja/route.ts:195` lee el parámetro, `:678` abre la rama, `:804` arma la respuesta) y la fila de `docs/API.md:89` ("La pantalla actual no lo consume"). Los otros "resumenDiario" son otra cosa (notificaciones y cron). Los E2E sólo llaman a `GET /api/caja?soloAbierta=true` (`e2e/journey/08-compras.spec.ts:72`, `12-viaje-completo.spec.ts:150`). | `api/caja/route.test.ts` (bloque `resumenDia=true`, ~48 referencias). | T10 puede retirarlo sin tocar UI ni E2E; actualizar `docs/API.md:89`. |
| `buscarCajaAbierta` | **Ninguno**. Sólo la definición `src/lib/caja/buscarCajaAbierta.ts:50`. | `buscarCajaAbierta.test.ts`; `api/comprobantes/nota-debito` y `nota-credito` lo mencionan sólo en un comentario y en el nombre de un test ("ya no usa buscarCajaAbierta", `nota-debito/route.test.ts:276`). | T10 borra archivo y test; `lock.test.ts` no lo nombra (su lista de llamadores es de `bloquearClave`). Docs: `docs/ROADMAP.md:54` lo tiene como retoque pendiente; las specs viejas y `docs/CHANGELOG.md:27` son historia (no tocar). |
| `modalidadCajaPredeterminadaDisponible` | Producción: `GET`/`PUT /api/configuracion` lo calculan (`route.ts:234` y `:555`, vía `modalidadDisponibleEtapa1`); `src/hooks/useConfiguracion.ts:76` lo tipa; `ConfiguracionCaja.tsx:134` lo usa para `modalidadNoDisponible` y `:141` lo saca del PUT. | `ConfiguracionCaja.test.tsx` (3), `api/configuracion/route.test.ts` (5). | **No se puede retirar solo en T02**: tiene consumidor en UI (T11). Opción para T02: dejarlo siempre `true` (contrato estable) y que T11 retire el estado `modalidadNoDisponible`; retirarlo del DTO es un cambio de contrato con la UI. |
| `MODALIDADES_ETAPA_1` | Sólo se usa dentro de `configuracionModalidad.ts:38` (en `modalidadDisponibleEtapa1`). | Ninguno directo (ahora uno nuevo, de caracterización). | T04 lo borra junto con `modalidadDisponibleEtapa1`. |
| `modalidadDisponibleEtapa1` | `sesionCaja.ts:186` (capacidades) y `:238` (`modalidadDisponible`); `configuracionModalidad.ts:67` y `:149`; `api/configuracion/route.ts:234`, `:555`; `api/sucursales/route.ts:167`; `api/sucursales/[id]/route.ts:195`. | `configuracionModalidad.test.ts`. | T02 (rutas y config) y T04 (`sesionCaja.ts`) la retiran; mientras tanto devolver `true` para las tres cubre a todos los consumidores. |
| `disponibleEnEtapa1` (campo de `ModalidadSucursal`) | `configuracionModalidad.ts:50`/`:67`; `api/caja/route.ts:1051` (apertura: 409 si es `false`). Las respuestas de sucursal **no** lo devuelven (`camposModalidad` sólo expone propia/efectiva/heredada). | `configuracionModalidad.test.ts`, `api/caja/route.test.ts` (helper `modalidadDe`, línea ~222). | T02/T05: el campo y el 409 de apertura salen juntos. |
| `modalidadDisponible` (campo de `SesionCaja`) | `sesionCaja.ts:238`/`:339` (`exigirCajaParaEscritura`); `api/caja/route.ts:1306` (cierre: 409). Los DTO de `soloAbierta` **no** lo exponen. | `sesionCaja.test.ts`, `api/caja/route.test.ts`. | T04 lo retira con los dos 409. |

También quedan textos "etapa 1" a limpiar (T02/T11): `sucursales/route.ts:165-169`, `sucursales/[id]/route.ts:190-199`, `configuracion/route.ts:67`, `useConfiguracion.ts:10` y `:75`, y el mensaje del schema `modalidadCajaSchema` ("usá TURNO_UNICO o COMPARTIDA").

## 3. Índices de `Caja` (conclusión: **sin migración**)

`prisma/schema.prisma` (`model Caja`, líneas 385–391), creados por `20261210120000_caja_nucleo_transversal`:

```
@@index([TenantId])
@@index([TenantId, SucursalId])
@@index([SucursalId])
@@index([UsuarioAperturaId])
@@index([UsuarioCierreId])
@@index([TenantId, UsuarioAperturaId, FechaCierre])
@@index([TenantId, SucursalId, FechaCierre])
```

La spec §16 nombra `[TenantId, SucursalId, FechaApertura]` y `[TenantId, UsuarioAperturaId, FechaCierre]` como "eventuales". Frente a eso:

- `[TenantId, UsuarioAperturaId, FechaCierre]`: **existe** (la lectura "caja abierta del usuario" de T04/T05).
- `[TenantId, SucursalId, FechaCierre]`: **existe** (cajas abiertas de la sucursal: monitor, apertura, cierre).
- `[TenantId, SucursalId, FechaApertura]`: **no existe**. El historial filtra por `TenantId`+`SucursalId` y ordena por `FechaApertura desc`; hoy se resuelve con `[TenantId, SucursalId]` más un ordenamiento. Con 44 cajas en el comercio E2E es irrelevante (el listado de 10 filas medido abajo tarda lo mismo que un `SELECT 1`); sólo valdría la pena con miles de cajas por sucursal. No justifica una migración en esta spec: se anota para reevaluar si T08/T09 miden lento.
- Unicidad: **no hay** índice único parcial sobre `Caja` (ni en `schema.prisma` ni en las migraciones, `rg` de `unique` sobre `"Caja"`): nada impide varias cajas abiertas por sucursal, y la unicidad sigue siendo por locks (decisión del 10/12/2026). Tampoco hay que migrar para permitir `POR_USUARIO`.
- Para el bloque B del consolidado (flujos por `Movimiento.Fecha`/`Gasto.Fecha`): `Movimiento` y `Gasto` sólo tienen `[TenantId, SucursalId]`, `[CajaId]`, etc. (sin índice por fecha). Se resuelve por `CajaId IN (...)`; con las cajas acotadas por sucursal alcanza. Es una decisión para T08, no para T01.

**Conclusión: no hace falta migración** (el task.md ya lo asumía).

## 4. Writers que resuelven la caja (archivo:línea)

Todos pasan por `resolverSesionCaja` (que toma `caja:{t}:{s}` **exclusivo**, `sesionCaja.ts:283-293`); los de escritura vía `exigirCajaParaEscritura` (`sesionCaja.ts:325`, que llama `resolverSesionCaja` en `:330`).

| Writer | Llamada | Archivo:línea |
|---|---|---|
| Venta con cobro | `exigirCajaParaEscritura` (con `permisoDominio: ventas:set`) | `src/lib/ventas/crearVenta.ts:82` |
| **Venta diferida** | `resolverSesionCaja` directo (no exige caja ni `caja:set`) | `src/lib/ventas/crearVenta.ts:88` |
| Compra | `exigirCajaParaEscritura` | `src/lib/compras/crearCompra.ts:135` |
| Pago a proveedor / cta. cte. | `exigirCajaParaEscritura` | `src/app/api/proveedores/cta-cte/route.ts:228` |
| Cobro de cuenta corriente de cliente | `exigirCajaParaEscritura` | `src/app/api/CtaCteCliente/route.ts:319` |
| Cobro de venta diferida | `exigirCajaParaEscritura` | `src/app/api/cobros/[id]/route.ts:255` |
| Nota de crédito | `exigirCajaParaEscritura` | `src/app/api/comprobantes/nota-credito/route.ts:134` |
| Nota de débito | `exigirCajaParaEscritura` | `src/app/api/comprobantes/nota-debito/route.ts:121` |
| Gasto (alta) | `exigirCajaParaEscritura` | `src/app/api/gastos/route.ts:384` |
| Gasto (baja) | `exigirCajaParaEscritura` | `src/app/api/gastos/route.ts:501` |
| Gasto (edición) | `exigirCajaParaEscritura` | `src/app/api/gastos/route.ts:612` |
| **Apertura** | `resolverSesionCaja` (precedida por `bloquearClaveCompartida(caja-config)`, `:1023`) | `src/app/api/caja/route.ts:1027` |
| **Cierre** | `resolverSesionCaja` | `src/app/api/caja/route.ts:1272` |

Control: no hay otro `movimiento.create`/`gasto.create`/`caja.updateMany` fuera de estos archivos y de `src/lib/services/comprobantes.ts` (`:221`, `:547`, `:1086`), que sólo recibe el `cajaId` ya resuelto por `crearVenta`/`CtaCteCliente`.

**Camino exacto de la venta diferida:** `crearVenta()` → transacción (`crearVenta.ts:350`) → `configurarTimeoutLocks` → `autorizarEscrituraVenta(tx, params, esDiferido)` (`:355`, definida en `:76`). Con `esDiferido === true` ejecuta `resolverSesionCaja(tx, params)` (`:88`): **`resolverAutorizacionCaja` (locks compartidos `auth-usuario`/`auth-rol`) → `bloquearClave(caja:{t}:{s})` EXCLUSIVO (`sesionCaja.ts:288`) → lectura de la caja**. O sea, la venta diferida toma el mismo lock exclusivo que una venta con cobro, aunque no escribe en caja; sólo serializa el alta de la pendiente contra el cierre. Para T03 (D1) esta llamada debe pasar a modo `"escritura"` (compartido): `exigirCajaParaEscritura` lo resuelve solo, pero **`crearVenta.ts:88` llama a `resolverSesionCaja` directo**, así que T03 tiene que tocarlo (el task.md ya prevé "sólo si la venta diferida llama al resolver con otro camino": sí lo hace).

Hallazgo para T03: el resolver sirve hoy a escrituras, apertura y cierre con la misma firma `(tx, params)`. Apertura (`route.ts:1027`) y cierre (`route.ts:1272`) **no** llaman a `bloquearClave` directo: dependen de `resolverSesionCaja`. Cuando T03 haga que el modo por defecto sea compartido, apertura y cierre **deben pasar `"exclusivo"` explícito** (hay que tocar `route.ts`; el task.md dice "sin cambiar esos archivos si ya usan `bloquearClave`", y no es el caso). Conviene que el parámetro sea obligatorio o que el valor por defecto siga siendo exclusivo y las escrituras pidan `"escritura"`, para no degradar por omisión (el segundo es más seguro). T05 y T07 tocan `route.ts` en serie después de T04, no de T03: coordinar con el líder quién edita esas dos líneas.

## 5. Lugares que toman `caja:{t}:{s}` con `bloquearClave` directo (para T03)

Todos exclusivos y en el orden `caja-config` → `caja:`; T03 no los cambia (siguen exclusivos):

| Lugar | Archivo:línea | Cuándo |
|---|---|---|
| Cambio de modalidad del comercio | `src/lib/caja/configuracionModalidad.ts:187` (en bucle, un lock por sucursal heredera, orden de `Id`; `caja-config` en `:160`) | `PUT /api/configuracion` con cambio de `modalidadCajaPredeterminada` |
| Edición de sucursal (PATCH): cambio de modalidad propia o desactivación | `src/app/api/sucursales/[id]/route.ts:228` (`caja-config` en `:227`) | sólo si `tocaCaja` |
| Baja de sucursal (DELETE `[id]`) | `src/app/api/sucursales/[id]/route.ts:376` (`caja-config` en `:375`) | siempre |
| Baja de sucursal (DELETE de la ruta de colección, `?Id=`) | `src/app/api/sucursales/route.ts:289` (`caja-config` en `:288`) | siempre |
| Resolver (escrituras, apertura, cierre) | `src/lib/caja/sesionCaja.ts:288` vía `claveCajaSucursal` (`:35`) | ver §4 |

`src/lib/db/lock.test.ts:283-310` fija la lista de archivos que llaman `bloquearClave(`: `admin/tenants/[id]/usuarios`, `empleados`, `roles`, `sucursales/[id]`, `sucursales`, `intentosFallidos`, `configuracionModalidad`, `sesionCaja`, `contadores`. T03 la ajusta sólo si `sesionCaja.ts` pasa a importar también `bloquearClaveCompartida` (el regex `\bbloquearClave\(` no la matchea, así que probablemente no cambie).

## 6. Dónde se crea la notificación "caja abierta por otro usuario"

- **Título exacto "Caja abierta por otro usuario":** `GET /api/caja?soloAbierta=true`, `src/app/api/caja/route.ts`, condición en `:555-559` (`sesion.modalidad === "TURNO_UNICO" && autorizacion.operarCaja && caja.UsuarioAperturaId !== usuario.Id`), `notificacion.findFirst` anti-spam en `:562` y `notificacion.create` en `:574-587` (`Titulo` en `:579`). Es para el usuario que consulta (`UsuarioId: usuario.Id`).
- Hoy **ya no se crea** en `COMPARTIDA` ni en `POR_USUARIO` (la condición exige `TURNO_UNICO`), así que T05 sólo tiene que **mantener** esa condición cuando la caja resuelta pase a ser la propia (en `POR_USUARIO` la caja devuelta es del usuario y `UsuarioAperturaId === usuario.Id` de todos modos). El plan decía `route.ts:1120` y es otra notificación.
- **Otra notificación, distinta:** "Caja abierta sin cerrar" (`WARNING`, visible para todo el comercio, `UsuarioId: null`) en `POST /api/caja` al fallar la apertura con 409: `route.ts:1120-1143` (`findFirst` en `:1120`, `create` en `:1129`, `Titulo` en `:1134`); condición `!esCompartida && !esPropia` (`:1118`). En `POR_USUARIO` la apertura ya no devuelve ese 409 salvo que el mismo usuario ya tenga la suya (`esPropia`), así que tampoco se crea; T05 debe cuidar que un 409 por caja propia no dispare el aviso (hoy tampoco lo hace).

## 7. `GananciaVentas` por fila en `GET /api/cajas`

- Dónde: `src/app/api/cajas/route.ts:244-246` (`cajas.map(async (c) => { const gananciaVentas = await calcularGananciaVentasCaja(c.Id); ... })` dentro de `Promise.all`).
- Función: `src/lib/caja/ganancias.ts:7-37`: **un** `comprobante.findMany` por caja con `include: { DetalleComprobante: { select: { Costo: true } } }`. Con Prisma 6 (estrategia de relación `query` por defecto) eso son **2 consultas SQL por fila** (comprobantes y sus detalles).
- Costo por página de 10 filas: `count` (1) + `findMany` de cajas (1 + 2 de los `include` de usuarios) + ganancia (10 × 2 = **20**) = unas **24 consultas**; 10 de ellas son la ganancia. Misma lógica (por fila) en `GET /api/caja`: `?id=` (`route.ts:328`), `soloAbierta` (`:600`) y `resumenDia` (`:792`, un `Promise.all` por caja del día).
- Consumidor: sólo `Cajas.tsx:140` (columna de ganancia del historial), `CajaActual`, `CajaResumenCompartido`, `ReporteCajaImprimible` y `useCaja.ts` leen `GananciaVentas` de las otras rutas.

## 8. Mediciones (sólo lectura, comercio E2E: `TenantId` 2, sucursal 2)

Base de prueba (Supabase del deploy, `pgbouncer=true`, sin `connection_limit`); script temporal con `PrismaClient` y `calcularGananciaVentasCaja` real, sólo `count`/`findMany`/`SELECT`; borrado al terminar.

| Dato | Valor |
|---|---|
| Cajas del comercio (no eliminadas) | **44** (todas en la sucursal 2; **1 abierta**) |
| Comprobantes de las 10 cajas más recientes | 14 |
| Latencia base: `SELECT 1` | ~260 ms (cada ida y vuelta) |
| `count` de cajas | ~294 ms |
| Lista de 10 cajas (con usuarios), sin ganancia | ~501 ms |
| Ganancia de **una** caja | ~258 ms |
| Ganancia de las 10 cajas **en paralelo** (como hoy, `Promise.all`) | primera corrida 1320 ms (conexiones en frío); luego **~517 ms** |
| Ganancia de las 10 cajas **secuencial** (peor caso con pool de 1 conexión) | **~2789 ms** |
| Alternativa: **una** consulta agrupada para las 10 cajas (`Movimiento.some CajaId in [...]`, agrupando en memoria) | ~470–483 ms |

Lectura: en esta base la latencia está dominada por la ida y vuelta (~260 ms), no por el cálculo. El `Promise.all` actual se amortigua por el pool y cuesta ~0,5 s por página; con una sola conexión (o muchos usuarios a la vez) se acerca a ~2,8 s y consume 20 conexiones-consulta por página. La consulta agrupada cuesta ~0,47 s, o sea **igual en tiempo en el caso ideal, pero 2 consultas en vez de 20** y sin degradarse con el pool. Con los datos del E2E (44 cajas, 14 comprobantes en 10 cajas) la diferencia de tiempo es chica; el argumento para T09 es el de escalabilidad y el pool, no el tiempo actual.

**Recomendación para T09 (decisión del líder):** agrupar en **una** consulta (`caja.id in (...)`, con `Movimiento.CajaId` y `DetalleComprobante.Costo`) en lugar de retirar la ganancia de la lista, porque `Cajas.tsx:140` la muestra y retirarla cambia el contrato de la pantalla; si el costo importa más que la columna, retirarla de la lista y dejarla en el detalle (`?id=`) también es válido. La función de ganancia por una caja se mantiene para el detalle y el cierre.

## 9. Riesgos y puntos abiertos que salen de T01

1. **T03 toca más archivos de los previstos:** `crearVenta.ts:88` y las dos llamadas de `caja/route.ts` (apertura `:1027`, cierre `:1272`) tienen que decidir el modo (ver §4). Con el modo por defecto exclusivo y `"escritura"` explícito sólo en `exigirCajaParaEscritura` y la venta diferida, T03 queda acotado a `sesionCaja.ts` y `crearVenta.ts`.
2. **`modalidadCajaPredeterminadaDisponible` tiene consumidor de UI** (`ConfiguracionCaja.tsx`): T02 lo deja `true`; T11 lo retira.
3. **`resumenDia`/`buscarCajaAbierta` sin consumidores**: seguro retirarlos en T10; el único lugar que mantiene vivo `buscarCajaAbierta` es su propio test y el ítem del ROADMAP.
4. **Mensajes**: hoy hay mensajes "etapa 1"/"todavía no está disponible" en `configuracionModalidad.ts`, `api/caja/route.ts` (`:1051` y `:1306`), `sucursales` y `sesionCaja.ts` (`:339`); todos se reescriben con el catálogo §7.2 de la spec.
