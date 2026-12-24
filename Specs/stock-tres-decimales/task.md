# Tareas — SPEC-STOCK-002: stock con 3 decimales

Spec: [spec.md](spec.md) v1.1.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ cerrada el 23/12/2026; plan y tareas aprobados por Albano el 22/12/2026.
**Fases E2E afectadas:** 4 Productos (`03-productos.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`), 13 Viaje completo (`12-viaje-completo.spec.ts`), 14 Portal (`13-portal-proveedores.spec.ts`)
**Suite completa:** sí, al cierre: cambia el esquema y el stock de todos los módulos.
**Migración:** una, `stock_tres_decimales`. Aplicarla en la base de prueba está autorizado por Albano (22/12/2026).

## Reglas de ejecución

- Una tarea por agente implementador, con sus tests; el líder valida contra la spec antes de seguir.
- Se cambian solo las líneas del [inventario](plan.md#inventario). Si aparece otra, se anota en el plan antes de tocarla.
- **Ningún importe esperado de un test existente se modifica.**
- Dos commits, a pedido de Albano: la migración, el esquema y las specs se suben antes (22/12/2026), para que quien comparta la base pueda migrar; el código, al cerrar. Una tarea ✅ puede no estar todavía en `master`.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Tests del comportamiento actual | — | ✅ |
| T02 | Funciones de cantidad | — | ✅ |
| T03 | Esquema y migración | Autorización | ✅ |
| T04 | Núcleo: disponible, reservas y bajas | T01, T02 | ✅ |
| T05 | Venta y combos | T04 | ✅ |
| T06 | Artículos | T02 | ✅ |
| T07 | Pedidos del Portal | T04 | ✅ |
| T08 | Entregas | T07 | ✅ |
| T09 | Recepción y factor | T08 | ✅ |
| T10 | Revisión final y concurrencia | T03, T05 a T09 | ✅ |
| T11 | E2E | T10 | ✅ |
| T12 | Documentación y cierre | T11 | ✅ |

---

### T01 — Tests del comportamiento actual

- **Archivos:** `src/lib/stock/cantidades.caracterizacion.test.ts` (nuevo).
- **Qué:** con cantidades de hasta 2 decimales, fijar disponible, reserva, baja, control y descuento de la venta, consolidación del pedido, diferencia de una parada y unidades e importes de la recepción.
- **Aceptación:** pasan sobre el código sin cambios. No se modifican en las tareas siguientes.
- **Verificación:** `npx vitest run src/lib/stock`

### T02 — Funciones de cantidad

- **Archivos:** `src/lib/stock/cantidad.ts` y su test (nuevos); `src/lib/ventas/cantidadPos.ts`.
- **Qué:** PD1.
- **Aceptación:** `0,1 × 3` da 0,3; `combosPosibles(0.6, 0.2)` y `(0.3, 0.1)` dan 3; con requerido 0 no divide; `9.645`, `9.5` y `12` se muestran `9,645`, `9,5` y `12`; negativos correctos; los tests de `cantidadPos` pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/stock/cantidad src/lib/ventas/cantidadPos src/store`

### T03 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/<fecha>_stock_tres_decimales/migration.sql`.
- **Qué:** las columnas de la spec §6, con PD7. El líder la aplica en la base de prueba después de la autorización, con una copia previa de los valores para comparar.
- **Aceptación:** A12; `prisma migrate status` sin pendientes ni diferencias.
- **Verificación:** `npx prisma validate`, y la comparación de antes y después.

### T04 — Núcleo

- **Archivos:** `src/lib/stock/disponible.ts`, `src/lib/stock/bajas.ts` y sus tests.
- **Qué:** R2 y R5.
- **Aceptación:** A6 y A8; reservar y liberar 0,355 deja la reserva en 0; T01 pasa igual.
- **Verificación:** `npx vitest run src/lib/stock`

### T05 — Venta y combos

- **Archivos:** `src/lib/ventas/crearVenta.ts`, `src/lib/services/comprobantes.ts`, `src/app/api/ventas/productos/route.ts`, las pantallas del POS del inventario (`VentaProductoCard`, `VentaGrid`, avisos de `VentasScreen`) y sus tests.
- **Qué:** R1 y R3, D4 y PD3.
- **Aceptación:** A1, A3 y A5; el aviso de stock insuficiente no muestra números como 0,30000000000000004; la nota de crédito de un combo devuelve lo mismo que bajó. T01 no cubre esa devolución: agregar su test acá, primero con 2 decimales sobre el código sin cambios.
- **Verificación:** `npx vitest run src/lib/ventas src/lib/services src/app/api/ventas src/app/api/comprobantes`

### T06 — Artículos

- **Archivos:** `src/app/api/productos/route.ts`, `src/lib/validations/producto.schema.ts`, `ProductoForm.tsx`, `ComboCRUD.tsx`, `ProductoCRUD.tsx` y sus tests.
- **Qué:** PD5 y PD6, y "cuántos combos alcanzan".
- **Aceptación:** A4 (edición y "Sumar stock") y A9; editar sin tocar el stock no lo cambia.
- **Verificación:** `npx vitest run src/app/api/productos src/components/productos src/lib/validations`

### T07 — Pedidos del Portal

- **Archivos:** los de `src/lib/pedidos/`, las tres rutas y `src/components/portal-proveedor/pedidos/` del inventario, con sus tests.
- **Qué:** R4 al facturar, reponer y resolver diferencias.
- **Aceptación:** A7, primera parte; `revision.ts` 87 y `carrito.ts` 595 sin cambios.
- **Verificación:** `npx vitest run src/lib/pedidos src/app/api/marketplace src/app/api/portal-proveedor src/components/portal-proveedor/pedidos`

### T08 — Entregas

- **Archivos:** los de `src/lib/entregas/` y `src/components/portal-proveedor/entregas/` del inventario, con sus tests.
- **Qué:** comparar y sumar en milésimas; los cobros siguen en centavos.
- **Aceptación:** A7, segunda parte, y A10 en la hoja de carga.
- **Verificación:** `npx vitest run src/lib/entregas src/components/portal-proveedor/entregas src/app/api/caja/pendientes-entregas`

### T09 — Recepción y factor

- **Archivos:** los de `src/lib/marketplace/recepcion/` y `src/components/marketplace/` del inventario, con sus tests.
- **Qué:** R1 en la recepción y D9. El texto "hasta 2 decimales" pasa a 3.
- **Aceptación:** A13; costos, reparto de la factura y pagos sin cambios.
- **Verificación:** `npx vitest run src/lib/marketplace src/components/marketplace`

### T10 — Revisión final y concurrencia

- **Archivos:** `src/lib/pedidos/pedidos.concurrent.test.ts`.
- **Qué:** la búsqueda del plan (Riesgos), A2 con cálculo real en PostgreSQL, y dos ventas a la vez por 0,355 con 0,355 en stock: gana una.
- **Aceptación:** A2 y A11; ninguna cantidad con redondeo a 2 en los archivos del inventario.
- **Verificación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`; `PEDIDOS_DB_TESTS=1 npx vitest run src/lib/pedidos/pedidos.concurrent.test.ts`, con autorización.

### T11 — E2E

- **Archivos:** `07-ventas.spec.ts` y el README de la fase 8.
- **Qué:** comprobar el stock guardado después de 8.31 y 8.32.
- **Aceptación:** baja 0,355 y 0,250 exactos; después, la suite completa en verde.
- **Verificación:** `npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1`

### T12 — Documentación y cierre

- **Archivos:** `AGENTS.md`, `docs/ARCHITECTURE.md`, los módulos `productos.md`, `ventas.md`, `pedidos-b2b.md`, `entregas.md` y `recepcion-tienda.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, los índices y la spec.
- **Qué:** la regla nueva (cantidades con 3 decimales, importes con 2) y el cierre.
- **Aceptación:** los documentos dicen lo mismo que el código y los enlaces funcionan.
