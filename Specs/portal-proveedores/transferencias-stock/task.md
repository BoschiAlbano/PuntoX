# Tareas — SPEC-STOCK-001: transferencias de stock entre sucursales

Spec: [spec.md](spec.md) v1.3.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ plan y tareas aprobados por Albano el 23/12/2026. **Cerrada el 23/12/2026** (resultados en el [CHANGELOG](../../../docs/CHANGELOG.md)).
**Fases E2E afectadas:** 11 Sucursales (`10-sucursales.spec.ts`). Productos, Ventas y Empleados y roles tienen que seguir en verde.
**Suite completa:** sí, al cierre.
**Migración:** una (T01), aplicarla en la base de prueba está autorizado por Albano (23/12/2026).

## Reglas de ejecución

- Una tarea por agente implementador, con sus tests; el líder valida contra la spec antes de seguir.
- Nunca dos agentes sobre el mismo archivo. `permisos-rutas.test.ts` y `docs/API.md` los integra el líder.
- Ninguna fórmula del disponible fuera de `src/lib/stock/disponible.ts`.
- Ningún importe esperado de un test existente se modifica. Los conteos de módulos de permisos sí cambian: hay un módulo más.
- Un solo commit al cerrar, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Esquema y migración | — | ✅ |
| T02 | Permiso, ruta y menú | — | ✅ |
| T03 | Descontar el disponible | — | ✅ |
| T04 | Crear, editar, enviar, recibir y anular | T01, T03 | ✅ |
| T05 | Sugerencia, artículos y listado | T01 | ✅ |
| T06 | Rutas y avisos | T02, T04, T05 | ✅ |
| T07 | Sucursales, reinicio y borrado de artículos | T01 | ✅ |
| T08 | Hoja para imprimir | T01, T02 | ✅ |
| T09 | Listado, armado y envío | T06 | ✅ |
| T10 | Detalle, recepción y anulación | T08, T09 | ✅ |
| T11 | Concurrencia | T06, T07 | ✅ |
| T12 | E2E | T10, T11 | ✅ |
| T13 | Documentación y cierre | T12 | ✅ |

---

### T01 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/<fecha>_transferencias_stock/migration.sql`.
- **Qué:** PD1 (la spec ya está en la 1.3.0). El líder aplica la migración con `prisma migrate deploy`.
- **Aceptación:** migración aditiva (solo `CREATE` y `ADD COLUMN`); `prisma migrate status` sin pendientes ni diferencias.
- **Verificación:** `npx prisma validate`, `npx prisma migrate status`

### T02 — Permiso, ruta y menú

- **Archivos:** `src/lib/constants/permissions.ts`, `src/lib/permissions/routePermissions.ts`, `src/components/dashboard/Sidebar.tsx`, `src/components/shared/GlobalSearchModal.tsx` y sus tests.
- **Qué:** PD2.
- **Aceptación:** un rol con solo `transferencias:page` ve "Transferencias" y no "Sucursales", y no entra a `/sucursales`; aparece en el editor de roles de tiendas y proveedores.
- **Verificación:** `npx vitest run src/lib/constants src/lib/permissions src/lib/tenant src/components/dashboard src/app/api/roles`

### T03 — Descontar el disponible

- **Archivos:** `src/lib/stock/disponible.ts` y su test.
- **Qué:** PD3.
- **Aceptación:** con 40 en stock y 30 reservadas, 15 no alcanza e informa 10; si falla un renglón no se escribe ninguno y se informan todos los que faltan; sin fila de stock, el disponible es 0; no mira `PermiteStockNegativo`; 0,355 con 0,355 alcanza. Las funciones existentes no cambian.
- **Verificación:** `npx vitest run src/lib/stock`

### T04 — Crear, editar, enviar, recibir y anular

- **Archivos:** `src/lib/stock/transferencias.ts`, `src/lib/validations/transferenciaStock.schema.ts` y sus tests (nuevos).
- **Qué:** D1 a D8 y D14, con PD4 a PD8. Cada función abre su transacción o usa la que recibe.
- **Aceptación:**
  - los escenarios de la spec §6 sobre envío, recepción, diferencias y anulación, con sus textos exactos;
  - si la transacción falla, el número no se consume;
  - un combo, un artículo que no descuenta stock, uno repetido o una cantidad 0 responden 400; un id de otro comercio, 404;
  - se puede recibir y anular aunque el artículo se haya desactivado en el camino;
  - recibir 0 en todos los renglones queda `RECIBIDA` con diferencias.
- **Verificación:** `npx vitest run src/lib/stock src/lib/validations`

### T05 — Sugerencia, artículos y listado

- **Archivos:** `src/lib/stock/transferenciasConsultas.ts` y su test (nuevos).
- **Qué:** PD9 y PD10, el buscador de artículos y los destinos.
- **Aceptación:** yerba con 2, mínimo 10 y 40 en el origen propone 8; con 5 en el origen propone 5; sin stock en el origen se informa y no se agrega; usa el mínimo de la sucursal y, si no tiene, el del artículo; con 8 en camino no propone nada (PQ1). "Pendiente hace N días" sale con más de 2 días, en hora argentina.
- **Verificación:** `npx vitest run src/lib/stock`

### T06 — Rutas y avisos

- **Archivos:** `src/app/api/sucursales/transferencias/**` salvo `imprimir`, y `src/lib/stock/transferenciasAvisos.ts`, con sus tests.
- **Qué:** las rutas del plan y PD11. `getAuthContext` va **dentro** del `try`.
- **Aceptación:** sin permiso, 403; sin sucursal activa, 400; recibir desde otra sucursal, 403; recibir dos veces, 409; los avisos de D10 llegan a quien corresponde y no a quien hizo la acción; si el aviso falla, la respuesta sigue siendo correcta.
- **Verificación:** `npx vitest run src/app/api/sucursales src/app/api/permisos-rutas.test.ts src/lib/stock`

### T07 — Sucursales, reinicio y borrado de artículos

- **Archivos:** `src/app/api/sucursales/[id]/route.ts`, `src/lib/tenant/reset.ts`, `src/app/api/productos/route.ts` (solo el mensaje del borrado definitivo) y sus tests.
- **Qué:** D13, C4, C5 y PD5.
- **Aceptación:** con una `ENVIADA`, desactivar y dar de baja el origen o el destino responden 400 con el texto de D13; con borradores, recibidas o anuladas se puede; el reinicio borra las transferencias, y simulado no toca nada.
- **Verificación:** `npx vitest run src/app/api/sucursales src/lib/tenant src/app/api/productos`

### T08 — Hoja para imprimir

- **Archivos:** `src/lib/stock/pdf/HojaTransferenciaA4.tsx` y `generarPdfTransferencia.ts`, `src/app/api/sucursales/transferencias/[id]/imprimir/route.ts` y sus tests (nuevos).
- **Qué:** D12, con el estilo de `HojaCargaA4`.
- **Aceptación:** número, origen, destino, fecha, renglones con hasta 3 decimales, columna en blanco para lo recibido y firmas; 100 renglones pasan de página con el encabezado repetido; una de otro comercio, 404.
- **Verificación:** `npx vitest run src/lib/stock src/app/api/sucursales`

### T09 — Listado, armado y envío

- **Archivos:** `src/app/(dashboard)/sucursales/transferencias/**`, `src/components/sucursales/transferencias/` (listado y formulario) y sus tests.
- **Qué:** §5.4 (listado, nueva y editar borrador), D9, D15 y PD12.
- **Aceptación:** con una sola sucursal, el aviso de D15 y "Nueva" desactivado; el buscador no ofrece combos ni artículos sin stock propio; "Completar…" no duplica renglones ni pisa cantidades editadas; "Enviar" pide confirmación; si no alcanza, marca cada renglón con lo disponible; sin `transferencias:set` no hay botones para operar.
- **Verificación:** `npx vitest run src/components/sucursales`

### T10 — Detalle, recepción y anulación

- **Archivos:** `src/components/sucursales/transferencias/` (detalle y recepción), su página y sus tests.
- **Qué:** §5.4 (detalle y recibir), D8 y D12.
- **Aceptación:** lo recibido viene precargado, un valor con coma se ve y las diferencias se resaltan antes de confirmar; "Recibir" solo con el destino activo y "Anular" solo con el origen; muestra quién hizo cada paso y cuándo.
- **Verificación:** `npx vitest run src/components/sucursales`

### T11 — Concurrencia

- **Archivos:** `src/lib/stock/transferencias.concurrent.test.ts` (nuevo; se saltea sin `STOCK_DB_TESTS=1`).
- **Qué:** contra PostgreSQL, con comercio propio: dos envíos de 8 con 10 en stock; un envío y una venta por lo último; recibir dos veces a la vez; recibir y anular a la vez; enviar y desactivar el destino a la vez; dos borradores a la vez con números distintos.
- **Aceptación:** en cada caso gana una sola operación (o las dos, en el último), el stock total cierra y nunca queda negativo.
- **Verificación:** `STOCK_DB_TESTS=1 npx vitest run src/lib/stock/transferencias.concurrent.test.ts`, con autorización

### T12 — E2E

- **Archivos:** `e2e/journey/10-sucursales.spec.ts` y `README-fase-11.md`.
- **Qué:** desde Casa Central, enviar a la sucursal de prueba; intentar desactivarla (no deja); cambiar de sucursal, recibir con una diferencia y volver; comprobar el stock de las dos.
- **Aceptación:** la fase 11 en verde y, después, la suite completa.
- **Verificación:** `npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1`

### T13 — Documentación y cierre

- **Archivos:** `docs/modules/sucursales.md`, `docs/modules/permisos.md`, `docs/API.md`, `docs/TESTING.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, los índices de specs, la spec y estas tareas.
- **Aceptación:** los documentos dicen lo mismo que el código y los enlaces funcionan.
