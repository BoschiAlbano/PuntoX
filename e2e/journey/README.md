# Journey E2E — Índice de Fases

Este directorio contiene los specs E2E del flujo completo del usuario ("journey") y sus READMEs de control de progreso.

## Estado general

| Fase                            | README                                 | Spec                          | Tests   | Estado                |
| ------------------------------- | -------------------------------------- | ----------------------------- | ------- | --------------------- |
| **0** — Setup SuperAdmin        | [README-fase-00.md](README-fase-00.md) | `global-setup.ts`             | 6 smoke | ✅ Completada         |
| **1** — Autenticación           | [README-fase-01.md](README-fase-01.md) | `auth/login-completo.spec.ts` | 10      | ✅ Completada (10/10) |
| **2** — Configuración de tienda | [README-fase-02.md](README-fase-02.md) | `01-onboarding.spec.ts`       | 17      | ✅ Completada (17/17; el 2.16 y el 2.17 son de SPEC-PROV-002) |
| **3** — Datos maestros          | [README-fase-03.md](README-fase-03.md) | `02-maestros.spec.ts`         | 18      | ✅ Completada (18/18) |
| **4** — Productos               | [README-fase-04.md](README-fase-04.md) | `03-productos.spec.ts`        | 13      | ✅ Completada (13/13) |
| **5** — Clientes                | [README-fase-05.md](README-fase-05.md) | `04-clientes.spec.ts`         | 17      | ✅ Completada (16 + 1 salteado; el 5.12, 5.13 y 5.14 son de SPEC-CTA-001) |
| **6** — Proveedores             | [README-fase-06.md](README-fase-06.md) | `05-proveedores.spec.ts`      | 10      | ✅ Completada (10/10) |
| **7** — Caja                    | [README-fase-07.md](README-fase-07.md) | `06-caja.spec.ts`             | 26      | ✅ Completada (26/26; 11 + 15 de "Caja por usuario": SPEC-CAJA-002 y el 7.24b de SPEC-FISC-003) |
| **8** — Ventas                  | [README-fase-08.md](README-fase-08.md) | `07-ventas.spec.ts`           | 21      | ✅ Completada (21/21; el 8.21 a 8.23 son de SPEC-CTA-001 y el 8.30 a 8.34, de SPEC-VENT-002) |
| **9** — Compras                 | [README-fase-09.md](README-fase-09.md) | `08-compras.spec.ts`          | 2       | ✅ Completada (2/2)   |
| **10** — Empleados y Roles      | [README-fase-10.md](README-fase-10.md) | `09-empleados-roles.spec.ts` | 13      | ✅ Completada (13/13; el 10.17 es de SPEC-FISC-003 y el 10.18, de SPEC-PROV-002) |
| **11** — Sucursales             | [README-fase-11.md](README-fase-11.md) | `10-sucursales.spec.ts`       | 12      | ✅ Completada (12/12; el 11.13 es de SPEC-STOCK-001) |
| **12** — Analytics              | [README-fase-12.md](README-fase-12.md) | `11-analiticas.spec.ts`       | 14      | ✅ Completada (14/14) |
| **13** — Viaje completo         | [README-fase-13.md](README-fase-13.md) | `12-viaje-completo.spec.ts`   | 18      | ✅ Completada (18/18)  |
| **14** — Portal de proveedores  | [README-fase-14.md](README-fase-14.md) | `13-portal-proveedores.spec.ts` | 55 (con su preparación y limpieza) | ✅ Completada (55/55 en dos corridas el 22/12/2026; SPEC-PROV-003 a SPEC-PROV-009) |
| **15** — Seguir y comunicados  | [README-fase-15.md](README-fase-15.md) | `15-seguir-comunicados.spec.ts` | 11 | ✅ Completada (11/11; SPEC-PROV-012) |
| **16** — Promociones | [README-fase-16.md](README-fase-16.md) | `16-promociones.spec.ts` | 11 (con su preparación) | ✅ Completada (11/11; SPEC-PROV-013) |
| **17** — Cambios de precio | [README-fase-17.md](README-fase-17.md) | `17-cambios-precio.spec.ts` | 7 (con su preparación) | ✅ Completada (7/7; SPEC-PREC-001) |
| **18** — Preventa | [README-fase-18.md](README-fase-18.md) | `18-preventa.spec.ts` | 16 (con su preparación) | ✅ Completada (16/16; SPEC-CALLE-001, 002 y 003) |

**Corrida de cierre de SPEC-CALLE-003** (29/12/2026, Chromium, un worker): 323 tests, corridos en tandas: 322 en verde y 1 salteado (5.10). El 15.9 falló en la primera corrida y al repetirlo solo (3 de 8): Playwright desplazaba la página porque el botón todavía se movía, y eso cerraba el menú. Corregido el test, 16/16, y la fase 15 completa, 11/11. La fase 18 suma 3 tests. Para la fase 14 hubo que desactivar un rato "Zona test", una zona de reparto cargada a mano en el proveedor E2E.

**Corrida de cierre de SPEC-CALLE-002, parte 1** (28/12/2026, Chromium, un worker): 320 tests, corridos en tandas: 319 en verde y 1 salteado (5.10). El 15.9 falló en la primera corrida por un defecto real en celular (una tabla ancha corría la pantalla), se corrigió en `CrudPageTabs` y la fase 15 pasó completa. La fase 18 suma 5 tests.

**Corrida de cierre de SPEC-CALLE-001** (28/12/2026, Chromium, un worker): **315 tests en 1,4 h: 314 en verde, 1 salteado (5.10) y 0 fallaron**.

**Corrida de cierre de SPEC-PREC-001** (28/12/2026, Chromium, un worker): **292 tests en 1,3 h: 288 en verde, 1 salteado (5.10), falló el 15.9 y 2 no corrieron. Era un defecto real en celular: los títulos largos ensanchaban la tabla de Comunicados. Corregido, la fase 15 pasó 11/11 y la 17, 7/7**.

**Corrida de cierre de SPEC-FISC-004** (24/12/2026, Chromium, un worker, 59,8 min, base por el puerto 5432): **270 tests; 268 pasaron, 1 salteado (5.10) y 1 falló**. El 8.32 leía tarde una respuesta; corregido el test, la fase 8 completa pasó 26/26.

**Corrida de cierre de la Etapa A de SPEC-VENT-002** (22/12/2026, Chromium, un worker, 56,2 min, base por el puerto 5432): **244 tests; 243 pasaron, 1 salteado (5.10) y 0 fallaron**.

**Corrida de cierre de SPEC-PROV-009** (22/12/2026, Chromium, un worker, 1,1 h, con la base de prueba lenta: ~300 ms por consulta): **240 tests; 143 pasaron, 12 fallaron y 85 no corrieron** por la serie. La fase 14 pasó 55/55 y también las fases 1 a 3 y 13; los 12 fallos, en las fases 4 a 12, fueron todos por tiempo (inicios de sesión de más de 25 s, pantallas que no cargaron a tiempo, la caja sin abrir en cadena). Repetidas las fases 4 a 12: 92 pasaron, 5 fallaron y 24 no corrieron, en otros tests y otra vez por tiempo. Albano dio la spec por cerrada con estos resultados. Los conteos por fase de esta tabla, salvo la 14, son de antes de las specs 9 a 12 y de SPEC-COMP-003: el total era de **240 tests**.

**Total al 16/12/2026: 205 tests** (fases 1–14 más `e2e/auth/login-completo.spec.ts`; la Fase 0 es el `globalSetup`). La Fase 14 (26 tests: 14 de SPEC-PROV-003, 5 de SPEC-PROV-004 y 7 de SPEC-PROV-005 — pedir con reserva, cancelar, aceptar desde la bandeja, rechazar con motivo y el POS que no vende lo reservado, más su preparación y limpieza) pasó 26/26 dos veces seguidas el 16/12/2026 (las 19 anteriores pasaron 19/19 dos veces el 15/12/2026 y en la corrida completa de cierre de SPEC-PROV-004). La Fase 10 actualiza el 10.18: la tienda ve 17 módulos (los 16 comunes y "Marketplace") y ninguno de proveedor. La Fase 7 pasó de 11 a 26 tests con el bloque "Caja por usuario" (SPEC-CAJA-002, 11/12/2026, y el 7.24b de SPEC-FISC-003, 14/12/2026); la Fase 10 suma el 10.17 (permisos fiscales en roles) y el 10.18 (una tienda no ve módulos de proveedor, SPEC-PROV-002); la Fase 2 suma el 2.16 y el 2.17 (una tienda no ve la sección "Proveedor" ni entra a `/portal-proveedor/perfil`); la Fase 5 suma el 5.12 a 5.14 (plazo de pago en la ficha y tarjetas de cuentas corrientes) y la Fase 8, el 8.21 a 8.23 (venta a cuenta corriente con vencimiento y cobro aplicado a la factura), de SPEC-CTA-001 (14/12/2026). La 8 depende de la 5: el 5.12 deja a "Cliente CtaCte E2E" con cuenta corriente y 15 días de plazo.

**Corrida de cierre de SPEC-PROV-004** (15/12/2026, Chromium, un worker, `pnpm dev` con las rutas precompiladas, 47,2 min): **203 pasaron, 1 salteado (5.10), 1 falló y 8 no corrieron** por la serie. El 4.5 falló en el login del fixture (no redirigió en 25 s, demora de carga); **repetida la fase 4 completa: 13/13**. La fase 14 pasó entera.

**Corrida de cierre de SPEC-PROV-003** (15/12/2026, Chromium, un worker, `pnpm dev` con las rutas precompiladas, 44,5 min): **196 pasaron, 1 salteado (5.10), 2 fallaron y 9 no corrieron** por la serie. El 10.18 esperaba 16 módulos en el editor de roles y la tienda ahora ve "Marketplace" (cambio esperado de la spec); el 12.5c, cuando el navegador descartaba el cuerpo, repetía el GET de `/api/dashboard/arca` sin el header `x-sucursal-id` y recibía 400 (fragilidad del test). Corregidos los dos tests, **las fases 10 y 12 completas pasaron 27/27**. La fase 14 pasó entera.

**Corrida de cierre de SPEC-CTA-001** (14/12/2026, Chromium, un worker, `pnpm dev` con las rutas precompiladas): **173 pasaron, 1 salteado (5.10), 2 fallaron y 18 no corrieron**. Las dos fallas fueron por tiempo de carga y ninguna es una pantalla de la spec: el 7.12 (`/caja`) tardó más de 30 s y el "Corrige a" de la Nota de Débito (fase 8) esperó más de 5 s; los 18 que no corrieron son de la serie de la fase 7. **Repetidas las fases 7 y 8 completas: 36 / 36.** Antes, las fases 5 y 8 focales: 26 pasaron (los 6 tests nuevos incluidos). Anotado como fragilidad en el [ROADMAP](../../docs/ROADMAP.md).

**Corrida de cierre de SPEC-PROV-002** (14/12/2026, Chromium, un worker, `pnpm dev` con las rutas precompiladas): **187 pasaron, 1 salteado (5.10), 0 fallaron** en 41,6 min. Antes se corrieron las fases afectadas (2 y 10): 30 / 30.

**Corrida de cierre de SPEC-FISC-003** (14/12/2026, Chromium, un worker, comando `npx playwright test --project=chromium --workers=1`, `pnpm dev` con las rutas precompiladas): **184 pasaron, 1 salteado (5.10), 0 fallaron** en 40,6 min (185 tests: setup, fases 1–13 y los smoke sueltos de `e2e/`). Antes se corrieron las fases afectadas (7, 8, 10 y 12): 59 / 59 en 17,6 min.

**Corrida completa anterior** (03/12/2026, Chromium, un worker, fases 0–13 en orden, 33,6 min; anterior a SPEC-CAJA-002, cuya corrida de cierre se registra al terminar): **153 pasaron, 1 salteado, 0 fallaron**. El salteado es el 5.10 (paginación de clientes): se saltea solo si el comercio de prueba tiene una sola página de clientes.

Comando de esa corrida:

```bash
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1 --reporter=list
```

Corrida anterior (01/12/2026): 147 pasaron, 1 salteado, 1 falló (2.11, supuesto de datos) y 4 no corrieron por estar en serie detrás; se corrigieron 2.11 y 2.12.

> Antes de correr la suite, el puerto 3000 tiene que estar libre o con el servidor de **este** repo: con `reuseExistingServer`, Playwright usa cualquier servidor que encuentre ahí.

---

## Comercios E2E (ya creados ✅, salvo el proveedor)

| Campo          | Valor                                   |
| -------------- | --------------------------------------- |
| Nombre tienda  | `Tienda E2E PuntoX`                     |
| Username admin | `admin_e2e`                             |
| Password admin | `(ver .env.e2e)`                           |
| Email          | `admin.e2e@puntox-test.com`             |
| Plan           | Plan Básico                             |
| Creado vía     | Panel SuperAdmin → `/admin/tenants/new` |

**Proveedor E2E** (SPEC-PROV-003, Fase 14): comercio de tipo `PROVEEDOR`, `Proveedor E2E PuntoX`, administrador `admin_prov_e2e` (`admin.prov.e2e@puntox-test.com`, la misma contraseña que `admin_e2e`), CUIT `30-71500002-0`. Lo crea el `global-setup` por `/admin/tenants/new` si no existe (con el `SA_PASSWORD` correcto en `.env.e2e`; el actual no sirve, así que el comercio lo creó Albano a mano); la Fase 14 completa su onboarding y sus datos. La tienda E2E pasa a tener el CUIT `30-71500001-2`. Ver [README-fase-14.md](README-fase-14.md).

**Cajero de prueba permanente** (SPEC-CAJA-002, fase 7): usuario `cajero_e2e`, rol "Rol Permanente Cajero E2E" (Ventas, Caja, Productos y Clientes), sucursal Casa Central. No se borra (tiene ventas y movimientos): cada corrida de la fase 7 lo desbloquea con una contraseña generada (no queda en el repo) y lo bloquea al terminar. Ver [README-fase-07.md](README-fase-07.md).

---

## Cómo retomar el trabajo

### Ejecutar una fase

```bash
pnpm test:e2e -- e2e/journey/02-maestros.spec.ts --project=chromium
```

### Ejecutar toda la suite journey

Con **un solo worker**: varias fases usan datos que deja la fase anterior (producto, cliente, caja abierta).

```bash
pnpm test:e2e -- e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1
```

### Ver el reporte de la última ejecución

```bash
npx playwright show-report
```

### Al agregar una fase nueva

1. Spec en `e2e/journey/NN-nombre.spec.ts` (el número define el orden de ejecución) y checklist en `README-fase-NN.md`.
2. Sumarla a la tabla de arriba y actualizar el total.
3. Si deja datos para otras fases, marcarlos con ⚠️ en su README.

El plan original de las 14 fases está en [testing/PLAN-E2E-USUARIO-COMPLETO.md](../../testing/PLAN-E2E-USUARIO-COMPLETO.md).

---

## Convenciones

- Todos los specs importan de `../../fixtures/auth` (no de `@playwright/test` directamente)
- Todos los specs usan el fixture `e2ePage` (NO `authenticatedPage`)
- Tests que crean datos: limpian al final del `describe` (soft cleanup)
- Tests de datos persistentes (usados entre fases): se documentan en el README con ⚠️
