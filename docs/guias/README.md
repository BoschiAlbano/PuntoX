# 🛠️ Guías — PuntoX

Patrones que valen para todo el sistema, no para un módulo en particular: cómo armar un CRUD, cómo se ven las tablas, cómo mantener el rendimiento. Revisadas contra el código el 05/12/2026. Las convenciones obligatorias están en [AGENTS.md](../../AGENTS.md) y el sistema visual en [DESIGN.md](../../DESIGN.md).

## Pantallas y componentes

| Guía | Qué cubre |
|---|---|
| [crud-tablas-genericas.md](crud-tablas-genericas.md) | **Patrón de los CRUD**: `GenericCrud` + `GenericTable`, exportación CSV/XLS, selección masiva (`BulkSelectionContext`) y paginación con React Query |
| [seleccion-masiva-cross-page.md](seleccion-masiva-cross-page.md) | Selección masiva entre páginas y su reinicio al cambiar búsqueda, filtros o página |
| [heroui-table-overrides.md](heroui-table-overrides.md) | Clases y slots de la tabla de HeroUI (checkboxes, bordes, hover, modo oscuro) |
| [configuracion-colores-hero-ui.md](configuracion-colores-hero-ui.md) | Tokens de color de HeroUI, variables CSS y temas claro y oscuro |

**Modales**: siempre `placement="center"`, `backdrop="opaque"` y `motionProps={modalMotionProps}` (`src/lib/motionConfig.ts`).

## Rendimiento

| Guía | Qué cubre |
|---|---|
| [rendimiento.md](rendimiento.md) | Paginar y filtrar en la base, presets de React Query (`queryDefaults.ts`), consultas Prisma con `select` e índices |
| [rendimiento-auth.md](rendimiento-auth.md) | Cachés de la sesión, del usuario y del acceso a sucursales en `getAuthContext` |
| [imagenes.md](imagenes.md) | Compresión a WebP en el navegador antes de subir a Supabase Storage (`imageOptimizer.ts`) |

## Landing

| Guía | Qué cubre |
|---|---|
| [seo.md](seo.md) | Metadata, imagen para compartir, robots, sitemap y pendientes de la landing |
