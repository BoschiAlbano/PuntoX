# Guía de testing — PuntoX

**Actualizado:** 2 de diciembre de 2026

Cómo correr los tests, dónde está cada uno, la infraestructura y las convenciones. El panorama general (unitarios + E2E) está en [docs/TESTING.md](../docs/TESTING.md).

---

## 1. Estado actual

| Suite | Resultado (02/12/2026) |
|---|---|
| Vitest (unitarios e integración) | **932/932** en 186 archivos, ~2 min |
| Playwright — fases 0 a 13 (`e2e/journey/`) | **152 pasaron**, 1 salteado, 0 fallaron (32 min) |

Fallos pendientes: ninguno ([INFORME-FALLOS.md](INFORME-FALLOS.md)).

---

## 2. Cómo ejecutar

| Comando | Qué hace |
|---|---|
| `pnpm test` | Toda la suite de Vitest una vez |
| `pnpm test:watch` | Vitest en modo watch |
| `pnpm test:coverage` | Vitest con cobertura (V8) |
| `pnpm test:e2e` | Playwright (arranca `pnpm dev` si el puerto 3000 está libre) |
| `pnpm test:e2e:ui` | Playwright con interfaz visual |

```bash
# Un archivo / una carpeta / un test por nombre
npx vitest run src/app/api/marcas/route.test.ts
npx vitest run src/lib
npx vitest run -t "debe retornar 401"

# Solo los tests de validación de fronteras
npx vitest run src/test/validation

# E2E: las 14 fases en orden (un solo worker: las fases comparten datos)
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1
```

> Antes de correr los E2E, el puerto 3000 tiene que estar libre o con el servidor de **este** repo (`reuseExistingServer`).

---

## 3. Dónde están los tests

Los unitarios viven **junto al código** (`*.test.ts` / `*.test.tsx`), salvo los de validación de fronteras.

| Área | Archivos | Ejemplos |
|---|---|---|
| Rutas de API | 67 | `src/app/api/**/route.test.ts`, `src/app/api/permisos-rutas.test.ts` |
| `src/lib` | 47 | Auth, servicios de ARCA, analíticas, suscripción, rate limit, reset de tienda |
| Componentes | 43 | Ventas, caja, empleados, configuración, analíticas, landing |
| Hooks | 14 | `useGenericApi`, `useCaja`, `useProductos`, `useAnaliticas`, … |
| Validación de fronteras | 10 | `src/test/validation/*.test.ts` |
| Otros | 5 | `src/store/*.test.ts`, `src/app/auth/confirm`, `src/app/actions`, `app/(dashboard)/empleados/auditoria-utils` |

### E2E (`e2e/`)

| Carpeta | Qué es |
|---|---|
| `e2e/journey/` | **Las 14 fases del viaje del usuario** sobre el comercio de prueba "Tienda E2E PuntoX". Índice y estado: [e2e/journey/README.md](../e2e/journey/README.md); plan original: [PLAN-E2E-USUARIO-COMPLETO.md](PLAN-E2E-USUARIO-COMPLETO.md) |
| `e2e/global-setup.ts` | Fase 0: crea el comercio de prueba desde el panel del superadmin si no existe |
| `e2e/auth/login-completo.spec.ts` | Fase 1: autenticación |
| `e2e/landing.spec.ts`, `signin.spec.ts`, `guards/` | Landing, pantalla de login y redirección sin sesión |
| `e2e/{caja,ventas,clientes,productos,empleados,sucursales,dashboard,analiticas,navegacion,configuracion}/` | Smoke tests **anteriores** a las fases; usan el usuario `E2E_USER` y se saltean si no tiene sucursal. No se corren en la verificación (ver el [ROADMAP](../docs/ROADMAP.md)) |

Credenciales: `.env.e2e` (no se sube a git; copiar `.env.e2e.example`): `SA_USERNAME`, `SA_PASSWORD`, `E2E_ADMIN_PASSWORD`, `E2E_USER`, `E2E_PASSWORD`. Sin valores por defecto.

---

## 4. Tests de validación de fronteras (`src/test/validation/`)

Buscan valores inválidos que un schema Zod acepta cuando no debería (descuento de 200 %, montos sin tope…). Si el schema acepta lo que no debe, el test falla y el hallazgo se anota en [INFORME-VALIDACIONES.md](INFORME-VALIDACIONES.md).

| Archivo | Módulo | Casos |
|---|---|---|
| `comprobantes-validation.test.ts` | Ventas | Descuento sin tope, cantidades/precios negativos, montos de pago |
| `caja-validation.test.ts` | Caja | Montos negativos y excesivos |
| `gastos-validation.test.ts` | Gastos | Descripción vacía, montos < 0,01 o excesivos |
| `cliente-validation.test.ts` | Clientes | `MontoMaximoCtaCte` excesivo |
| `producto-validation.test.ts` | Productos | Precios y costos negativos |
| `ctacte-validation.test.ts` | Cuenta corriente | Pago excesivo |
| `roles-validation.test.ts` | Roles | Nombre vacío o demasiado largo |
| `usuario-validation.test.ts` | Empleados | Usuario vacío o largo, contraseña corta |
| `iva-validation.test.ts` | IVA | Porcentaje negativo o > 100 |
| `catalogos-validation.test.ts` | Marcas, rubros, unidades | Descripción vacía o larga |

---

## 5. Infraestructura

- **`vitest.config.ts`**: entorno `node` por defecto y `jsdom` para `src/components/**` y todo `*.test.tsx`; incluye `src/**/*.test.{ts,tsx}`; cobertura V8.
- **`src/test/setup.ts`**: variables de entorno de prueba, matchers de `@testing-library/jest-dom` y mock global de `next/navigation` (un `vi.mock` en el test tiene prioridad).
- **`src/test/render.tsx`**: `renderWithQueryClient(ui)` para componentes que usan React Query.
- **`playwright.config.ts`**: Chromium y Firefox, `globalSetup` = `e2e/global-setup.ts`, levanta `npm run dev`, carga `.env.e2e`.

---

## 6. Convenciones

- Arrange / Act / Assert. Nombres descriptivos en español: `debe retornar 403 sin permiso`.
- Un test por idea; probar los límites (negativos, cero, excesivos, cadenas largas).
- **Tests de API**: tomar como referencia `src/app/api/marcas/route.test.ts`:
  - Mockear `getAuthContext` (rechazar con `PermisoError` para el 403), `@/DB/prisma` y, si la ruta pagina, `@/lib/pagination`.
  - Usar el **`handleError` real** (no mockearlo): un stub que devuelve siempre 500 esconde errores.
  - GET: 403 y 200. POST/PATCH: 403, 400 con `details` si hay Zod, 200/201. DELETE: 403, 400 con id inválido, 404 si no existe, 200.
- **Rutas sensibles**: sumar su permiso a `src/app/api/permisos-rutas.test.ts`.
- **E2E**: importar `test` desde `e2e/fixtures/auth` y usar el fixture `e2ePage`; limpiar lo que se crea; documentar con ⚠️ los datos que usan otras fases.

---

## 7. Documentos de esta carpeta

| Documento | Para qué |
|---|---|
| [README.md](README.md) | Índice |
| [PLAN-TESTING.md](PLAN-TESTING.md) | Principios, tipos de test y criterios de aceptación |
| [PLAN-E2E-USUARIO-COMPLETO.md](PLAN-E2E-USUARIO-COMPLETO.md) | Plan de las 14 fases E2E (cumplido) |
| [INFORME-FALLOS.md](INFORME-FALLOS.md) | Tests que fallan o no corren (hoy, ninguno) |
| [INFORME-VALIDACIONES.md](INFORME-VALIDACIONES.md) | Hallazgos de los tests de fronteras |
| [SOLUCION-FALLOS.md](SOLUCION-FALLOS.md) | Historial de correcciones de validaciones |
