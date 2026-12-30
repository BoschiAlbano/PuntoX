# 🧪 Testing — PuntoX

**Actualizado:** 29 de diciembre de 2026

PuntoX tiene dos suites: **Vitest** (unitarios e integración, junto al código) y **Playwright** (E2E del viaje completo del usuario).

| Suite | Estado | Dónde |
|---|---|---|
| Vitest | 🟢 **Cierre de SPEC-CALLE-002, parte 2 (30/12/2026):** 13126 pasaron, 269 salteados y 0 fallaron (712 archivos, en dos mitades). **Cierre de SPEC-CALLE-003 (29/12/2026):** 13000 pasaron, 258 salteados y 0 fallaron (704 archivos, en dos mitades). **Cierre de SPEC-CALLE-002, parte 1 (28/12/2026):** 12859 pasaron, 247 salteados y 0 fallaron (695 archivos, en dos mitades). **Cierre de SPEC-CALLE-001 (28/12/2026):** 12688 pasaron, 239 salteados y 0 fallaron (673 archivos, con `--maxWorkers=4`). **Cierre de SPEC-PREC-001 (28/12/2026):** 12477 pasaron, 239 salteados y 0 fallaron (658 archivos, con `--maxWorkers=4`). **Cierre de SPEC-PROV-013 (27/12/2026):** 12254 pasaron, 209 salteados y 0 fallaron (656 archivos, con `--maxWorkers=4`). **Cierre de SPEC-PROV-012 (26/12/2026):** 11870 pasaron, 193 salteados y 3 fallaron en la corrida completa: 2 por el límite de 5 s con la máquina cargada (`ProductoForm.articuloBase`) y 1 por no declarar el lock nuevo en `lock.test.ts`, ya corregido; repetidos los dos archivos, 31/31 (11471 al cierre de SPEC-ART-001; 10677 al de SPEC-FISC-005; 10584 al de SPEC-FISC-004; 10446 al de SPEC-PAGO-001; 10309 en la Etapa B de SPEC-VENT-002; 10238 al cierre de SPEC-STOCK-001; 1 falló por el límite de 5 s con la máquina cargada, `BuscarProveedorModal`, y sola pasa 3/3; 10110 al de SPEC-STOCK-002; 9942 al de la Etapa A de SPEC-VENT-002; 8961 al cierre de SPEC-PROV-008, 8224 al cierre de SPEC-COMP-003, con la caracterización de la NC antes de moverla al núcleo; 7982 al cierre de SPEC-PROV-007, 7562 al cierre de SPEC-PROV-006, 7206 al cierre de SPEC-PROV-005, en 413 archivos y 115 salteados; 6519 al cierre de SPEC-PROV-004, 6126 al de SPEC-PROV-003 y 5497 al de SPEC-CTA-001) | `src/**/*.test.ts(x)` |
| Playwright — fases 0 a 18 | 🟢 **Cierre de SPEC-CALLE-002, parte 2 (30/12/2026):** 327 tests en una sola corrida de 1,5 h: 326 en verde y 1 salteado (5.10), con "Zona test" en pausa y restaurada al terminar. La fase 18 suma 4 tests (18.16 a 18.19). **Cierre de SPEC-CALLE-003 (29/12/2026):** 323 tests, corridos en tandas: 322 en verde y 1 salteado (5.10). El 15.9 falló en la primera corrida y al repetirlo solo (3 de 8): Playwright desplazaba la página porque el botón todavía se movía, y eso cerraba el menú. Corregido el test, 16/16, y la fase 15 completa, 11/11. La fase 18 suma 3 tests. **Cierre de SPEC-CALLE-002, parte 1 (28/12/2026):** 320 tests, corridos en tandas: 319 en verde y 1 salteado (5.10). El 15.9 falló en la primera corrida por un defecto real en celular (una tabla ancha corría la pantalla), se corrigió en `CrudPageTabs` y la fase 15 pasó completa. La fase 18 suma 5 tests. **Cierre de SPEC-CALLE-001 (28/12/2026):** 315 tests en la suite completa (1,4 h): 314 en verde, 1 salteado (5.10) y 0 fallaron. La fase 18 es nueva (8 tests). **Cierre de SPEC-PREC-001 (28/12/2026):** 292 tests en la suite completa (1,3 h): 288 en verde, 1 salteado (5.10), falló el 15.9 y 2 no corrieron. Era un defecto real en celular: los títulos largos ensanchaban la tabla de Comunicados. Corregido, la fase 15 pasó 11/11 y la 17, 7/7. La fase 17 es nueva (7 tests). **Cierre de SPEC-PROV-013 (27/12/2026):** los 300 tests cubiertos en tres corridas: 299 en verde y 1 salteado (5.10). En la completa (51,1 min) pasaron 245, falló el 14.12 (la lista cerrada de campos del catálogo no tenía los dos nuevos) y 38 de la fase 14 no corrieron; corregido el test, la fase 14 pasó 55/55 (23,4 min). Los 15 sin sesión, en verde. La fase 16 es nueva (11 tests). **Cierre de SPEC-PROV-012 (26/12/2026):** suite completa con 288 en verde, 1 salteado (5.10) y 0 fallos (289 tests, 1,1 h), con la fase 15 nueva (11 tests). **Cierre de SPEC-ART-001 (26/12/2026):** 277 en verde, 1 salteado (5.10) y 0 fallos, en dos corridas: las fases con el ingreso (263 tests, 1,1 h) y los 15 sin sesión (43 s). La fase 4 suma 4.14 y 4.15 (base común de artículos). **Cierre de SPEC-FISC-005 (24/12/2026):** suite completa con 269 en verde, 1 salteado (5.10) y 0 fallos (1,0 h; 270 tests). **Cierre de SPEC-FISC-004 (24/12/2026): 268 pasaron, 1 salteado (5.10) y 1 falló** (59,8 min; 270 tests): el 8.32 leía tarde una respuesta; corregido, la fase 8 pasó 26/26. **Etapa B de SPEC-VENT-002 (23/12/2026): 244 pasaron, 1 salteado (5.10) y 1 falló** (55,6 min; 246 tests): el 4.13 no pasó del inicio de sesión en 25 s; repetida la fase 4 completa, 13/13. **Cierre de SPEC-STOCK-001 (23/12/2026):** los 245 tests cubiertos en dos corridas (la primera se cortó a mitad de la fase 14 al cerrarse la sesión): 244 en verde y 1 salteado (5.10). En la primera falló el 10.18, que contaba 17 módulos y ahora hay 18; se corrigió el test y se repitieron enteras las fases 10 y 14 (68/68). **Cierre de SPEC-STOCK-002 (23/12/2026): 243 pasaron, 1 salteado (5.10), 0 fallaron** (55,7 min). **Cierre de la Etapa A de SPEC-VENT-002 (22/12/2026): 243 pasaron, 1 salteado (5.10), 0 fallaron** (56,2 min; 244 tests), con la base por el puerto 5432. **Cierre de SPEC-PROV-009 (22/12/2026):** la fase 14 suma la recepción en la tienda (14.34 a 14.40, con su preparación y limpieza: contar sin caja, confirmar en reparto, parcial con NC y "Registrar nota de crédito", "Registrar pago" una vez, diferencia por rotura aceptada con NC y artículos asociados; 55 tests en la fase): **55/55 en dos corridas** (41,8 y 39,1 min); `e2e/journey/` pasa a **240 tests**. Corrida completa con la base de prueba lenta (~300 ms por consulta): 143 pasaron, 12 fallaron y 85 no corrieron (1,1 h), todos los fallos en las fases 4 a 12 y por tiempo; repetidas esas fases, 92 pasaron, 5 fallaron y 24 no corrieron, otra vez por tiempo. Albano cerró la spec con estos resultados (ver [ROADMAP](ROADMAP.md), "Retoques de SPEC-PROV-009"). **Cierre de SPEC-PROV-008 (18/12/2026):** la fase 14 suma las entregas (14.27 a 14.33, con su preparación y limpieza: carga con dos pedidos y su hoja, "Salió", entrega con cobro en efectivo y factura "Pagada" en la tienda, parcial con Nota de Crédito, cierre automático, entrega en el local y anular; 46 tests en la fase): **46/46 dos veces seguidas (21,8 y 22,2 min)**, antes de las últimas correcciones; `e2e/journey/` pasa a **231 tests**. Corrida completa, con las correcciones: 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26. **Cierre de SPEC-COMP-003 (17/12/2026):** la fase 8 suma la devolución de un presupuesto (D16: presupuesto en efectivo, devolución de 1 unidad, "Devuelto: 1 de N", link público con "Documento no válido como factura", stock espejo y el límite de lo que queda; 8.24 a 8.29, 16 tests en la fase): **16/16 dos veces seguidas (6,3 min cada una)**; `e2e/journey/` pasa a **222 tests**. Corrida completa: **230 pasaron, 1 salteado, 1 falló y 6 no corrieron (57,2 min): el 12.11 de Analíticas esperaba ventas netas sin restar las devoluciones (el test sumaba solo la NC como crédito); corregido el test, la fase 12 completa pasó 14/14**. **Cierre de SPEC-PROV-007 (17/12/2026):** la fase 14 suma los pasos de zonas de reparto y fecha de entrega (14.22 la zona con la localidad de la tienda, 14.23 la configuración y la vista previa, 14.24 el texto del carrito y el pedido con fecha y zona, 14.25 "Reparte en tu zona", 14.26 el retiro, y la limpieza del reparto, que borra la zona y restaura la configuración; 37 en total): **37/37 dos veces seguidas (13,3 y 13,1 min)**; `e2e/journey/` pasa a **216 tests**. Corrida completa: 🟢 **230 pasaron, 1 salteado, 0 fallaron (55,0 min)**. **Cierre de SPEC-PROV-006 (16/12/2026):** la fase 14 suma 4 tests de la venta del pedido (14.20 "Generar venta", 14.21 "Volver a reservar", y su preparación y limpieza; 30 en total) y pasó **30/30 dos veces seguidas**; `e2e/journey/` pasa a **209 tests**. Corrida completa: (suite E2E completa: 223 pasaron, 1 salteado, 0 fallaron, 52,9 min). **Corrida completa de cierre de SPEC-PROV-005 (16/12/2026): 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones.** La fase 14 suma 7 tests de pedidos con reserva (14.15 a 14.19, la preparación y la limpieza; 26 en total) y pasó **26/26 dos veces seguidas** (7,4 y 7,5 min, 16/12/2026); `e2e/journey/` pasa a **205 tests**. 🟢 **Corrida completa anterior (15/12/2026, cierre de SPEC-PROV-004, 47,2 min): 203 pasaron, 1 salteado, 1 falló y 8 no corrieron** por la serie: el 4.5 no pasó del login del fixture en 25 s (demora de carga); **repetida la fase 4 completa: 13/13**. La fase 14 suma 5 tests de publicaciones y catálogo (19 en total). **Corrida anterior (15/12/2026, cierre de SPEC-PROV-003, 44,5 min): 196 pasaron, 1 salteado, 2 fallaron y 9 no corrieron** por la serie: el 10.18 esperaba 16 módulos y la tienda ahora ve "Marketplace" (cambio esperado) y el 12.5c repetía un GET sin el header `x-sucursal-id` (fragilidad del test); corregidos los dos, **las fases 10 y 12 completas pasaron 27/27**. La **fase 14** (`13-portal-proveedores.spec.ts`, 14 tests) es nueva: usa el segundo comercio de prueba "Proveedor E2E PuntoX" (tipo proveedor, usuario `admin_prov_e2e`), que el `global-setup` crea si no existe (necesita `SA_PASSWORD` real en `.env.e2e`), y deja la tienda E2E con el CUIT `30-71500001-2` y el vínculo aprobado; la spec 9 la completa con los pedidos. Antes: 153 pasaron, 1 salteado, 0 fallaron (33,6 min, 03/12/2026). Desde SPEC-CAJA-002 (11/12/2026) la fase 7 tiene 25 tests (+14). **Corrida del 14/12/2026 (cierre de SPEC-CTA-001): 173 pasaron, 1 salteado y 2 fallaron por tiempo de carga** (7.12 `/caja` tardó más de 30 s y el "Corrige a" de la ND más de 5 s), **18 no corrieron** por la serie de la fase 7; repetidas las fases 7 y 8 completas: 36/36 (la fase 5 y la 8 en la corrida focal: 26 pasaron). La anterior, del cierre de SPEC-PROV-002, fue de 187 pasaron, 1 salteado (41,6 min), y la de SPEC-FISC-003, de 183 pasaron, 1 salteado (40,2 min). La fase 2 tiene 17 tests (+2: 2.16 y 2.17), la fase 5, 17 (+3: 5.12 a 5.14), la fase 7, 26, la fase 8, 10 (+3: 8.21 a 8.23) y la fase 10, 13 (+1: 10.18); la fase 14, 30 (+7 de SPEC-PROV-005 y +4 de SPEC-PROV-006): **209 tests** en `e2e/journey/` (incluye `auth/login-completo.spec.ts`) | `e2e/journey/`, `e2e/auth/login-completo.spec.ts`, `e2e/global-setup.ts` |
| SPEC-PROV-011, entorno local aislado (26/12/2026) | Vitest 11278 pasaron, 184 salteados, 0 fallaron (`--maxWorkers=4`); `tsc`, `eslint` y build sin errores; concurrencia 165/165; Playwright 275 pasaron, 1 salteado, 0 fallaron, con tres ajustes de tests solo locales (4 fragilidades preexistentes de master) | [task.md](../Specs/portal-proveedores/directorio-verificacion/task.md) |
| SPEC-PROV-011, base de prueba (26/12/2026) | Con la baja por `PATCH` corregida: Vitest 11284 pasaron, 184 salteados, 0 fallaron. Playwright (276 tests, sin ajustes): 264 pasaron, 1 salteado (5.10), 1 falló y 10 no corrieron por ese fallo (1,1 h). El 12.7 compara 661,0600000000001 con 661,06 (suma en coma flotante del test); con una tolerancia temporal de 0,0005, no commiteada, la fase 12 pasó 14/14 | [task.md](../Specs/portal-proveedores/directorio-verificacion/task.md) |
| Concurrencia PostgreSQL (caja) | 🟢 **58/58 en 13,1 min** (24/12/2026, cierre de SPEC-PAGO-001, con autorización de Albano) (32 de SPEC-CAJA-001 y 26 de SPEC-CAJA-002); salteados sin `CAJA_DB_TESTS=1` | `src/lib/caja/caja.concurrent.test.ts` |
| Concurrencia PostgreSQL (calle, rendiciones y pedidos) | 🟢 Cargas y entregas en el momento (SPEC-CALLE-002, parte 2): **11/11**; rendiciones: **10/10**; la calle: **7/7**; pedidos B2B: **45/45** (30/12/2026, con autorización de Albano). Cierre anterior: Rendiciones de la calle: **10/10**, dos corridas; la calle (SPEC-CALLE-002): **7/7**; pedidos B2B: **44/45** en 26 min, y el que falló, por un corte de conexión con la base, pasó al repetirlo solo (29/12/2026, cierre de SPEC-CALLE-003, con autorización de Albano); salteados sin `CALLE_DB_TESTS=1` y `PEDIDOS_DB_TESTS=1` | `src/lib/calle/*.concurrent.test.ts`, `src/lib/pedidos/pedidos.concurrent.test.ts` |
| Concurrencia PostgreSQL (cambios de precio) | 🟢 **28/28** en 4,3 min, con hasta 3.000 renglones (28/12/2026, con autorización de Albano); salteados sin `PRECIOS_DB_TESTS=1` | `src/lib/precios/cambios.concurrent.test.ts` |
| Concurrencia PostgreSQL (comunicados) | 🟢 **6/6** en 45 s, tres corridas (26/12/2026, con autorización de Albano); salteados sin `COMUNICADOS_DB_TESTS=1` | `src/lib/comunicados/comunicados.concurrent.test.ts` |
| Concurrencia PostgreSQL (transferencias) | 🟢 **9/9** en 53 s (23/12/2026, con autorización de Albano); salteados sin `STOCK_DB_TESTS=1` | `src/lib/stock/transferencias.concurrent.test.ts` |
| Concurrencia PostgreSQL (pedidos B2B) | 🟢 **42/43 en 21,7 min** (23/12/2026, cierre de SPEC-STOCK-002, por el puerto 5432, con autorización de Albano): suma la sección 11 (4 casos de 3 decimales); falló un caso de "facturar el mismo pedido a la vez" por el 409 genérico de concurrencia, y desde entonces los dos casos aceptan ese aviso (2/2). Antes: **36/39 en 37 min** (22/12/2026, cierre de SPEC-PROV-009, base de prueba lenta, con autorización de Albano): fallan 6 "facturar el mismo pedido a la vez" (dos casos, 409 genérico de concurrencia en lugar de "Este pedido ya fue facturado") y 9d "las dos últimas paradas a la vez" (la segunda recibe 409), por el `lock_timeout` de 5 s con transacciones lentas; pasan con el límite subido a 15 y 60 s. Antes: 35/35 en 21,9 min (18/12/2026, cierre de SPEC-PROV-008) y 24/24 en 451 s (16/12/2026, cierre de SPEC-PROV-006). SPEC-PROV-009 (sección 10): dos y tres "Confirmar recepción" a la vez dejan una sola compra y dos "Registrar pago" del mismo cobro, un solo pago. SPEC-PROV-005 D24 (17 casos, 17/17 en 264 s al cerrarla): último stock con dos pedidos a la vez, venta del POS contra un pedido, cancelar y rechazar liberan, aceptar y cancelar a la vez, reserva nunca negativa. SPEC-PROV-006 D18 (7 casos): dos y tres facturaciones simultáneas del mismo pedido dejan una venta, la tarea de reservas corrida dos veces a la vez libera una vez, y una venta que falla (en `alConfirmar`, en `antesDeComprobante`, por las formas de pago o por stock) deja el pedido `PENDIENTE` con su reserva y el stock intacto. Salteados sin `PEDIDOS_DB_TESTS=1`. Usa los comercios propios "PROV-005 concurrencia" (proveedor y tienda) y el usuario `prov005conc_admin`, que se crean la primera vez y se reutilizan; borra sus pedidos al empezar y al terminar | `src/lib/pedidos/pedidos.concurrent.test.ts` |

---

## Comandos

```bash
pnpm test                 # Vitest una vez
pnpm test:watch           # Vitest en modo watch
pnpm test:coverage        # Vitest con cobertura

# E2E: las fases 0 a 18 en orden, un solo worker (comparten datos)
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1
# Una fase
pnpm test:e2e -- e2e/journey/03-productos.spec.ts --project=chromium

# Concurrencia real de caja en PostgreSQL (solo contra una base de prueba aislada, con el .env cargado)
CAJA_DB_TESTS=1 npx vitest run src/lib/caja/caja.concurrent.test.ts
# Concurrencia real de pedidos B2B (idem; con autorización para usar la base de prueba).
# Opcionales: PEDIDOS_DB_INFORME=<archivo> deja el informe completo; PEDIDOS_DB_CONSERVAR=1 no borra los pedidos al terminar
PEDIDOS_DB_TESTS=1 npx vitest run src/lib/pedidos/pedidos.concurrent.test.ts
# Transferencias de stock (idem; con autorización)
STOCK_DB_TESTS=1 npx vitest run src/lib/stock/transferencias.concurrent.test.ts
# Comunicados (idem; con autorización). Carga el .env por su cuenta
COMUNICADOS_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run src/lib/comunicados/comunicados.concurrent.test.ts
# Cambios de precio (idem; con autorización). PRECIOS_DB_RENGLONES cambia el volumen
PRECIOS_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run src/lib/precios/cambios.concurrent.test.ts
pnpm test:e2e:ui          # Interfaz visual
npx playwright show-report
```

Los E2E corren contra la base de Supabase, sobre el comercio de prueba **"Tienda E2E PuntoX"** (que **no usa ARCA**), con las credenciales de `.env.e2e` (no se sube a git; ver `.env.e2e.example`). El puerto 3000 tiene que estar libre o con el servidor de este repo.

---

## Documentación

### Unitarios e integración — [`testing/`](../testing/README.md)

| Documento | Para qué |
|---|---|
| [testing/GUIA.md](../testing/GUIA.md) | Cómo correr, dónde está cada test, infraestructura y convenciones (referencia de tests de API: `src/app/api/marcas/route.test.ts`) |
| [testing/PLAN-TESTING.md](../testing/PLAN-TESTING.md) | Principios y criterios |
| [testing/INFORME-FALLOS.md](../testing/INFORME-FALLOS.md) | Fallos pendientes (hoy, ninguno) |
| [testing/INFORME-VALIDACIONES.md](../testing/INFORME-VALIDACIONES.md) | Hallazgos de los tests de validación de fronteras |
| [testing/SOLUCION-FALLOS.md](../testing/SOLUCION-FALLOS.md) | Historial de correcciones |

### E2E — [`e2e/journey/`](../e2e/journey/README.md)

| Documento | Para qué |
|---|---|
| [e2e/journey/README.md](../e2e/journey/README.md) | **Estado de las fases 0 a 18**, comercio de prueba y cómo correrlas |
| `e2e/journey/README-fase-00.md` a `README-fase-14.md` | Checklist de cada fase y errores de la app que encontró |
| [testing/PLAN-E2E-USUARIO-COMPLETO.md](../testing/PLAN-E2E-USUARIO-COMPLETO.md) | Plan original de las fases (cumplido) |

| Fase | Spec | Tests |
|---|---|---|
| 0 Setup superadmin | `global-setup.ts` | smoke |
| 1 Autenticación | `auth/login-completo.spec.ts` | 10 |
| 2 Configuración de la tienda (incluye 2.16 y 2.17: la tienda no ve lo del proveedor) | `01-onboarding.spec.ts` | 17 |
| 3 Datos maestros | `02-maestros.spec.ts` | 18 |
| 4 Productos | `03-productos.spec.ts` | 13 |
| 5 Clientes (incluye 5.12 a 5.14: plazo de pago y cuentas corrientes) | `04-clientes.spec.ts` | 17 |
| 6 Proveedores | `05-proveedores.spec.ts` | 10 |
| 7 Caja (incluye el bloque "Caja por usuario", 7.17–7.30) | `06-caja.spec.ts` | 26 |
| 8 Ventas (con NC y ND; 8.21 a 8.23: venta a cuenta corriente con plazo y cobro aplicado a la factura; devolución de un presupuesto, SPEC-COMP-003; 8.30 a 8.34: cantidad, peso y balanza simulada, SPEC-VENT-002) | `07-ventas.spec.ts` | 21 |
| 9 Compras | `08-compras.spec.ts` | 2 |
| 10 Empleados y roles (incluye 10.17, permisos fiscales, y 10.18, sin módulos de proveedor en una tienda) | `09-empleados-roles.spec.ts` | 13 |
| 11 Sucursales | `10-sucursales.spec.ts` | 12 |
| 12 Dashboard y analíticas | `11-analiticas.spec.ts` | 14 |
| 13 Viaje completo | `12-viaje-completo.spec.ts` | 18 |
| 14 Portal de proveedores (vínculos 14.1–14.10, publicaciones 14.11–14.14, pedidos con reserva 14.15–14.19, la venta del pedido 14.20 "Generar venta" y 14.21 "Volver a reservar", zonas de reparto y fecha de entrega 14.22–14.26, y entregas 14.27–14.33, más la preparación y la limpieza; usa el segundo comercio "Proveedor E2E PuntoX") y la recepción en la tienda 14.34–14.40 | `13-portal-proveedores.spec.ts` | 55 |
| 15 Seguir proveedores y comunicados (SPEC-PROV-012) | `15-seguir-comunicados.spec.ts` | 11 |
| 16 Promociones (SPEC-PROV-013) | `16-promociones.spec.ts` | 11 |
| 17 Cambios de precio programados (SPEC-PREC-001) | `17-cambios-precio.spec.ts` | 7 |
| 18 Preventa y calle (SPEC-CALLE-001 a SPEC-CALLE-003) | `18-preventa.spec.ts` | 20 |

Los specs sueltos fuera de `e2e/journey/` son smoke tests anteriores a las fases y no forman parte de la verificación.

**Cajero E2E permanente:** el bloque "Caja por usuario" de la fase 7 usa un segundo usuario, `cajero_e2e` (rol "Rol Permanente Cajero E2E": Ventas, Caja, Productos y Clientes, en Casa Central). Una vez que inició sesión o vendió la app no deja borrarlo, así que no se crea uno por corrida: se lo desbloquea y se le pone una contraseña generada al empezar y se lo bloquea al terminar (la contraseña no se guarda en el repo). Ver [README de la fase 7](../e2e/journey/README-fase-07.md).

### Base de datos para los E2E

Desde una PC, conviene que `DATABASE_URL` use el puerto **5432** (modo sesión) con `?connection_limit=5` y sin `pgbouncer=true`. El 22/12/2026, una consulta mínima tardó 65 ms así y unos 300 ms por el 6543. En Vercel va el **6543**. Después de cambiar `.env`, reiniciar `pnpm dev`.

---

## Reglas

1. **Tests de API**: mockear `getAuthContext` y Prisma, usar el `handleError` real; cubrir 403, 400 y el caso feliz.
2. **Rutas sensibles**: fijar su permiso en `src/app/api/permisos-rutas.test.ts`.
3. **Validaciones**: cada schema Zod importante tiene su test de fronteras en `src/test/validation/` (montos máximos, negativos, vacíos, cadenas largas).
4. **E2E**: solo sobre el comercio de prueba; limpiar lo que se crea; los datos que usa otra fase se marcan con ⚠️ en su README.
5. **Un error encontrado por un test** se anota en `testing/INFORME-FALLOS.md` (o en el README de la fase E2E) antes de corregirlo.
6. **Rutas del portal y del Marketplace**: toda ruta nueva de `src/app/api/portal-proveedor` debe llamar a `getAuthContext` con `tipoComercio: "PROVEEDOR"` y toda de `src/app/api/marketplace`, con `"TIENDA"`; la guardia `src/app/api/tipo-comercio-rutas.test.ts` lo controla por archivos (SPEC-PROV-002). Una pieza compartida que se toque suma un test de que una tienda se comporta como antes.
7. **Cuenta corriente de clientes**: todo saldo, vencido y días de atraso sale de `src/lib/cuentaCorriente/` (`estadoDeClientes()` o `leerMovimientosCtaCte()` con `estadoCuentaCorriente()`); ninguna ruta ni pantalla suma `FormaPago` de cuenta corriente por su cuenta. Una pantalla nueva que muestre saldo suma su lectura a `src/lib/resumen/r1.pantallas.test.ts`, que comprueba que todas dan el mismo número (SPEC-CTA-001). Las fechas `@db.Date` (vencimientos) se leen con `fechaDbAString()`, nunca con `fechaArgentina()`.
