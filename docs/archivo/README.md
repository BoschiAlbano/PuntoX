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
| [multi-sucursal-FLUJO-SELECCION-SUCURSAL.md](multi-sucursal-FLUJO-SELECCION-SUCURSAL.md) | Ene. 2026 | Flujo con la página `/seleccionar-sucursal` y `src/middleware.ts`, que ya no existen. El flujo vigente está en [multi-sucursal/README.md](../multi-sucursal/README.md). |
