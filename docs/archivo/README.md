# 🗄️ Archivo — documentos históricos

Documentos que ya **no describen el estado actual** del código. Se conservan como registro de decisiones y del camino recorrido, pero no hay que usarlos como referencia para programar: nombran archivos, rutas y problemas que ya no existen.

Para el estado vigente ver [ESTADO_ACTUAL.md](../ESTADO_ACTUAL.md), [ARCHITECTURE.md](../ARCHITECTURE.md) y [SECURITY.md](../SECURITY.md).

| Documento | De cuándo es | Por qué se archivó |
|---|---|---|
| [ANALISIS_DICIEMBRE_2025.md](ANALISIS_DICIEMBRE_2025.md) | Dic. 2025 | Era el viejo `ARCHITECTURE.md`: un análisis de la época de Next.js 15 con 19 tests y fallbacks de `tenantId` pendientes. Todo lo que marcaba como crítico ya se resolvió. |
| [ANALISIS_COMPLETO_PROYECTO.md](ANALISIS_COMPLETO_PROYECTO.md) | Ene. 2026 | Mismo análisis, un mes después. Reemplazado por `ESTADO_ACTUAL.md`. |
| [SECURITY_ENERO_2026.md](SECURITY_ENERO_2026.md) | Ene. 2026 | Nombraba `src/lib/security/*` (no existe) y daba el rate limiting como pendiente. Reemplazado por el nuevo [SECURITY.md](../SECURITY.md). |
| [CSRF_IMPLEMENTATION.md](CSRF_IMPLEMENTATION.md) | Ene. 2026 | Guía de tokens CSRF que nunca se integró: no hay código CSRF en `src/` (solo queda el modelo `TokenCsrf`, sin uso). |
| [logout-handling.md](logout-handling.md) | Ene. 2026 | Describía `src/lib/auth/logoutManager.ts`, que ya no existe. El cierre de sesión hoy vive en `UserDropdown.tsx` y `sessionProvider.tsx`. |
| [multi-sucursal-IMPLEMENTACION-COMPLETADA.md](multi-sucursal-IMPLEMENTACION-COMPLETADA.md) | Ene. 2026 | Bitácora de la implementación inicial; nombra helpers que se reemplazaron (`getAuthWithBranch`, `scopedPrisma`, `/api/sucursales/mis-sucursales`). |
| [portal-proveedores-marketplace.md](portal-proveedores-marketplace.md) | Dic. 2026 | Borrador de origen del Portal de Proveedores (`SPEC-PROV-001` v2.6.0). Se dividió en 24 specs SDD ([Specs/portal-proveedores/](../../Specs/portal-proveedores/README.md)), que son la referencia vigente; la 22 y la 23 se descartaron y varias decisiones cambiaron. |
| [multi-sucursal-FLUJO-SELECCION-SUCURSAL.md](multi-sucursal-FLUJO-SELECCION-SUCURSAL.md) | Ene. 2026 | Flujo con la página `/seleccionar-sucursal` y `src/middleware.ts`, que ya no existen. El flujo vigente está en [modules/sucursales.md](../modules/sucursales.md). |
| [optimizaciones-auth-resumen.md](optimizaciones-auth-resumen.md) | Ene. 2026 | Bitácora con métricas de antes y después de optimizar la autenticación. Lo vigente está en [guias/rendimiento-auth.md](../guias/rendimiento-auth.md). |
| [optimizaciones-permisos-rendimiento.md](optimizaciones-permisos-rendimiento.md) | Ene. 2026 | Bitácora de la optimización de permisos de enero de 2026. Los permisos vigentes están en [modules/permisos.md](../modules/permisos.md). |
| [optimizaciones-peticiones-http.md](optimizaciones-peticiones-http.md) | Ene. 2026 | Contradice el código: dice `refetchOnWindowFocus: false`, y hoy los listados refrescan al volver a la ventana (`src/lib/react-query/queryDefaults.ts`). Lo vigente está en [guias/rendimiento.md](../guias/rendimiento.md). |
| [optimizaciones-generales.md](optimizaciones-generales.md) | Ene. 2026 | Lista de pendientes viejos (nombra `middleware.ts` y un service worker que no existen). Lo pendiente está en el [ROADMAP](../ROADMAP.md). |
| [ui-ux-improvements.md](ui-ux-improvements.md) | Dic. 2025 | Bitácora de mejoras de UX; nombra clases de gradiente que ya no existen en el código. |
| [ui-consistencia-formato-paginas.md](ui-consistencia-formato-paginas.md) | Ene. 2026 | Bitácora de una pasada de consistencia visual de las páginas del panel. |
| [ui-formato-crud.md](ui-formato-crud.md) | Feb. 2026 | Las `classNames` de los modales no coinciden con el código. La regla vigente está en [AGENTS.md](../../AGENTS.md): `placement="center"`, `backdrop="opaque"` y `modalMotionProps` de `src/lib/motionConfig.ts`. |
| [productos-stock-por-sucursal.md](productos-stock-por-sucursal.md) | Ene. 2026 | Bitácora de la migración a `ArticuloStock`. El stock por sucursal vigente está en [modules/productos.md](../modules/productos.md). |
| [saas-planes-implementacion.md](saas-planes-implementacion.md) | Jul. 2026 | Registro de cómo se implementaron los límites de los planes (completo). Lo vigente está en [modules/saas.md](../modules/saas.md) y [modules/saas-planes.md](../modules/saas-planes.md). |
| [nota-credito-afip.md](nota-credito-afip.md) | Jul. 2026 | Plan de implementación de las Notas de Crédito electrónicas, ya hecho. Las reglas vigentes están en [modules/facturacion-afip.md](../modules/facturacion-afip.md); sigue sirviendo como investigación de `CbtesAsoc` para la prueba pendiente en homologación (ver [ROADMAP](../ROADMAP.md)). |
| [ventas-busqueda-tabs.md](ventas-busqueda-tabs.md) | Jul. 2026 | Plan de las pestañas Carrito / Buscar productos, ya implementado (commit `4cdefce`). Lo vigente está en [modules/ventas.md](../modules/ventas.md). |
