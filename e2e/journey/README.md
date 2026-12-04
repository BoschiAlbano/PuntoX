# Journey E2E — Índice de Fases

Este directorio contiene los specs E2E del flujo completo del usuario ("journey") y sus READMEs de control de progreso.

## Estado general

| Fase                            | README                                 | Spec                          | Tests   | Estado                |
| ------------------------------- | -------------------------------------- | ----------------------------- | ------- | --------------------- |
| **0** — Setup SuperAdmin        | [README-fase-00.md](README-fase-00.md) | `global-setup.ts`             | 6 smoke | ✅ Completada         |
| **1** — Autenticación           | [README-fase-01.md](README-fase-01.md) | `auth/login-completo.spec.ts` | 10      | ✅ Completada (10/10) |
| **2** — Configuración de tienda | [README-fase-02.md](README-fase-02.md) | `01-onboarding.spec.ts`       | 15      | ✅ Completada (15/15) |
| **3** — Datos maestros          | [README-fase-03.md](README-fase-03.md) | `02-maestros.spec.ts`         | 18      | ✅ Completada (18/18) |
| **4** — Productos               | [README-fase-04.md](README-fase-04.md) | `03-productos.spec.ts`        | 13      | ✅ Completada (13/13) |
| **5** — Clientes                | [README-fase-05.md](README-fase-05.md) | `04-clientes.spec.ts`         | 14      | ✅ Completada (13 + 1 salteado) |
| **6** — Proveedores             | [README-fase-06.md](README-fase-06.md) | `05-proveedores.spec.ts`      | 10      | ✅ Completada (10/10) |
| **7** — Caja                    | [README-fase-07.md](README-fase-07.md) | `06-caja.spec.ts`             | 11      | ✅ Completada (11/11) |
| **8** — Ventas                  | [README-fase-08.md](README-fase-08.md) | `07-ventas.spec.ts`           | 6       | ✅ Completada (6/6)   |
| **9** — Compras                 | [README-fase-09.md](README-fase-09.md) | `08-compras.spec.ts`          | 2       | ✅ Completada (2/2)   |
| **10** — Empleados y Roles      | [README-fase-10.md](README-fase-10.md) | `09-empleados-roles.spec.ts` | 11      | ✅ Completada (11/11) |
| **11** — Sucursales             | [README-fase-11.md](README-fase-11.md) | `10-sucursales.spec.ts`       | 11      | ✅ Completada (11/11) |
| **12** — Analytics              | [README-fase-12.md](README-fase-12.md) | `11-analiticas.spec.ts`       | 14      | ✅ Completada (14/14) |
| **13** — Viaje completo         | [README-fase-13.md](README-fase-13.md) | `12-viaje-completo.spec.ts`   | 18      | ✅ Completada (18/18)  |

**Total: 154 tests** (fases 1–13 más `e2e/auth/login-completo.spec.ts`; la Fase 0 es el `globalSetup`).

**Última corrida completa** (03/12/2026, Chromium, un worker, fases 0–13 en orden, 33,6 min): **153 pasaron, 1 salteado, 0 fallaron**. El salteado es el 5.10 (paginación de clientes): se saltea solo si el comercio de prueba tiene una sola página de clientes.

Comando de esa corrida:

```bash
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1 --reporter=list
```

Corrida anterior (01/12/2026): 147 pasaron, 1 salteado, 1 falló (2.11, supuesto de datos) y 4 no corrieron por estar en serie detrás; se corrigieron 2.11 y 2.12.

> Antes de correr la suite, el puerto 3000 tiene que estar libre o con el servidor de **este** repo: con `reuseExistingServer`, Playwright usa cualquier servidor que encuentre ahí.

---

## Tenant E2E (ya creado ✅)

| Campo          | Valor                                   |
| -------------- | --------------------------------------- |
| Nombre tienda  | `Tienda E2E PuntoX`                     |
| Username admin | `admin_e2e`                             |
| Password admin | `(ver .env.e2e)`                           |
| Email          | `admin.e2e@puntox-test.com`             |
| Plan           | Plan Básico                             |
| Creado vía     | Panel SuperAdmin → `/admin/tenants/new` |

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
