# FASE 0 — Setup: Crear Tienda E2E vía Panel SuperAdmin

## Objetivo

Crear la tienda de testing dedicada **"Tienda E2E PuntoX"** usando el panel de SuperAdmin, con un usuario administrador (`admin_e2e`) que tendrá todos los permisos necesarios para ejecutar el resto de las fases.

## Credenciales SuperAdmin

| Campo    | Valor                           |
| -------- | ------------------------------- |
| Username | `superadmin`                    |
| Password | `(SA_PASSWORD en .env.e2e)`                      |
| Panel    | `/admin` → `/admin/tenants/new` |

## Credenciales del Tenant E2E (a crear)

| Campo          | Valor                       |
| -------------- | --------------------------- |
| Nombre tienda  | `Tienda E2E PuntoX`         |
| Username admin | `admin_e2e`                 |
| Password admin | `(ver .env.e2e)`               |
| Email admin    | `admin.e2e@puntox-test.com` |

## Archivos implementados

- [e2e/global-setup.ts](../global-setup.ts) — Crea el tenant automáticamente antes de la suite
- [e2e/fixtures/e2e-tenant.ts](../fixtures/e2e-tenant.ts) — Credenciales centralizadas
- [e2e/fixtures/auth.ts](../fixtures/auth.ts) — Fixtures `e2ePage` y `superAdminPage`
- [playwright.config.ts](../../playwright.config.ts) — Referencia al globalSetup

## Tareas

### Infraestructura (automatizada via globalSetup)

- [x] Crear `e2e/global-setup.ts` con lógica de creación del tenant
- [x] Crear `e2e/fixtures/e2e-tenant.ts` con credenciales centralizadas
- [x] Actualizar `e2e/fixtures/auth.ts` con fixture `e2ePage` y `superAdminPage`
- [x] Actualizar `playwright.config.ts` para ejecutar el globalSetup

### Spec del Panel Admin (opcional - smoke test)

**No escrito todavía** (pendiente en el ROADMAP). Iría en `e2e/journey/00-admin-panel.spec.ts`. Mientras tanto, el `globalSetup` ya ejercita el login del superadmin y el alta de comercio.

- [ ] **0.1** Login como SuperAdmin → redirige a `/admin`
- [ ] **0.2** `/admin/dashboard` → cards de métricas visibles
- [ ] **0.3** `/admin/tenants` → tabla con al menos 2 registros
- [ ] **0.4** La tienda "Tienda E2E PuntoX" aparece en la tabla de tenants
- [ ] **0.5** `/admin/tenants/[id]` → detalle de la tienda E2E visible con sus datos
- [ ] **0.6** `/admin/planes` → lista de planes disponibles (Plan Básico, Intermedio, Pro, Ilimitado)

### Ejecución manual de la Fase 0

- [x] Login como superadmin en el browser
- [x] Navegar a `/admin/tenants/new`
- [x] Completar formulario con datos de la tienda E2E
- [x] Verificar que la tienda "Tienda E2E PuntoX" aparece en `/admin/tenants`
- [x] Verificar que login con `admin_e2e` / `(ver .env.e2e)` funciona correctamente

## Cómo ejecutar

```bash
# La Fase 0 corre automáticamente antes de cualquier test E2E
pnpm test:e2e
```

## Notas

- El globalSetup es **idempotente**: si la tienda ya existe, no la vuelve a crear.
- Para resetear la tienda E2E: ir a `/admin/tenants` y eliminar "Tienda E2E PuntoX", luego volver a correr los tests.
- SPEC-PROV-002: el alta de `/admin/tenants/new` tiene un grupo de opciones "Tipo de comercio" (Tienda / Proveedor, antes del plan). El globalSetup marca **Tienda** explícitamente (ya es el default) y, como el formulario invita por email por defecto, elige "Definir contraseña ahora" antes de cargar la contraseña. El primer desplegable de la página sigue siendo el plan (el tipo es un `RadioGroup`, no un `Select`). Verificado en la suite completa del 14/12/2026; el comercio E2E existente no se recrea.
- El usuario `admin_e2e` tiene permisos de administrador completo en su tenant.

## Estado

- **Implementación:** ✅ Completa
- **Ejecución manual:** ✅ Verificada (tienda creada y confirmada en `/admin/tenants`)
- **Spec smoke test:** ⏳ Pendiente de implementar
