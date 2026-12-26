# Tareas — SPEC-PROV-011: verificación, directorio y catálogo público

Fase 3 SDD. Spec: [spec.md](spec.md) v1.4.1 · Plan técnico: [plan.md](plan.md) v4 (aprobado con condiciones por Agustín el 22/12/2026; F1 a F6, A1 a A5, R1 a R3).

**Estado:** 🟢 **Implementada y validada en local (26/12/2026).** Migración aplicada en la base de prueba y E2E contra ella el 26/12/2026. Resultados en [Cierre](#cierre-26122026).
**Base:** `Varela-features-v1` con `origin/master` en `748b851`.
**Migración:** una (T01, solo se **redacta**). Se aplica (T19) únicamente en una base propia, aislada y verificada, con autorización de Albano. Nunca un reset.
**Concurrencia:** `categorias.concurrent.test.ts` se escribe en T06 con su variable de activación (`CATMKT_DB_TESTS=1`, se saltea sola) y se corre en T19.

**Fases E2E afectadas:** la 14 (`e2e/journey/13-portal-proveedores.spec.ts`, 14.41 en adelante: verificación, aparición en explorar, solicitud de una tercera tienda, categorías y bloqueo) y las que pasan por el menú, el catálogo y el perfil del proveedor (10 Empleados y roles, por el menú de la tienda).
**Suite completa:** sí, al cierre — agrega columnas y tablas (schema), un valor de enum que usan los pedidos de clientes, rutas y permisos nuevos, y cambia el catálogo de la tienda.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests (que escribe el agente de tests a partir de la aceptación). El Líder valida contra la spec y el plan, y corre `tsc` y ESLint entre tareas.
- **Tres tandas**, con validación del Líder al final de cada una antes de pasar a la siguiente:
  1. datos y núcleo (T01 a T05);
  2. dominio y rutas (T06 a T13);
  3. pantallas, base propia, E2E y cierre (T14 a T21, con T15B).
- **Pruebas seguras.** Todo comando de Vitest se corre con el protocolo del [plan](plan.md#entorno-y-pruebas-seguras): `DATABASE_URL` y `DIRECT_URL` locales falsas y sin `CAJA_DB_TESTS`, `FISC_DB_TESTS`, `PEDIDOS_DB_TESTS` ni `CATMKT_DB_TESTS`. Cada tarea corre **solo sus pruebas focalizadas** y `tsc`; `pnpm test` completo y `eslint src --quiet` se reservan para el cierre de cada tanda y para T21. Los E2E y los `*.concurrent` **no** se corren hasta T19/T20.
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `prisma/schema.prisma` y la migración → T01;
  - `src/lib/marketplace/directorio.ts` y `categorias.ts` → T02;
  - `src/lib/notificaciones/notificar.ts`, `src/lib/auditoria/registrarAuditoria.ts` y `src/lib/marketplace/verificacion.ts` → T03;
  - `src/lib/validations/publicacion.schema.ts`, `src/lib/marketplace/publicacion.ts`, `catalogo.ts` (solo el filtro de visibilidad) y `src/test/pedidosDb.ts` → T04;
  - `src/lib/pedidos/carrito.ts` y `carrito.test.ts` → T05;
  - `src/lib/marketplace/categoriasLocks.ts` y `src/app/api/portal-proveedor/categorias/**` → T06;
  - `src/app/api/portal-proveedor/publicaciones/route.ts` y `src/app/api/productos/route.ts` → T07;
  - `src/lib/proveedor/bajaRubro.ts`, `src/app/api/rubros/route.ts` y `src/app/api/portal-proveedor/rubros/baja/**` → T07B;
  - `src/lib/proveedor/perfil.ts`, `perfilProveedor.schema.ts` y `src/app/api/portal-proveedor/perfil/**` → T08;
  - `src/app/api/admin/tenants/route.ts`, `[id]/route.ts` y `[id]/verificacion/**` → T09;
  - `src/app/api/admin/categorias-marketplace/**` → T10;
  - `src/lib/marketplace/catalogo.ts` (catálogo general) y `catalogoComun.ts` → T11;
  - `src/app/api/marketplace/proveedores/route.ts`, `proveedores/[id]/route.ts`, `src/lib/rateLimit.ts` y `src/lib/validations/directorio.schema.ts` → T12;
  - `src/app/api/marketplace/productos/**` → T13;
  - `PerfilComercialForm.tsx`, `usePerfilProveedor.ts`, `src/components/portal-proveedor/categorias/**`, `src/app/(dashboard)/portal-proveedor/categorias/**` y `routePermissions.ts` → T14;
  - `src/components/portal-proveedor/publicaciones/**` → T15;
  - `src/components/rubros/**` → T15B;
  - `src/app/(superAdmin)/admin/tenants/**` y `src/app/(superAdmin)/admin/categorias-marketplace/**` → T16;
  - `src/components/marketplace/` (pestañas, explorar, página del proveedor) y `compras/marketplace/proveedores/**` → T17;
  - `src/components/marketplace/` (catálogo general, tarjeta de no cliente) y `compras/marketplace/page.tsx` y `productos/**` → T18;
  - `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` → los integra el Líder al validar cada tarea que suma rutas.
- **Reglas que cruzan todas las tareas:** R1 en un solo lugar (`directorio.ts`); **`TIENDA-1`** (lo que se ve de otro comercio sale solo de `catalogo.ts` y `directorio.ts`); R3 con test de claves anidadas; el comercio siempre de la sesión; ninguna ruta de pedidos, comprobantes o historial se modifica; ni la pantalla de ventas ni los decimales del stock.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod y una línea en `docs/API.md` (T21).
- Un solo commit al cerrar la spec, cuando se pida.

## Compuertas: qué avanza y qué espera

| Compuerta | Qué la libera | Tareas que espera |
|---|---|---|
| **G1 — `carrito.ts` y SPEC-STOCK-002** | Albano confirma el orden: SPEC-STOCK-002 T07 (⬜ hoy) edita `carrito.ts:168` y esta spec la línea 516. O acepta el cambio de una línea ahora, o se hace después de su T07. | **T05** (no se empieza). **T07 y T15** se pueden programar y validar, pero **no se cierran ni se exponen** antes que T05: sin él, un cliente no podría pedir un artículo `PUBLICA`. |
| **G2 — base propia y aislada** | Un destino verificado que no sea la base compartida, con autorización de Albano. | **T19, T20** y cualquier aplicación de la migración. El resto no necesita base. |
| **G3 — comunicar a Albano** | Enviarle la lista de [Comunicar a Albano](plan.md#comunicar-a-albano) (completa D8 y D2; sin cambios a R1–R7 ni D1–D13). No hace falta esperar la respuesta para el resto. | **T06, T07, T07B y T10** (las que implementan las completaciones de D8 y la baja de rubro, que además amplía el alcance de la spec) no se **empiezan** antes de enviarlo. Si Albano objeta, se ajustan; el resto de las tareas no depende. |

**Pueden avanzar ya:** T01, T02, T03, T04, T08, T09, T11, T12 y, cuando sus dependencias estén, T13 y T14 a T18 (T14 espera a T06 por G3).
**En paralelo, por archivos distintos:** T01 con T03; después T02 con T04; en la tanda 2, T06, T08, T09, T11 y T12 a la vez (luego T07, T07B, T10, T13); en la tanda 3, T14, T15, T15B, T16, T17 y T18.

## Tareas

| ID | Tarea | Depende de | Compuerta |
|---|---|---|---|
| PROV-011-T01 | Esquema y migración redactada | — | — · ✅ 23/12/2026 |
| PROV-011-T02 | Núcleo puro: directorio y categorías | T01 | — · ✅ 23/12/2026 |
| PROV-011-T03 | Avisos y auditoría | — | — · ✅ 23/12/2026 |
| PROV-011-T04 | `PUBLICA` en validaciones, catálogo de clientes y avisos de la lista | T01 | — · ✅ 23/12/2026 |
| PROV-011-T05 | `carrito.ts`: el cliente puede pedir `PUBLICA` | T04 | **G1** · ✅ 23/12/2026 |
| PROV-011-T06 | Locks y categorías del proveedor | T01, T02 | G3 · ✅ 23/12/2026 |
| PROV-011-T07 | Publicaciones y cambio de rubro | T04, T06 | G3; cierre espera T05 · ✅ 23/12/2026 |
| PROV-011-T07B | Baja de rubro con productos activos (servicio y rutas) | T02, T06 | G3 · ✅ 23/12/2026 |
| PROV-011-T08 | Perfil del proveedor y pedir verificación | T01, T02, T03 | — · ✅ 23/12/2026 |
| PROV-011-T09 | Superadmin: verificación | T01, T02, T03 | — · ✅ 23/12/2026 |
| PROV-011-T10 | Superadmin: categorías (alcance, deshabilitar, reasignar) | T01, T02, T03, T06 | G3 · ✅ 23/12/2026 |
| PROV-011-T11 | Catálogo general (lógica) | T02, T04 | — · ✅ 23/12/2026 |
| PROV-011-T12 | Explorar proveedores y página del proveedor (rutas) | T02 | — · ✅ 23/12/2026 |
| PROV-011-T13 | Catálogo general (ruta) | T11, T12 | — · ✅ 23/12/2026 |
| PROV-011-T14 | Pantallas del proveedor: perfil y categorías | T06, T08 | — · ✅ 23/12/2026 |
| PROV-011-T15 | Pantallas del proveedor: publicaciones | T07 | cierre espera T05 · ✅ 23/12/2026 |
| PROV-011-T15B | Pantalla: baja de rubro con productos activos | T07B | — · ✅ 23/12/2026 |
| PROV-011-T16 | Pantallas del superadmin | T09, T10 | — · ✅ 23/12/2026 |
| PROV-011-T17 | Pantallas de la tienda: pestañas, explorar y página del proveedor | T12 | — · ✅ 23/12/2026 |
| PROV-011-T18 | Pantallas de la tienda: catálogo general e inicio | T13 | — · ✅ 23/12/2026 |
| PROV-011-T22 | Baja de productos y transferencias en camino (spec 1.2.0) | T07B | ✅ 24/12/2026 (local) |
| PROV-011-T19 | Migración en base propia y concurrencia | T01 a T13 | ✅ 24/12/2026 (local) y 26/12/2026 (base de prueba) |
| PROV-011-T20 | E2E: fase 14 y suite completa | T14 a T19 | ✅ 24/12/2026 (local), con la salvedad del 8.35 |
| PROV-011-T21 | Documentación y cierre | T20 | — |

## Registro de avance (23/12/2026)

Pruebas con el protocolo seguro (URL falsa, sin `*_DB_TESTS`); sin migración aplicada, sin E2E, sin commit.

| Tarea | Resultado |
|---|---|
| T01 | ✅ `prisma validate`, `prisma generate`, `tsc` OK; SQL generado con `migrate diff` sin conexión, aditivo (sin DROP), **no aplicado**. |
| T02 | ✅ `directorio.test.ts` + `categorias.test.ts`: 116/116. |
| T03 | ✅ 45/45 en notificaciones, auditoría y verificación. |
| T04 | ✅ 134/134 en schema, publicación y catálogo; se ajustaron tests existentes que daban `PUBLICA` por inválido (incluido `portal-proveedor/publicaciones/route.test.ts`). |
| Validación del Líder | 22 archivos / 714 tests focalizados OK; `tsc` y `eslint src --quiet` OK. `pnpm test` completo: una corrida del agente mostró 2 y luego 1 fallo; el 1 era el test de `publicaciones` ya corregido; **suite completa pendiente para el cierre de la tanda** (fallos de UI previos no demostrados como inestables). |
| T08 | ✅ 101/101 (perfil, schema, verificación). |
| T09 | ✅ 65/65 en `admin/tenants`. |
| T11 | ✅ `src/lib/marketplace` 577/577 (15 nuevos; contrato de `/catalogo` sin cambios). |
| T12 | ✅ 408 tests en `marketplace`, `rateLimit` y `directorio.schema`. |
| Validación del Líder (bloque 1) | `permisos-rutas.test.ts` actualizado (explorar proveedores y verificación). `tsc` OK, `eslint src --quiet` OK, **`vitest run` completo: 526 archivos / 10193 tests OK, 3 archivos omitidos (los `*.concurrent`), sin fallos en esta corrida** (los fallos de UI previos no reaparecieron; su causa sigue sin demostrarse). |
| T05 | ✅ Autorizado por Agustín el 23/12/2026 sin esperar a SPEC-STOCK-002. Revisado antes de editar: `origin/master` sigue en `5c12aca` (ya incorporado), sin cambios nuevos de Albano; `carrito.ts` sin diferencias previas. Cambio: una línea de producción en `carrito.ts:516` (`PUBLICA` además de `SOLO_CLIENTES`); `PAUSADA` y quitada siguen no disponibles; sin tocar cantidades ni redondeos. Test de regresión nuevo. `vitest run src/lib/pedidos`: 562 OK. **Incompatibilidad con STOCK-002: ninguna detectada hoy.** **Integración pendiente:** cuando STOCK-002 T07 llegue a master, fetch, merge y re-verificar ambos (no se da por hecha). |
| T13 | ✅ `GET /api/marketplace/productos` (14 tests + schema). |
| T17 | ✅ pestañas, Explorar proveedores y página del proveedor para no cliente (363 tests en el área). Se sumó `GET /api/marketplace/categorias` (filtro de categoría; 3 tests). |
| T18 | ✅ catálogo general, tarjeta de no cliente e inicio (21 tests nuevos). |
| Ajuste de orden y zona | ✅ `zonaTienda.ts` (helper único); candidatos con `orderBy Id asc`; test de paginación estable. |

**Decisiones menores tomadas (a confirmar al final del bloque):** clave del alcance `comercios` (el plan decía `proveedores`); `DiasEntregaFueraZona = 0` cuenta como cargado; proveedor con vencimiento hace exactamente 7 días sigue visible (gracia); id de la categoría por `Nombre` único (`ON CONFLICT`); relación inversa `Rubro → RubroCategoriaMarketplace[]` es 1-N en Prisma (unicidad por índice); `UI usePublicaciones.ts` sigue sin `PUBLICA` (T15).

### Bloque 2 (23/12/2026): decisiones finales y tareas de dominio y pantallas

**G3 relajada** por el usuario (Albano dejó el comportamiento a nuestro criterio; los cambios se comunican e incorporan a la documentación en el cierre). T06, T07, T07B y T10 se implementaron sin push.

| Tarea | Resultado |
|---|---|
| Decisión 1 (entrega fuera de zona) | ✅ `reparto.schema.ts` admite 0–60/null; formulario con tres opciones; `textoEntregaFueraZona`; página del proveedor y chip del directorio; faltante D2 con texto nuevo. Ningún 0 histórico posible (la validación anterior era 1–60). |
| Decisión 2 (retiro) | ✅ QUITAR y RECHAZAR solo cambian estado y observación; no pisan fechas ni actor de la última verificación; `MostrarEnDirectorio` intacto; auditoría con actor, fecha y motivo. |
| Decisión 3 (filtro por categoría) | ✅ exige al menos una publicación `PUBLICA` vigente de esa categoría; el listado sin filtro no cambia. |
| Decisión 4 (sin precio de referencia) | ✅ "Precio no disponible". |
| T06 | ✅ `categoriasLocks.ts` (G→T, 15 s/10 s, 55P03→409), `/api/portal-proveedor/categorias`; 22 tests; el `*.concurrent` queda escrito y **sin correr** (`CATMKT_DB_TESTS`). `lib/db/lock.test.ts` (registro de quién toma locks) actualizado. |
| T07 | ✅ 161 tests: PUBLICA exige categoría válida (POST, PATCH, masivo todo-o-nada), aviso `SIN_CATEGORIA`, cambio de rubro bajo locks. |
| T07B | ✅ 76 tests: `bajaRubro.ts`, `rubros/baja`, 409 `RUBRO_CON_PRODUCTOS` en `/api/rubros`; contrato con `idsConfirmados` y `visibilidad` opcional en el grupo `MOVER`. |
| T10 | ✅ 32 tests. |
| T14 | ✅ perfil (directorio y verificación) y pantalla Categorías; 80 tests del área. |
| T15 | ✅ 63 tests (opción Pública, aviso, "Hacer pública"). |
| T15B | ✅ 17 tests (`BajaRubroModal`). |
| T16 | ✅ 11 tests nuevos (verificación en la ficha y pantalla de categorías del superadmin). |
| Líder | `prisma validate`, `tsc`, `eslint src --quiet` OK. `vitest` completo: 544 archivos OK y **1 fallo** (`lib/db/lock.test.ts`: registro de llamadores de `bloquearClave`, corregido y verificado 21/21 por separado). **No se re-corrió la suite completa tras esa corrección, así que no se declara verde.** `BuscarProveedorModal` no falló esta vez; su causa sigue sin demostrarse. |

**Pendiente de verificar:** URL de la constancia de ARCA (constante `URL_CONSTANCIA_ARCA` en la ficha del superadmin, sin red para confirmarla).

---

### Bloque 3 (23/12/2026): resolución de preguntas e integridad de baja y reservas

| Punto | Resultado |
|---|---|
| 1. Baja de rubro sin activos / ya dada de baja | (a) sin activos y no dado de baja: `grupos: []` funciona (test explícito). (b) **ya dado de baja:** 409 `YA_DADO_DE_BAJA` (sin cambios, test fijado); el GET de impacto responde 200 con `rubro.estaEliminado: true`. Hallazgo: un rubro dado de baja con productos activos heredados no tiene hoy cómo resolverse (pregunta funcional). |
| 2. Reposición como PUBLICA | ✅ `DELETE` de publicaciones exige categoría válida al reponer una `PUBLICA` (bajo locks); quitar no valida; regresión incluida. |
| 3. Carrera PUBLICA vs cambio de rubro | ✅ `bloquearArticulos` (`FOR UPDATE`, ids ascendentes) en todos los caminos que hacen `PUBLICA` y en el cambio de rubro; el único escritor de `RubroId` de artículos existentes es `PATCH /api/productos` (más la baja de rubro, que toma T exclusivo); ese PATCH solo toma locks y escribe `RubroId` **cuando el rubro cambia**. Concurrencia real: pendiente (T19). |
| 4. Auditoría diferenciada | ✅ `BAJA_RUBRO` (WARNING) y `REHABILITAR_CATEGORIA_MKT`. |
| 5. Resultado de avisos | ✅ `{creadas, omitidas, fallidas}`; respuesta con avisos nuevos / ya pendientes / con fallo; la pantalla del superadmin los distingue. |
| 6. Pedir verificación con cambios sin guardar | ✅ bloqueado, con el mensaje "Guardá primero los cambios del perfil…". |
| 7. Formas de pago | ✅ solo contra entrega / anticipado según el perfil; la cuenta corriente se aclara como definida por el proveedor al aceptar al cliente (`carrito.ts:649-662`); sin ninguna: "a convenir". |
| 8. Ceros históricos | ✅ doc corregido (la validación anterior no prueba qué hay en la base); pre-chequeo de solo lectura en T19; conversión a null solo si se aprueba. |
| AUD-PROV-011 (reservas y baja) | ✅ P0 y P1 confirmados y corregidos con jerarquía única de locks; ver [plan](plan.md#integridad-de-la-baja-y-las-reservas). `bajaArticulos.concurrent.test.ts` escrito, **sin correr**. |

| Heredados | ✅ productos activos de un rubro ya dado de baja se resuelven con el mismo flujo (112 tests del área). |
| `crearCompra` | ✅ conflicto de locks confirmado (stock antes que `Articulo`; renglones desordenados) y corregido con el bloque 3b (`Articulo FOR NO KEY UPDATE` ascendente antes del loop); 804 tests en compras y marketplace; resultados contables sin cambios. |
| Ceros históricos | Pre-chequeo de solo lectura sigue en T19; si encuentra alguno se informa sin convertir datos. |

**Validación del Líder (fin del bloque 3):** `tsc` OK, `eslint src --quiet` OK, `prisma validate` OK y **`vitest run` completo: 546 archivos / 10496 tests OK, 5 archivos omitidos (los `*.concurrent`, sin variables de base), 0 fallos.** Es la primera corrida completa limpia desde la corrección de `lock.test.ts`; `BuscarProveedorModal` sigue siendo intermitente bajo carga (falló en la corrida anterior, pasó en esta; causa no demostrada). Migración, E2E y concurrencia real: **sin ejecutar**.

---

### Auditoría del bloque 1 (Antigravity, 23/12/2026): GO del bloque, no de la spec completa

| Hallazgo | Resolución |
|---|---|
| `perfil.ts`: `calcularFaltantesVerificacion` y `leerPerfilProveedor` leían `Configuracion` con `Id asc` | **Corregido.** Regla real verificada en el código: la vigente es la **no eliminada con `Id desc`** (pantalla de Configuración, `admin/configuracion/perfil`, `caja`, `vinculos/perfiles.ts` `ULTIMA`, y las rutas nuevas del directorio). Eran 2 consultas en `perfil.ts` (una anterior a esta spec, de SPEC-PROV-002); ninguna otra de la spec usaba `asc`. Tests nuevos con tres filas (vieja, vigente y eliminada) que **fallan con `asc`** (comprobado) y pasan con `desc`. 75/75 en `src/lib/proveedor` y `portal-proveedor/perfil`. |
| Directorio ordena antes de paginar | **Seguimiento de rendimiento** (sin infraestructura): se traen en memoria el id y el nombre de todos los verificados visibles para ordenar y luego paginar. Costo lineal en la cantidad de proveedores verificados; aceptable mientras la verificación sea manual. Revisar si superan algunos miles (mover el orden a SQL). El orden es estable (`orderBy Id asc` + desempate por nombre; test de páginas sin repetir ni omitir). |
| Migración, concurrencia real y E2E | **Siguen pendientes** (T19, T20): requieren destino verificado y coordinar con Albano. Nada se aplicó ni se corrió. |
| Suite completa de Vitest | **No se declara verde.** Última corrida completa: 10245 OK y **1 fallo** (`BuscarProveedorModal.test.tsx` por timeout bajo carga; pasa solo 11/11; causa no demostrada). |

---

### Integración con master (24/12/2026)

Merge de `origin/master` (`dba2db5`): commits `15b653c` (resguardo) y `83ceef8` (merge), sin push. `tsc` y ESLint OK. Vitest: 11241 OK, 182 salteados y 2 fallos por timeout de 5 s en `Sidebar.test.tsx` y `BuscarProveedorModal.test.tsx`, que pasan aislados (52/52); la suite completa **no se declara verde**. Sin base ni E2E.

**Baja de un producto con transferencias (SPEC-STOCK-001): decidida por Agustín el 24/12/2026** ([spec 1.2.0](spec.md#baja-de-productos-y-transferencias), tarea T22). Lo que sigue es la situación anterior al cambio, leída del código.

- La baja (`productos/bajaArticulos.ts`) no mira transferencias.
- **Borrador:** al enviar se rechaza el producto desactivado.
- **En camino:** recibir suma stock en el destino, y anular lo devuelve al origen, aunque el producto esté dado de baja. El stock no se pierde, pero queda en un producto inactivo.
- **Carrera:** el envío lee `EstaEliminado` sin lock sobre `Articulo`; una baja simultánea puede dejar en camino un producto dado de baja. No se ve un ciclo de locks entre ambos.

---

## T22 — Baja de productos y transferencias en camino

- **Archivos:** `src/lib/productos/bajaArticulos.ts`, `src/lib/stock/transferencias.ts`, `src/components/rubros/BajaRubroModal.tsx` y sus tests.
- **Aceptación:** `ENVIADA` impide la baja individual y la de rubro sin escribir nada; borrador, recibida y anulada no; enviar un producto dado de baja se rechaza; el envío bloquea los artículos antes de controlarlos.
- **Verificación:** pruebas focalizadas y, pendiente en PostgreSQL, `STOCK_DB_TESTS=1 npx vitest run src/lib/stock/transferencias.concurrent.test.ts` (ambos órdenes).

---

## Tanda 1 — datos y núcleo

### T01 — Esquema y migración redactada

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/20261223120000_directorio_verificacion/migration.sql`.
- **Qué:** enums `EstadoVerificacion` y `PreciosPublicos`; `VisibilidadPublicacion += PUBLICA`; los siete campos de `PerfilProveedor` y su índice; `CategoriaMarketplace` con las 13 categorías de D8; `RubroCategoriaMarketplace` con `(TenantId, RubroId)` único y FK a `Rubro` (`Cascade`) y a `CategoriaMarketplace` (`Restrict`). **Sin** índice nuevo en `PublicacionArticulo`. El SQL sale de `npx prisma migrate diff` (sin conectarse) más los `INSERT` de las categorías, y **no se aplica**.
- **Aceptación:** el schema valida; el cliente se genera; el SQL es aditivo (sin `DROP` ni cambios de tipo); el valor de enum nuevo no se usa en la misma migración; todo proveedor existente queda `SIN_SOLICITAR`, fuera del directorio y con precios `OCULTOS`.
- **Verificación:** `npx prisma validate`; `npx prisma generate`; `npx tsc --noEmit`.

### T02 — Núcleo puro: directorio y categorías

- **Archivos:** `src/lib/marketplace/directorio.ts` y `directorio.test.ts`; `src/lib/marketplace/categorias.ts` y `categorias.test.ts`.
- **Qué:**
  - `directorio.ts`: R1 (`esVisibleEnDirectorio` y el `where` en SQL, con exclusión de la propia tienda y de quien la **bloqueó**, F2); `faltaParaVerificar` (D2 y A3: razón social, CUIT con `cuitValido`, dirección, `Telefono` o `Celular`, logo, descripción, perfil guardado, zona o `DiasEntregaFueraZona`, publicación no quitada ni de artículo dado de baja ni `PAUSADA`); transiciones de verificación; `zonaDeLaTienda` (sucursal, `sucursalId = 0`, comercio, `null`) y orden; DTO cerrado de condiciones (D11).
  - `categorias.ts`: "categoría válida" (relación, categoría y rubro no eliminados), la guarda para quien explora, los textos de error con la ruta de resolución y el cálculo del alcance (rubros, comercios, publicaciones públicas).
- **Aceptación:** R1 con cada combinación negativa (no verificado, sin la opción, suscripción vencida, bloqueado); cada faltante de D2; las transiciones válidas e inválidas; los cuatro casos de zona; categoría válida e inválida por cada causa; sin acceso a base (todo recibe sus datos).
- **Verificación:** `npx vitest run src/lib/marketplace/directorio.test.ts src/lib/marketplace/categorias.test.ts`.

### T03 — Avisos y auditoría

- **Archivos:** `src/lib/notificaciones/notificar.ts` (y su test), `src/lib/auditoria/registrarAuditoria.ts` (y su test), `src/lib/marketplace/verificacion.ts` y `verificacion.test.ts`.
- **Qué:**
  - `notificarUsuarios` y `notificarAdministradores`: opción `deduplicar` (por destinatario: usuario con el mismo `EntidadTipo`/`EntidadId` sin leer) y resultado `{ creadas, omitidas }`; sigue sin lanzar.
  - `registrarAuditoria`: acciones `VERIFICAR_PROVEEDOR`, `RECHAZAR_VERIFICACION`, `QUITAR_VERIFICACION` (esta con `WARNING`), `DESHABILITAR_CATEGORIA_MKT` y `REASIGNAR_CATEGORIA_MKT`.
  - `notificarDecisionVerificacion()`: un único punto de aviso (aprobada, rechazada y retirada, con motivo y `AccionUrl = /portal-proveedor/perfil`), sin deduplicar; **sin** correo ni WhatsApp.
- **Aceptación:** los llamadores actuales siguen funcionando con el valor de retorno nuevo; con dos administradores y uno con el aviso sin leer, solo el otro recibe uno; tras leerlo se vuelve a avisar; un error al crear no lanza; comercio sin administradores devuelve `creadas = 0`.
- **Verificación:** `npx vitest run src/lib/notificaciones src/lib/auditoria src/lib/marketplace/verificacion.test.ts`.

### T04 — `PUBLICA` en validaciones, catálogo de clientes y avisos de la lista

- **Archivos:** `src/lib/validations/publicacion.schema.ts` (y test), `src/lib/marketplace/publicacion.ts` (y test), `src/lib/marketplace/catalogo.ts` (solo el filtro de la línea 270 y su comentario), `src/lib/marketplace/catalogo.test.ts`, `src/test/pedidosDb.ts`.
- **Qué:** `PUBLICA` en `VISIBILIDADES_PUBLICACION` (el valor por defecto sigue `SOLO_CLIENTES`); el `where` del catálogo de clientes acepta `SOLO_CLIENTES` y `PUBLICA` (R4); nuevo `TipoAviso` `SIN_CATEGORIA`; el tipo y los fixtures de `pedidosDb.ts` aceptan el valor.
- **Aceptación:** un cliente `APROBADO` o `SUSPENDIDO` ve las publicaciones `PUBLICA` de su proveedor con su precio y su stock de siempre; `PAUSADA` sigue sin verse; el contrato de `GET /catalogo` no cambia (el test de claves existente sigue igual).
- **Verificación:** `npx vitest run src/lib/validations/publicacion.schema.test.ts src/lib/marketplace/publicacion.test.ts src/lib/marketplace/catalogo.test.ts`.

### T05 — `carrito.ts`: el cliente puede pedir `PUBLICA` · **G1**

- **Archivos:** `src/lib/pedidos/carrito.ts` (solo la línea 516), `src/lib/pedidos/carrito.test.ts`.
- **Qué:** `visibleParaClientes` acepta `SOLO_CLIENTES` y `PUBLICA`. No se toca `evaluarRenglon` ni nada de cantidades o redondeos (de eso se ocupa SPEC-STOCK-002).
- **Aceptación:** un artículo `PUBLICA` se puede validar y pedir como uno `SOLO_CLIENTES`; `PAUSADA` sigue devolviendo "no disponible"; el diff es de una línea de producción.
- **Verificación:** `npx vitest run src/lib/pedidos/carrito.test.ts`.

## Tanda 2 — dominio y rutas

### T06 — Locks y categorías del proveedor · **G3**

- **Archivos:** `src/lib/marketplace/categoriasLocks.ts` y su test, `src/app/api/portal-proveedor/categorias/route.ts` y su test, `src/lib/marketplace/categorias.concurrent.test.ts` (se saltea sola).
- **Qué:** un envoltorio `conLocksDeCategorias({ compartido | exclusivo, tenantId })` que aplica `configurarTimeoutLocks`, el orden **G → T** y las opciones de transacción `{ timeout: 15_000, maxWait: 10_000 }`. `GET` lista los rubros del comercio con su categoría y su estado (válida, deshabilitada, sin categoría) y la cantidad de publicaciones públicas; `PUT { asignaciones }` es todo o nada: reemplazar por una habilitada, rechazar quitar con publicaciones públicas (409 con la cantidad y cómo resolverlo), rechazar categoría deshabilitada o inexistente (400) y rubro ajeno (400, `assertReferenciasDelTenant`). Solo proveedor, `publicaciones:get/set`.
- **Aceptación:** los cuatro escenarios de A2; el orden y el timeout de los locks se verifican con los mocks de `bloquearClave`/`bloquearClaveCompartida`; `55P03` responde 409 con el mensaje claro; un rubro de otro comercio nunca se lee ni se escribe.
- **Verificación:** `npx vitest run src/lib/marketplace/categoriasLocks.test.ts src/app/api/portal-proveedor/categorias`.

### T07 — Publicaciones y cambio de rubro · **G3** (cierre espera T05)

- **Archivos:** `src/app/api/portal-proveedor/publicaciones/route.ts` y su test, `src/app/api/productos/route.ts` y su test.
- **Qué:** publicaciones acepta `PUBLICA` en alta, edición y masivo, con categoría válida (400 con la forma de completarla; el masivo se rechaza **entero** si algún rubro no la tiene), bajo los locks de T06 (G compartido y T compartido), y devuelve el aviso `SIN_CATEGORIA`. `PATCH /api/productos`, cuando cambia el rubro de un artículo con publicación `PUBLICA`, exige categoría válida en el rubro nuevo (mismos locks; los demás `PATCH` no cambian).
- **Aceptación:** los escenarios de F3; `SOLO_CLIENTES` y `PAUSADA` no exigen categoría.
- **Verificación:** `npx vitest run src/app/api/portal-proveedor/publicaciones src/app/api/productos`.

### T07B — Baja de rubro con productos públicos (servicio y rutas) · **G3**

- **Archivos:** `src/lib/proveedor/bajaRubro.ts` y su test, `src/app/api/portal-proveedor/rubros/baja/route.ts` y su test, `src/app/api/rubros/route.ts` y su test.
- **Qué:** contrato y flujo de [Baja de un rubro](plan.md#baja-de-un-rubro-con-productos-públicos) (decisión vigente del 22/12/2026): el servicio calcula el impacto (activos con visibilidad, reservas, stock, combos y `huella`) y ejecuta grupos `MOVER` (conserva visibilidad; los `PUBLICA` exigen categoría válida en el destino), `DAR_DE_BAJA`; un grupo `MOVER` puede traer `visibilidad: "SOLO_CLIENTES"` (cambia solo las `PUBLICA` del grupo; requiere además `publicaciones:set`) (baja lógica; `FOR UPDATE` en `ArticuloStock`, 409 `PRODUCTOS_CON_RESERVAS`), junto con la baja del rubro, todo o nada, bajo los locks de T06 y con releída en la transacción (409 `CAMBIO_EL_RUBRO` si el conjunto cambió). Permiso `productos:set`. En `/api/rubros`, `DELETE`/`PATCH` con `EstaEliminado: true` responden 409 `RUBRO_CON_PRODUCTOS` a un proveedor con activos.
- **Aceptación:** mover todos; mover algunos y dar de baja el resto; dar de baja todos; cancelar no escribe; los grupos deben cubrir exactamente los activos; público a rubro sin categoría → 400; reserva → 409 sin cambios; conjunto cambiado → 409 `CAMBIO_EL_RUBRO`; la visibilidad no se modifica; no se escribe en stock, reservas, pedidos, comprobantes ni precios; sin borrado físico.
- **Verificación:** `npx vitest run src/lib/proveedor src/app/api/portal-proveedor/rubros src/app/api/rubros`.

### T08 — Perfil del proveedor y pedir verificación

- **Archivos:** `src/lib/proveedor/perfil.ts` y su test, `src/lib/validations/perfilProveedor.schema.ts`, `src/app/api/portal-proveedor/perfil/route.ts` y `perfil/verificacion/route.ts`, con sus tests.
- **Qué:** `GET` devuelve `estadoVerificacion`, la observación, `mostrarEnDirectorio`, `preciosPublicos` y la lista de lo que falta; `PATCH` acepta `mostrarEnDirectorio` y `preciosPublicos`; `POST /perfil/verificacion` pasa a `PENDIENTE` con `updateMany` condicional (`SIN_SOLICITAR` o `RECHAZADO`) y rechaza con el detalle de lo que falta. Sin fila de perfil: "Falta: guardar el perfil".
- **Aceptación:** pedir con el perfil incompleto lista cada faltante; el doble envío no pisa; solo administrador; el comercio sale de la sesión.
- **Verificación:** `npx vitest run src/lib/proveedor src/app/api/portal-proveedor/perfil`.

### T09 — Superadmin: verificación

- **Archivos:** `src/app/api/admin/tenants/route.ts` y su test, `src/app/api/admin/tenants/[id]/route.ts` y su test, `src/app/api/admin/tenants/[id]/verificacion/route.ts` y su test.
- **Qué:** el listado filtra "Pendientes de verificación" en SQL antes de paginar y marca "Verificado"; la ficha trae logo, perfil y estado de verificación; `PATCH { accion: VERIFICAR | RECHAZAR | QUITAR, observacion? }` con transición condicional, motivo obligatorio al rechazar y quitar, `VerificadoPorUsuarioId` y fechas, auditoría y `notificarDecisionVerificacion`. Solo superadmin. **No** verifica por abrir la constancia: es una acción explícita.
- **Aceptación:** los escenarios "El superadmin verifica" y "Quitar la verificación" (la salida del directorio es inmediata: R5); quitar sin motivo da 400; una acción repetida da 409.
- **Verificación:** `npx vitest run src/app/api/admin/tenants`.

### T10 — Superadmin: categorías (alcance, deshabilitar, reasignar) · **G3**

- **Archivos:** `src/app/api/admin/categorias-marketplace/route.ts` y su test.
- **Qué:** CRUD de la lista común; `GET ?Id=&impacto=true` (alcance, o pendientes si ya está deshabilitada); `DELETE ?Id=[&reemplazoId=]` para deshabilitar o rehabilitar (con `&permanente=true` solo si ninguna relación la usa, con `ejecutarBorradoFisico`); `PATCH { Id, accion: "REASIGNAR", reemplazoId }`. Una transacción con **G exclusivo**; el reemplazo se revalida adentro; una sola `updateMany` de relaciones; avisos **después** del commit, deduplicados por destinatario; respuesta con `{ rubrosAfectados, comerciosAfectados, comerciosAvisados, comerciosSinAviso }` y auditoría con los ids sin aviso.
- **Aceptación:** los escenarios de A1; **sin cambios parciales** (si falla la actualización de relaciones, la categoría no queda deshabilitada); dos deshabilitaciones simultáneas: la segunda da 409; rehabilitar no toca relaciones; un reemplazo deshabilitado o igual a la categoría da 400.
- **Verificación:** `npx vitest run src/app/api/admin/categorias-marketplace`.

### T11 — Catálogo general (lógica)

- **Archivos:** `src/lib/marketplace/catalogo.ts`, `src/lib/marketplace/catalogoComun.ts` (solo helpers puros, si el tamaño lo pide), `src/lib/marketplace/catalogo.test.ts`.
- **Qué:** `armarCatalogoGeneral()` con el ítem de dos formas (`relacion: "CLIENTE" | "NO_CLIENTE"`): cliente = `ItemCatalogo` de siempre, **sin exigir categoría**; no cliente = publicaciones `PUBLICA` de proveedores visibles (R1), **con categoría válida**, sin `precio*` salvo `precioReferencia` si `LISTA_POR_DEFECTO`, y `stock { tipo, texto }` binario. Excluye a los proveedores que bloquearon a la tienda (F2). Filtros: categoría, proveedor, marca por nombre, "Solo mis proveedores", "Entregan en mi zona". `armarCatalogo` y sus contratos no cambian.
- **Aceptación:** **R3 con claves anidadas** (`Object.keys` de `item`, de `item.stock` igual a `["texto", "tipo"]`, de `proveedor` y de `unidadVenta`; `JSON.stringify` sin precio ni cantidad con `OCULTOS`); un cliente ve lo suyo; sin categoría válida, el producto no sale para quien explora y sí para el cliente; `BLOQUEADO` no aparece.
- **Verificación:** `npx vitest run src/lib/marketplace`.

### T12 — Explorar proveedores y página del proveedor (rutas)

- **Archivos:** `src/app/api/marketplace/proveedores/route.ts` (nuevo) y su test, `src/app/api/marketplace/proveedores/[id]/route.ts` y su test, `src/lib/rateLimit.ts`, `src/lib/validations/directorio.schema.ts`.
- **Qué:** `GET /proveedores` (D9, D10: filtros de texto con mínimo de 2 caracteres, categoría y zona; orden por zona y nombre; tope de 100; `zonaDisponible: false` sin localidad, F4); `GET /proveedores/[id]` deja de dar 404 a un proveedor visible y suma las condiciones de D11 (mínimo, pago aceptado, días fuera de zona, "reparte en tu zona" sin pasar por `fechaParaPedido`, modo de precios), sin campos internos; ambos excluyen a quien bloqueó a la tienda. `exploracionMarketplace` (120 por minuto por usuario) en la lista, no en `[id]`.
- **Aceptación:** los escenarios "Directorio con zona", "Verificado pero sin aparecer", "Proveedor sin verificar", "Un proveedor no ve el directorio" (403) y R5/R6/R7; **dos proveedores (visible y no visible) y dos tiendas (cliente y no cliente)**; `429` al pasar el límite; la respuesta de `[id]` no trae `DepositoPedidosId` ni listas.
- **Verificación:** `npx vitest run src/app/api/marketplace`.

### T13 — Catálogo general (ruta)

- **Archivos:** `src/app/api/marketplace/productos/route.ts` y su test, `src/lib/validations/directorio.schema.ts` (la consulta de productos).
- **Qué:** `GET /api/marketplace/productos` es una ruta fina sobre `armarCatalogoGeneral()`: valida la consulta (24 por defecto y máximo 100; `q` de al menos 2 caracteres), aplica el límite compartido y no lee nada por su cuenta.
- **Aceptación:** `/catalogo` sigue idéntico; R6 (403 a un proveedor); los filtros de D12; el límite comparte la clave con la lista de proveedores.
- **Verificación:** `npx vitest run src/app/api/marketplace`.

## Tanda 3 — pantallas, base propia, E2E y cierre

### T14 — Pantallas del proveedor: perfil y categorías

- **Archivos:** `src/components/portal-proveedor/PerfilComercialForm.tsx` y su test, `usePerfilProveedor.ts`, `src/components/portal-proveedor/categorias/` (nuevo, con test), `src/app/(dashboard)/portal-proveedor/categorias/page.tsx`, `src/lib/permissions/routePermissions.ts`.
- **Qué:** el bloque "Directorio del Marketplace" (estado, lo que falta, "Pedir verificación", "Aparecer en el directorio", "Precios para quienes no son clientes") y la tabla de rubros con su categoría, la marca "Categoría deshabilitada: elegí otra" y "Sin categoría" deshabilitado con el motivo cuando hay publicaciones públicas. La ruta usa el permiso `publicaciones:page`.
- **Aceptación:** cada estado de verificación; los mensajes de A2; la guarda de rutas del menú sigue pasando.
- **Verificación:** `npx vitest run src/components/portal-proveedor/PerfilComercialForm.test.tsx src/components/portal-proveedor/categorias src/lib/permissions`.

### T15 — Pantallas del proveedor: publicaciones (cierre espera T05)

- **Archivos:** `ConfiguracionPublicacionForm.tsx`, `PublicacionesCRUD.tsx`, `usePublicaciones.ts`, `configuracion.ts` (en `src/components/portal-proveedor/publicaciones/`), con sus tests.
- **Qué:** la tercera opción "Pública" con su aviso (D5) para que editar no pise `PUBLICA`; badge "Pública"; acción masiva "Hacer pública"; el aviso `SIN_CATEGORIA` con el enlace a categorías.
- **Aceptación:** editar una publicación `PUBLICA` conserva el valor; el masivo muestra el rechazo completo si falta una categoría; sin esto no se cierra la spec.
- **Verificación:** `npx vitest run src/components/portal-proveedor/publicaciones`.

### T15B — Pantalla: baja de rubro con productos públicos

- **Archivos:** `src/components/rubros/RubroCRUD.tsx` (y su test), `src/components/rubros/BajaRubroModal.tsx` y su test.
- **Qué:** al recibir el 409 `RUBRO_CON_PRODUCTOS`, el diálogo con los activos, las acciones (mover todos, elegir cuáles mover y resolver el resto, dar de baja todos, cancelar; en "mover" se puede pasar los públicos a solo clientes; ningún activo queda sin resolver), selector de destino con los rubros sin categoría deshabilitados para los públicos, resumen de cantidades por destino/acción antes de confirmar, recarga y reconfirmación ante `CAMBIO_EL_RUBRO` y aviso ante `PRODUCTOS_CON_RESERVAS`; en la baja masiva, consulta previa del impacto y bloqueo con la lista de rubros a resolver de a uno. Sin cambios para una tienda.
- **Aceptación:** cada acción llama a la ruta con `cantidadConfirmada`; cancelar no escribe nada; un 409 por cantidad distinta recarga el diálogo con la cantidad nueva; la masiva no arranca con rubros afectados.
- **Verificación:** `npx vitest run src/components/rubros`.

### T16 — Pantallas del superadmin

- **Archivos:** `src/app/(superAdmin)/admin/tenants/page.tsx`, `src/app/(superAdmin)/admin/tenants/[id]/page.tsx`, `src/app/(superAdmin)/admin/categorias-marketplace/page.tsx`, `src/components/admin/` (bloque de verificación y reasignación), con tests.
- **Qué:** el filtro "Pendientes de verificación" y la marca "Verificado"; el bloque de verificación con **"Ver constancia en ARCA"** y **"Copiar CUIT"** (la URL se verifica en esta tarea contra el sitio oficial vigente; si no admite el CUIT por parámetro, abre el sitio y se copia el CUIT) y los botones Verificar, Rechazar y Quitar con motivo; el CRUD de categorías con el alcance antes de deshabilitar, la elección de reemplazo y los pendientes.
- **Aceptación:** abrir la constancia **no** cambia el estado; el alcance se muestra antes de confirmar; el resultado informa avisados y sin aviso.
- **Verificación:** `npx vitest run "src/app/(superAdmin)" src/components/admin`.

### T17 — Pantallas de la tienda: pestañas, explorar y página del proveedor

- **Archivos:** `src/app/(dashboard)/compras/marketplace/proveedores/page.tsx` y su test, `src/components/marketplace/ExplorarProveedores.tsx` (nuevo, con test), `PaginaProveedor.tsx`, `PerfilProveedorCard.tsx`.
- **Qué:** dos pestañas, **"Mis proveedores"** (`MisProveedores`, sin cambios) y **"Explorar proveedores"** (`?tab=explorar`); filtros de texto, categoría y "Entregan en mi zona" (deshabilitado sin localidad, con el aviso de cómo cargarla); la tarjeta con zona, mínimo y estado del vínculo; la página del proveedor para quien no es cliente con las condiciones de D11 y "Solicitar ser cliente" (el flujo de solicitud existente); manejo del 429 sin vaciar la lista. La etiqueta del menú "Mis proveedores" **no cambia**.
- **Aceptación:** las dos pestañas; el aviso de localidad; "Solicitar ser cliente" crea la solicitud; `Sidebar.test.tsx` sigue igual.
- **Verificación:** `npx vitest run src/components/marketplace "src/app/(dashboard)/compras/marketplace/proveedores" src/components/dashboard/Sidebar.test.tsx`.

### T18 — Pantallas de la tienda: catálogo general e inicio

- **Archivos:** `src/components/marketplace/CatalogoGeneral.tsx` y `TarjetaProductoPublico.tsx` (nuevos, con tests), `src/app/(dashboard)/compras/marketplace/productos/page.tsx`, `src/app/(dashboard)/compras/marketplace/page.tsx`, `src/components/marketplace/InicioMarketplace.tsx`.
- **Qué:** el catálogo general (D12) con la tarjeta de no cliente ("Pedí ser cliente para ver precios" o "Precio de referencia", "Disponible" o "Sin stock", "Solicitar ser cliente", sin carrito); el inicio (D13): buscador, "Mis proveedores", "Proveedores que reparten en tu zona" (hasta 8) y el acceso a explorar. `Catalogo` y `TarjetaCatalogo` (clientes) no cambian.
- **Aceptación:** las tres formas de precio y las dos de stock; sin botón de carrito para un no cliente; el inicio no rompe `page.test.tsx`.
- **Verificación:** `npx vitest run src/components/marketplace "src/app/(dashboard)/compras/marketplace"`.

### T19 — Migración en base propia y concurrencia · **G2**

- **Archivos:** ninguno nuevo (lo ejecuta el Líder).
- **Qué:** verificar **inequívocamente** el destino de la conexión (sin imprimir la URL) y que no es la base compartida; aplicar la migración con `node --env-file=.env node_modules/prisma/build/index.js migrate deploy`; correr `CATMKT_DB_TESTS=1 npx vitest run src/lib/marketplace/categorias.concurrent.test.ts` (serial). Nunca `migrate reset` ni `db push`. Tras aplicar, reiniciar `next dev`.
- **Pre-chequeo de datos (solo lectura, 23/12/2026):** contar perfiles con `DiasEntregaFueraZona = 0` y listarlos con Albano; si existen, la conversión a `null` es una decisión a aprobar antes de aplicarla (no se infiere que un 0 haya sido elección del proveedor).
- **Aceptación:** la migración aplicada sin tocar datos existentes; los escenarios de la tabla de concurrencia del plan en verde contra PostgreSQL real.
- **Verificación:** `npx prisma migrate status` contra esa base.

### T20 — E2E: fase 14 y suite completa · **G2**

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts` (14.41 en adelante), `e2e/journey/README-fase-14.md`.
- **Qué:** el superadmin verifica al proveedor de prueba; el proveedor activa "Aparecer en el directorio", relaciona un rubro con una categoría y hace pública una publicación; una tercera tienda sin vínculo lo encuentra, ve las condiciones y solicita ser cliente; el proveedor bloquea a la tienda y deja de aparecerle; y la baja de un rubro con productos públicos (el diálogo, mover a otro rubro con categoría y verificar que la tienda sigue viendo los productos). Después, la suite completa.
- **Aceptación:** la fase 14 en verde dos veces seguidas y la suite completa en verde, con la base propia verificada.
- **Verificación:** `npx playwright test e2e/journey/13-portal-proveedores.spec.ts --project=chromium --workers=1`, y la suite completa.

### T21 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/modules/portal-proveedor.md`, `docs/modules/` del superadmin, `docs/TESTING.md`, `Specs/README.md`, `Specs/portal-proveedores/README.md`, `Specs/portal-proveedores/directorio-verificacion/` (estado).
- **Qué:** las rutas nuevas y sus permisos; el ítem del roadmap pasa al CHANGELOG; el documento del portal; el estado de la spec a 🟢 Implementada **después** de las verificaciones de abajo y de que Albano incorpore a la spec lo que se le comunicó.
- **Aceptación:** `pnpm test` (con el protocolo; si reaparecen los tests de interfaz inestables, se informan aparte y no se declara la suite aprobada sin explicarlos), `npx tsc --noEmit`, `npx eslint src --quiet`, la fase 14 y la suite E2E completa.
- **Verificación:** las de la aceptación.

## Cierre en entorno local aislado (24/12/2026)

Base y servicios de Supabase locales, datos sintéticos, copia del árbol sin las credenciales compartidas. **Nada se aplicó ni se probó contra la base compartida.**

| Verificación | Resultado |
|---|---|
| Vitest, `tsc`, `eslint` | 11247 pasaron, 184 salteados, 0 fallaron (`--maxWorkers=4`; con los procesos por defecto, en este equipo se cerraron 11 y hubo 3 demoras de más de 5 s). `tsc` y `eslint` sin errores |
| Migraciones | 19 pendientes aplicadas con `migrate deploy` sobre la base local; estado al día (46) |
| Concurrencia real | 165/165 (categorías 4, baja de artículos 8, transferencias 11, pedidos 43, caja 58, fiscal 41) |
| E2E SPEC 14 (`e2e/journey/14-directorio-verificacion.spec.ts`, 14.41–14.46) | 6/6, dos corridas seguidas |
| E2E suite completa | 266 pasaron, 3 fallaron, 1 salteado, 6 no corrieron. Repetidas las fases 8 y 13: la 13 pasó entera; la 8 falla en el 8.35 |
| Fase 8 con ajuste solo local en `e2e/fixtures/pagos.ts` | 26/26 |

**8.35, preexistente:** `cajaAbierta` lee el cuerpo de una respuesta que el navegador ya descartó (`Network.getResponseBody`). El archivo es el de master y no se cambió.

**Desvío de T20:** la fase quedó en un archivo propio y no dentro de `13-portal-proveedores.spec.ts`. Usa los dos comercios existentes; no crea una tercera tienda (explora la tienda E2E después de cancelar su vínculo).

**Pendiente antes de 🟢:**
- Aplicar `20261223120000_directorio_verificacion` en la base compartida (Albano) y el pre-chequeo de `DiasEntregaFueraZona = 0`.
- Comunicar a Albano la regla de transferencias y el `FOR SHARE` agregado en `enviarTransferencia`.
- ~~Texto de precios ocultos~~ resuelto el 24/12/2026 (spec 1.3.0): `motivoSinReferencia` en el catálogo general. Tests de `marketplace` 1329 pasaron, 4 salteados; `tsc` y `eslint` sin errores; E2E 14.41–14.46 6/6. La suite completa y Vitest completo no se repitieron después de este cambio.
- ~~Página del proveedor sin las publicaciones públicas (D11)~~ resuelto el 25/12/2026 (T23, spec 1.3.1).

## T23 — Productos públicos en la página del proveedor (25/12/2026)

`ProductosPublicosProveedor` usa el catálogo general filtrado por proveedor (`/api/marketplace/productos?proveedorId=`): sin consulta ni reglas nuevas. La tarjeta abre ahí la solicitud; desde el catálogo se puede volver.

Verificado en local: tests de `marketplace` (incluidos los de la pantalla), `tsc` y `eslint` sin errores; E2E 14.41–14.46 6/6 en dos corridas. **Pendiente al final, después de las mejoras visuales:** suite E2E completa y Vitest completo.

## T24 — UX y navegación del Marketplace (25/12/2026)

Sin cambios de reglas ni de rutas. Inicio: cada acceso junto a lo que abre (D13); estado vacío que lleva a explorar. Título "Proveedores del Marketplace" y "Ficha del proveedor". Las subpantallas marcan su ítem del menú y la ruta superior las nombra. `estados.tsx` (vacío y error) compartido; botón "Agregar" sin recorte. La etiqueta del menú "Mis proveedores" no cambió (T17).

Verificado en local: tests focalizados, `tsc`, `eslint`, E2E 14.41–14.46 y capturas en 1366 y 390 px. **Pendiente al final, con la aprobación visual:** suite E2E completa (la fase del portal usa estas pantallas) y Vitest completo.

## T25 — Sección Marketplace, insignia de verificado y encabezado (25/12/2026)

Spec 1.4.0. Aceptación: (1) el menú muestra `Marketplace` con sus tres ítems y Artículos ya no los tiene; (2) la insignia aparece solo con `VERIFICADO`; (3) a 1366 px la ruta superior no se pisa con el buscador.

Verificado en local: tests de navegación, permisos, verificación y marketplace; `tsc`, `eslint`, E2E 14.41–14.46 (6/6) y el encabezado medido a 1024, 1280, 1366 y 1920 px sin superposición (la ruta se acorta si no entra; `HeaderParts.tsx`). **Pendiente al final:** suite E2E completa y Vitest completo.

## Cierre (26/12/2026)

Entorno local aislado (PostgreSQL y Supabase Auth en Docker, datos sintéticos), sobre `Varela-features-v1` con `origin/master` en `748b851`. Auditoría `AUD-PROV-011-FINAL` (Antigravity): GO para la batería, sin P0.

| Verificación | Resultado |
|---|---|
| `prisma validate` y `prisma generate` | Sin errores |
| `tsc --noEmit` y `eslint src --quiet` | Sin errores |
| Vitest completo (`--maxWorkers=4`) | 593 archivos: 11278 pasaron, 184 salteados, 0 fallaron |
| Concurrencia en PostgreSQL local | 165/165; 46 migraciones, base al día |
| `npm run build` | Correcto (216 páginas), con un aviso de trazado de Turbopack en `api/admin/imagenes-cache` |
| Playwright, los 276 tests (Chromium, un worker, `next dev`) | 275 pasaron, 1 salteado (5.10), 0 fallaron (25,5 min), **con tres ajustes de tests aplicados solo en la copia local** |

**Sin esos ajustes fallan cuatro tests, igual en `origin/master` puro** (reproducido en una copia aparte): 8.35 (`e2e/fixtures/pagos.ts`, `cajaAbierta`), 13.15 y el que arrastra al dejar la caja cerrada (`12-viaje-completo.spec.ts`, `irACaja`) y 12.7 (`11-analiticas.spec.ts`). Los dos primeros esperan la respuesta de `/api/caja` antes de navegar y toman la de la pantalla anterior, que Chromium descarta; el ajuste fue `page.goto("about:blank")` antes de esperarla. El 12.7 compara `167.64000000000001 <= 167.64` (suma en coma flotante de Analíticas); el ajuste fue una tolerancia de 0,0005. El repositorio no se modificó.

**Otras corridas, también reales:** en `next dev` hubo una con 3 fallos porque el servidor dejó de reconocer rutas existentes (404 en `vincular/[token]`, `tenants/[id]/verificacion` y el PDF público; poca memoria libre). Contra el build de producción: 270 pasaron, 2 fallaron (8.33 necesita la balanza simulada, que no existe en producción; 7.31 escribió antes de que la pantalla respondiera), 1 salteado y 3 no corrieron. La suite se ejecuta en `next dev`.

**Base de prueba (26/12/2026):** migración aplicada con `migrate deploy` (sin perfiles con `DiasEntregaFueraZona = 0`). Resultados de los E2E en [TESTING.md](../../../docs/TESTING.md).

### Riesgos residuales y hallazgos ajenos a la spec

- `api/precios/actualizar-masivo` actualiza costos sin `orderBy` (preexistente).
- Las cuatro fragilidades E2E de arriba (preexistentes).
- El directorio ordena en memoria antes de paginar: revisar si los verificados llegan a miles.
- `URL_CONSTANCIA_ARCA` sin verificar contra el sitio externo.
- "Resolver productos" en un rubro eliminado con solo productos inactivos avisa "Sin productos activos" (cosmético).
- Antecedente de demoras de 5 s en `Sidebar.test.tsx` y `BuscarProveedorModal.test.tsx`: no aparecieron en la corrida completa de cierre.
- Vitest con los procesos por defecto cerró procesos en este equipo; se corre con `--maxWorkers=4`.

### Para Albano: aplicar la migración

1. Confirmar que estén aplicadas, en este orden: `20261223120000_transferencias_stock`, `20261223180000_medios_pago`, `20261224150000_gestion_comprobantes` y `20261224210000_politica_autorizacion_fiscal`. `20261223120000_directorio_verificacion` comparte el prefijo con la de transferencias y no toca las mismas tablas.
2. Respaldo de la base.
3. Solo lectura: `SELECT count(*) FROM "PerfilProveedor" WHERE "DiasEntregaFueraZona" = 0;`. Si da más de 0, avisar: ese valor pasa a leerse "entrega en el día"; no se convierte ningún dato.
4. `npx prisma migrate status` contra la base correcta y después `npx prisma migrate deploy`. Nunca `reset`, `migrate dev` ni `db push`. Si Prisma propone un reset, detenerse.
5. Comprobar con `migrate status` y abrir el Marketplace con una tienda.

La migración es aditiva: dos enums, el valor `PUBLICA`, columnas e índice en `PerfilProveedor` y las tablas `CategoriaMarketplace` (13 filas) y `RubroCategoriaMarketplace`. Va antes de desplegar este código.

**Cambios transversales:** baja de rubros (`409 RUBRO_CON_PRODUCTOS`) y de productos (reservas y transferencias en camino); `Articulo FOR SHARE / FOR NO KEY UPDATE` en pedidos, compras y `enviarTransferencia`; menú (`Sidebar`, `SidebarParts`), ruta superior y encabezado (`DashboardHeader`, `HeaderParts`).

**Ampliaciones sobre la spec 1.1.0:** 1.2.0 (baja con transferencias), 1.3.0 ("Precio no disponible"), 1.3.1 (lista pública en la ficha), 1.4.0 (insignia y sección Marketplace) y 1.4.1 (ruta superior). Además, las del plan en "Comunicar a Albano".
