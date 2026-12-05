# ⚡ Rendimiento — PuntoX

Reglas vigentes para que las pantallas y la API respondan rápido. Revisadas contra el código el 05/12/2026.

Relacionadas: [rendimiento-auth.md](rendimiento-auth.md) (cachés de `getAuthContext`), [imagenes.md](imagenes.md) (WebP antes de subir) y [crud-tablas-genericas.md](crud-tablas-genericas.md) (paginación del lado del servidor). Las bitácoras de optimizaciones anteriores están en [archivo/](../archivo/README.md).

---

1. **Server-Side Filtering por Defecto**:
   - Toda tabla o listado debe paginar y filtrar en base de datos (`skip`, `take`, `where`), nunca trayendo todo el dataset al cliente a menos que sea un catálogo estático pequeño (< 100 items).
2. **React Query Caching** (presets en `src/lib/react-query/queryDefaults.ts`, la fuente de verdad):
   - `staticDataQueryOptions`: `staleTime` 10 minutos para datos maestros (marcas, rubros, unidades, condiciones de IVA).
   - `dynamicDataQueryOptions`: `staleTime: 0` con refetch al montar y al volver a la ventana (listados y búsquedas: muestran el cache y refrescan en segundo plano).
   - `analyticsQueryOptions`: `staleTime` 1 minuto. El dashboard y las notificaciones además hacen polling (2 min y 30 s).
3. **Optimización de Consultas Prisma**:
   - Siempre usar `select` específico en lugar de traer relaciones completas innecesarias.
   - Usar índices en campos de búsqueda frecuente (`TenantId`, `EstaEliminado`, `Codigo`, `CodigoBarra`, `Fecha`).
