# 🧪 Testing — PuntoX

**Actualizado:** 2 de diciembre de 2026

PuntoX tiene dos suites: **Vitest** (unitarios e integración, junto al código) y **Playwright** (E2E del viaje completo del usuario).

| Suite | Estado (03/12/2026) | Dónde |
|---|---|---|
| Vitest | 🟢 **1643/1643** en 213 archivos (~2 min) | `src/**/*.test.ts(x)` |
| Playwright — fases 0 a 13 | 🟢 **153 pasaron**, 1 salteado, 0 fallaron (33,6 min, 03/12/2026) | `e2e/journey/`, `e2e/auth/login-completo.spec.ts`, `e2e/global-setup.ts` |

---

## Comandos

```bash
pnpm test                 # Vitest una vez
pnpm test:watch           # Vitest en modo watch
pnpm test:coverage        # Vitest con cobertura

# E2E: las 14 fases en orden, un solo worker (comparten datos)
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1
# Una fase
pnpm test:e2e -- e2e/journey/03-productos.spec.ts --project=chromium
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
| [e2e/journey/README.md](../e2e/journey/README.md) | **Estado de las 14 fases**, comercio de prueba y cómo correrlas |
| `e2e/journey/README-fase-00.md` a `README-fase-13.md` | Checklist de cada fase y errores de la app que encontró |
| [testing/PLAN-E2E-USUARIO-COMPLETO.md](../testing/PLAN-E2E-USUARIO-COMPLETO.md) | Plan original de las fases (cumplido) |

| Fase | Spec | Tests |
|---|---|---|
| 0 Setup superadmin | `global-setup.ts` | smoke |
| 1 Autenticación | `auth/login-completo.spec.ts` | 10 |
| 2 Configuración de la tienda | `01-onboarding.spec.ts` | 15 |
| 3 Datos maestros | `02-maestros.spec.ts` | 18 |
| 4 Productos | `03-productos.spec.ts` | 13 |
| 5 Clientes | `04-clientes.spec.ts` | 14 |
| 6 Proveedores | `05-proveedores.spec.ts` | 10 |
| 7 Caja | `06-caja.spec.ts` | 11 |
| 8 Ventas (con NC y ND) | `07-ventas.spec.ts` | 6 |
| 9 Compras | `08-compras.spec.ts` | 2 |
| 10 Empleados y roles | `09-empleados-roles.spec.ts` | 11 |
| 11 Sucursales | `10-sucursales.spec.ts` | 11 |
| 12 Dashboard y analíticas | `11-analiticas.spec.ts` | 14 |
| 13 Viaje completo | `12-viaje-completo.spec.ts` | 18 |

Los specs sueltos fuera de `e2e/journey/` son smoke tests anteriores a las fases y no forman parte de la verificación.

---

## Reglas

1. **Tests de API**: mockear `getAuthContext` y Prisma, usar el `handleError` real; cubrir 403, 400 y el caso feliz.
2. **Rutas sensibles**: fijar su permiso en `src/app/api/permisos-rutas.test.ts`.
3. **Validaciones**: cada schema Zod importante tiene su test de fronteras en `src/test/validation/` (montos máximos, negativos, vacíos, cadenas largas).
4. **E2E**: solo sobre el comercio de prueba; limpiar lo que se crea; los datos que usa otra fase se marcan con ⚠️ en su README.
5. **Un error encontrado por un test** se anota en `testing/INFORME-FALLOS.md` (o en el README de la fase E2E) antes de corregirlo.
