# Guía para Agentes y Desarrolladores — PuntoX

Este documento resume convenciones, arquitectura de componentes, hooks, base de datos y patrones del proyecto para mantener consistencia estricta al modificar o añadir código.

---

## 🧭 Mapa de Documentación Rápida

- **[docs/README.md](docs/README.md)** — Índice maestro de toda la documentación.
- **[docs/ESTADO_ACTUAL.md](docs/ESTADO_ACTUAL.md)** — Estado real por módulo y de los tests.
- **[docs/ROADMAP.md](docs/ROADMAP.md)** — Solo lo pendiente, por prioridad.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — Capas, flujo de una petición, multi-tenancy y multi-sucursal.
- **[docs/API.md](docs/API.md)** — Todas las rutas de la API con su permiso.
- **[docs/SECURITY.md](docs/SECURITY.md)** — Controles de seguridad y reglas al programar.
- **[docs/modules/README.md](docs/modules/README.md)** — Un documento por módulo de negocio.
- **[docs/guias/README.md](docs/guias/README.md)** — Patrones transversales: CRUD y tablas, rendimiento, imágenes, SEO.
- **docs/negocio/** — Investigación del rubro, impuestos (Ingresos Brutos) y ejemplos prácticos del Portal de Proveedores.
- **[docs/TESTING.md](docs/TESTING.md)** — Vitest + las fases E2E 0 a 16 de Playwright.
- **[DESIGN.md](DESIGN.md)** — Sistema de diseño visual Kinetic Retail Ops (tokens, colores, tipografía).
- **[Specs/README.md](Specs/README.md)** — Specs SDD (una carpeta por spec con `spec.md`, `plan.md` y `task.md`) y el equipo de agentes.

---

## 📋 Estructura de Componentes CRUD

Los CRUDs de administración utilizan la dupla **GenericCrud** + **GenericTable**:

```
GenericCrud (orquesta estado, API, modales, toasts)
  └── GenericTable (tabla, búsqueda debounced, paginación, bulk selection, "Más opciones")
```

### Props clave de GenericCrud

| Prop | Tipo | Uso |
|---|---|---|
| `apiPath` | `string` | Endpoint base (GET paginado con `?q=`, POST, PATCH, DELETE con `?Id=`) |
| `queryKey` | `string` | Clave única de TanStack React Query |
| `columns` | `Column[]` | Columnas de la tabla (`key`, `label`, `sortable`) |
| `renderCell` | `(item, columnKey) => ReactNode` | Renderizado personalizado por celda (`default` debe retornar `null`) |
| `FormComponent` | `Component` | Modal de creación y edición |
| `exportConfig` | `{ filename, columns, mapItem }` | Exportación CSV/XLS desde "Más opciones" |
| `bulkActionsDropdown` | `Array` | Opciones de acción masiva al seleccionar filas |
| `enableBulkActions` | `boolean` | Habilita checkboxes y barra flotante de selección |

### Exportación de Datos

- **Menú "Más opciones":** Exporta los datos **visibles** filtrados y ordenados.
- **Acciones masivas:** "Exportar como CSV" y "Exportar como XLS" exportan exclusivamente los elementos **seleccionados**.
- **Utilidades:** Usar `exportToCsv()` y `exportToXls()` de `src/lib/utils/exportCsv.ts`.

### Selección Masiva

`onAction` recibe un objeto `BulkSelectionContext<T>` con `{ ids, items, totalCount, mode, clearSelection }`.  
Al cambiar búsqueda, filtros o página, la selección se reinicia automáticamente.

---

## ⚡ API y Hooks

- **Hook Principal:** `useGenericApi` (`src/hooks/useGenericApi.ts`) para consultas paginadas, mutaciones optimistas y `extraParams`.
- **Endpoints Estándar:**
  - `GET`: Parámetros `?q=`, `page=1`, `limit=10`, `sortBy=`, `sortOrder=`.
  - `GET ?Id={id}`: devuelve ese registro (para las pantallas de edición).
  - `POST` / `PATCH`: Body en JSON validado con Zod.
  - `DELETE`: `?Id={id}` alterna la baja lógica (`EstaEliminado`: desactivar / reactivar). Con `&permanente=true` borra de verdad, solo si ya estaba desactivado y no está en uso (envolver en `ejecutarBorradoFisico` de `src/lib/errors/hardDelete.ts`, que responde 409 con un mensaje claro).
- **Formato de Respuesta Paginada:**
  ```json
  {
    "data": [ ... ],
    "pagination": {
      "total": 120,
      "page": 1,
      "limit": 10,
      "totalPages": 12
    }
  }
  ```

---

## 🛡️ Validación, Seguridad y Errores

- **Zod Schemas:** Definidos en `src/lib/validations/*.schema.ts`.
- **Manejo de Errores:** Usar siempre `handleError(error)` de `@/lib/errors/handler` (y `createError.*` de `@/lib/errors/types` para lanzar).
- **Sesión:** Todo handler empieza con `getAuthContext({ req, permission })` de `@/lib/auth/getAuthUser`. Devuelve `tenantId`, `usuarioId`, `sucursalId` (del header `x-sucursal-id`, ya validado), `isAdministrador` e `isSuperAdmin`, y aplica el bloqueo de suscripción y el límite de escrituras.
- **Multi-Tenancy:** **NUNCA usar fallbacks** como `tenantId || 1`. El comercio sale solo de la sesión, nunca del body ni de `user_metadata`. Los ids de otras tablas que lleguen en el body se validan con `src/lib/tenant/pertenencia.ts`.
- **Permisos:** Tres niveles por módulo (`modulo:page`, `modulo:get`, `modulo:set`) definidos en `src/lib/constants/permissions.ts` (re-exportados en `src/lib/constants/comprobantes.ts`): `GET_PERMISSIONS.X` para leer, `SET_PERMISSIONS.X` para escribir. Rutas sensibles: sumar su permiso a `src/app/api/permisos-rutas.test.ts`.
- **Rutas nuevas:** agregarlas a [docs/API.md](docs/API.md).

---

## 🗄️ Base de Datos (Prisma)

- **Modelos:** Identificadores primarios como `BigInt` (`Id`), campo `TenantId` obligatorio, y borrado lógico con `EstaEliminado: Boolean`. `src/DB/prisma.ts` serializa los `BigInt` como número en el JSON.
- **Importes:** `Decimal(18, 2)`. Prisma los devuelve como texto en el JSON: convertirlos con `Number()` antes de sumar o formatear.
- **Cantidades y stock:** `Decimal(18, 3)` (gramos). Calcular, comparar y mostrar con `src/lib/stock/cantidad.ts` (`redondearCantidad`, `milesimas`, `combosPosibles`, `textoCantidad`); `redondear2` es solo para importes ([SPEC-STOCK-002](Specs/stock-tres-decimales/spec.md)).
- **Multi-Sucursal:**
  - `Articulo` es global por tenant; las existencias físicas se guardan en `ArticuloStock` (`ArticuloId`, `SucursalId`, `Stock`). `Articulo.Stock` está deprecado.
  - `Caja`, `Comprobante`, `Gasto`, `Movimiento` y `Contador` referencian a una `SucursalId`.
- **Ventas netas:** usar siempre `src/lib/analiticas/ventas.ts` (ventas + Notas de Débito − Notas de Crédito, sin compras ni cobros de cuenta corriente). No volver a restar el descuento: `Comprobante.Total` ya lo trae.
- **Fechas:** los días y meses se cuentan en hora Argentina (`src/lib/utils/rangoFechas.ts`); el servidor corre en UTC.
- **Migraciones:** `pnpm prisma:migrate`; nunca editar `prisma/generated/`.

---

## 🎨 Estilo y UI

- **Tokens y Colores:** Acento primario `#0066FF` / `#67afc3`, acento secundario de acción `#FF6100` (ver [DESIGN.md](DESIGN.md)).
- **Modales:** Siempre configurar `placement="center"`, `backdrop="opaque"` y `motionProps` estandarizados.
- **HeroUI Table:** Ver [docs/guias/heroui-table-overrides.md](docs/guias/heroui-table-overrides.md) para las clases de slots y estilos.

---

## 🧪 Tests

- Unitarios junto al código (`*.test.ts(x)`); referencia para tests de API: `src/app/api/marcas/route.test.ts` (mockear `getAuthContext` y Prisma, usar el `handleError` real).
- Antes de dar algo por terminado: `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` sin errores.
- E2E: las fases 0 a 16 de `e2e/journey/` sobre el comercio de prueba; ver [docs/TESTING.md](docs/TESTING.md).

---

## 📐 Desarrollo guiado por specs (SDD)

- Toda funcionalidad nueva arranca con una spec aprobada en `Specs/<nombre>/` (`spec.md` → `plan.md` → `task.md`), antes de escribir código. Ver [Specs/README.md](Specs/README.md).
- Hay un único proceso SDD y dos equipos equivalentes. Claude conserva sus definiciones en `.claude/agents/`; Codex usa la sesión principal como líder (razonamiento High) y los perfiles `sdd-implementador` (Medium), `sdd-tests` (Medium) y `sdd-documentacion` (Low) de `.codex/agents/`. El líder puede elevar el razonamiento de una tarea técnica, fiscal, financiera o de seguridad cuando el entorno lo permita.
- En ambos equipos, el líder planifica y valida; el implementador desarrolla una sola tarea; tests valida desde la aceptación sin tocar producción; y documentación es solo lectura. El ciclo, los límites de una spec y los puntos de aprobación son comunes.
- Codex puede encadenar pruebas de una tarea terminada mientras implementa otra tarea independiente, si el líder revisó el alcance y asignó archivos sin solapamientos. No iniciar tareas dependientes antes de validar sus contratos. La concurrencia y el presupuesto se ajustan a las políticas Codex de [Specs/README.md](Specs/README.md); estos límites no se imponen a Claude.
- Antigravity es una auditoría independiente opcional en los puntos de control y el cierre de una spec. No es invocado directamente por Codex ni Claude: el usuario coordina el intercambio de hallazgos entre herramientas.
- Si una decisión cambia durante la implementación, se actualiza primero la spec (con su historial) y después el código.

---

## 📝 Documentación

Al terminar un cambio: tachar el ítem del [ROADMAP](docs/ROADMAP.md) y pasarlo al [CHANGELOG](docs/CHANGELOG.md) con la fecha, actualizar el documento del módulo y, si cambió una ruta, [docs/API.md](docs/API.md). Documentos que ya no reflejan el código van a [docs/archivo/](docs/archivo/README.md). Un documento nuevo va a `docs/modules/` (un módulo), `docs/guias/` (un patrón transversal) o `docs/negocio/` (conocimiento del negocio); las specs, solo en `Specs/`.
