# Tareas — SPEC-FISC-004: gestión general de comprobantes

Spec: [spec.md](spec.md) v1.2.1 · Plan: [plan.md](plan.md)

**Estado:** ✅ Aprobado por Albano el 24/12/2026, con PD1 a PD13. 🟢 Cerrada el 24/12/2026.
**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`) y 10 Empleados y roles (`09-empleados-roles.spec.ts`).
**Suite completa:** sí, al cierre.
**Migración:** una, `…_gestion_comprobantes`, solo de agregado. Se aplica con autorización explícita.

## Reglas de ejecución

- Una tarea por vez, con sus tests, validada contra la spec antes de seguir.
- ARCA, siempre simulado.
- No se tocan `serieFiscal.ts`, `recuperacion.ts` ni `facturacion.service.ts`. Si hiciera falta, se frena y se consulta.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T1 | Filtros y estado fiscal en la base | — | ✅ |
| T2 | Migración | Autorización | ✅ |
| T3 | Rutas del listado y los contadores | T1, T2 | ✅ |
| T4 | Lotes: listado, pre-resumen y verificación masiva | T2 | ✅ |
| T5 | Actividad reciente, nombres y corrección sin registro | — | ✅ |
| T6 | Documentos sin CAE: ticket y compartir | — | ✅ |
| T7 | Pantalla Comprobantes | T3 | ✅ |
| T8 | Acciones masivas y Actividad fiscal | T4, T5, T7 | ✅ |
| T9 | Dashboard y Caja Actual | T1, T7 | ✅ |
| T10 | E2E | T6 a T9 | ✅ |
| T11 | Documentación y cierre | T10 | ✅ |

---

### T1 — Filtros y estado fiscal en la base

- **Archivos:** `src/lib/comprobantes/listado.ts`, `src/lib/facturacion/estadoVisibleDb.ts`, `src/lib/validations/listadoComprobantes.schema.ts` y sus tests (nuevos).
- **Qué:** PD2 a PD6. Esquema de filtros, alcance por sucursal y la expresión de los 8 estados.
- **Aceptación:**
  - para toda combinación de estado, subestado, CAE, número, tipo, uso de ARCA y turno vencido, coincide con `estadoVisibleDe()`;
  - un estado, tipo o fecha inválidos dan 400;
  - los días se cuentan en hora Argentina.
- **Verificación:** `npx vitest run src/lib/comprobantes src/lib/facturacion src/lib/validations`

### T2 — Migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/…_gestion_comprobantes/migration.sql`.
- **Qué:** plan §5.
- **Aceptación:** el SQL no contiene `DROP`, `UPDATE` ni `DELETE`; no toca los índices parciales de FISC-003; los tests existentes pasan sin cambios.
- **Verificación:** SQL revisado y aplicado con autorización; `npx prisma migrate status`, `npx tsc --noEmit`, `pnpm test`. Reiniciar `next dev` después.

### T3 — Rutas del listado y los contadores

- **Archivos:** `src/app/api/comprobantes/route.ts`, `src/app/api/comprobantes/resumen/route.ts` (nuevo), sus tests y `src/app/api/permisos-rutas.test.ts`.
- **Qué:** PD1 y plan §6.
- **Aceptación:**
  - con 120 comprobantes entre cajas abiertas y cerradas de dos sucursales, un usuario de una sola ve los de la suya y la página 3 es correcta;
  - pedir por filtro una sucursal sin acceso da 403; otro comercio nunca aparece;
  - la suma de los contadores coincide con el total sin filtro de estado;
  - no aparecen compras ni datos fiscales internos (XML);
  - el detalle responde igual que hoy a quien tiene `ventas:get`.
- **Verificación:** `npx vitest run src/app/api/comprobantes src/app/api/permisos-rutas.test.ts`

### T4 — Lotes: listado, pre-resumen y verificación masiva

- **Archivos:** `src/lib/facturacion/lotes.ts`, `src/lib/validations/loteFiscal.schema.ts`, `src/app/api/facturacion/lotes/route.ts`, `…/lotes/previa/route.ts`, `…/lotes/verificar/route.ts` y sus tests.
- **Qué:** PD9 a PD13.
- **Aceptación:**
  - el pre-resumen no escribe nada y da los mismos elegibles y excluidos que el lote creado enseguida;
  - la verificación deja la factura idéntica y distingue vigente, detectado en ARCA sin consolidar, no figura y error de consulta;
  - una verificación cortada a la mitad se retoma sin repetir lo ya verificado; cancelarla frena solo lo pendiente;
  - una factura fuera de plazo no entra sin fecha nueva;
  - quien solo tiene `comprobantes:get` puede verificar y no autorizar;
  - los lotes de autorización de Caja Actual funcionan igual.
- **Verificación:** `npx vitest run src/lib/facturacion src/app/api/facturacion src/app/api/cron`; concurrencia en PostgreSQL con autorización.

### T5 — Actividad reciente, nombres y corrección sin registro

- **Archivos:** `src/app/api/facturacion/actividad/route.ts` (nuevo), `src/app/api/facturacion/electronica/[id]/intentos/route.ts`, `src/components/comprobantes/HistorialFiscal.tsx`, el PATCH de `src/app/api/comprobantes/route.ts` y sus tests.
- **Aceptación:**
  - la actividad respeta comercio y sucursal, y no expone secretos;
  - el historial muestra el nombre de quien actuó, o "Proceso automático";
  - una factura en `No` sin registro de ARCA admite corregir fecha o tipo; un presupuesto no;
  - las verificaciones se ven como consultas, no como intentos.
- **Verificación:** `npx vitest run src/app/api/facturacion src/app/api/comprobantes src/components/comprobantes`

### T6 — Documentos sin CAE: ticket y compartir

- **Archivos:** `src/components/ventas/TicketImpresion.tsx`, `src/lib/comprobantes/compartible.ts`, `src/lib/comprobantes/enlaces.ts`, `src/components/comprobantes/CompartirComprobante.tsx`, `src/app/api/cron/reservas-pedidos/route.ts` y sus tests.
- **Qué:** PD7 y PD8. Antes del código, actualizar R4 en [SPEC-COMP-002](../link-compartir-comprobante/spec.md) con su historial.
- **Aceptación:**
  - una Factura B en `No` imprime la leyenda, sin QR ni pie fiscal, y no permite un link nuevo;
  - un presupuesto, y una factura de un comercio sin ARCA, se comparten como hoy;
  - un link que ya existía sigue abriendo;
  - una factura con CAE imprime exactamente igual que antes.
- **Verificación:** `npx vitest run src/components/ventas src/components/comprobantes src/lib/comprobantes src/app/api/cron`

### T7 — Pantalla Comprobantes

- **Archivos:** `src/app/(dashboard)/comprobantes/page.tsx`, `src/components/comprobantes/ListadoComprobantes.tsx`, `src/hooks/useComprobantes.ts` (nuevos), `EstadoFiscalChip.tsx`, `Sidebar.tsx` y tests.
- **Qué:** plan §7: tabla, filtros en la dirección, contadores y acciones por fila.
- **Aceptación:**
  - sin `comprobantes:page` no aparece en el menú ni se puede entrar;
  - `No` es gris y no genera avisos;
  - cada fila ofrece solo las acciones de su estado y del permiso del usuario;
  - en un comercio sin ARCA no hay nada fiscal a la vista;
  - se puede usar en el teléfono.
- **Verificación:** `npx vitest run src/components/comprobantes src/components/dashboard` y revisión visual.

### T8 — Acciones masivas y Actividad fiscal

- **Archivos:** `src/components/comprobantes/ActividadFiscal.tsx`, `PrevioLoteModal.tsx` (nuevos), `ListadoComprobantes.tsx`, `src/components/caja/LoteFiscalProgreso.tsx` y tests.
- **Aceptación:**
  - antes de confirmar se ven seleccionados, elegibles y excluidos con su motivo;
  - al recargar, el lote sigue ahí con su desglose;
  - un lote con resultados mixtos no se muestra como exitoso;
  - cada ítem lleva a su comprobante; más de 500 pide achicar el filtro.
- **Verificación:** `npx vitest run src/components/comprobantes src/components/caja`

### T9 — Dashboard y Caja Actual

- **Archivos:** `src/app/api/dashboard/arca/route.ts`, `src/hooks/useDashboard.ts`, la sección Comprobantes del Dashboard, `src/components/caja/CajaActual.tsx` y tests.
- **Aceptación:**
  - el Dashboard cuenta sin límite de 5 días y coincide con los contadores del listado;
  - cada contador lleva al listado filtrado; `No` es neutral;
  - Caja Actual enlaza al listado de esa caja y conserva sus acciones y su límite de 50 movimientos.
- **Verificación:** `npx vitest run src/app/api/dashboard src/components/caja src/components/dashboard`

### T10 — E2E

- **Archivos:** `06-caja.spec.ts` (7.31 y 7.32), `07-ventas.spec.ts` (8.15 y 8.38), `11-analiticas.spec.ts` (12.5c) y sus README. El acceso por rol se prueba en 7.31 con el cajero; `09-empleados-roles.spec.ts` ya cubría el módulo en el editor de roles (10.17).
- **Qué:** buscar y filtrar una venta de una caja cerrada, abrir su detalle, la leyenda del ticket, el enlace desde la caja y el acceso por rol.
- **Aceptación:** fases 7, 8 y 10 en verde y después la suite completa. Se informa lo que falle, sin atribuirlo a la latencia sin comprobarlo.

### T11 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/modules/facturacion-afip.md`, `docs/modules/ventas.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/ESTADO_ACTUAL.md`, `Specs/README.md` y esta carpeta.
- **Verificación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y `npx prisma migrate status`.
