# Tareas — SPEC-VENT-002, Etapa A: campo Cantidad / Peso en el POS

Spec: [spec.md](spec.md) v1.2.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ terminada el 22/12/2026; plan y tareas aprobados por Albano el mismo día.
**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 13 Viaje completo (`12-viaje-completo.spec.ts`), 14 Portal (`13-portal-proveedores.spec.ts`)
**Suite completa:** sí, al cierre: cambia cómo se cargan los artículos en todas las ventas.
**Migración:** ninguna.

## Reglas de ejecución

- Una tarea por agente implementador, con sus tests; el líder valida contra la spec antes de seguir.
- Los tests de T01 **no se modifican** en las tareas siguientes, salvo los pasos del flujo de búsqueda que la spec cambia (R1). Los de etiquetas quedan iguales.
- Un solo commit al cerrar la Etapa A, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Tests del comportamiento actual: etiquetas y buscador | — | ✅ |
| T02 | Interpretar la cantidad y redondear | — | ✅ |
| T03 | Redondeo del carrito | T02 | ✅ |
| T04 | Buscador: origen, avisos de búsqueda y búsqueda por código | T01 | ✅ |
| T05 | Campo Cantidad / Peso y su estado | T02, T03 | ✅ |
| T06 | Unión en la pantalla de venta y bloqueo del cobro | T04, T05 | ✅ |
| T07 | E2E | T06 | ✅ |
| T08 | Documentación y cierre | T07 | ✅ |

---

### T01 — Tests del comportamiento actual

- **Archivos:** `src/components/ventas/ProductSearch.etiquetas.test.tsx` (nuevo).
- **Qué:** probar `ProductSearch` con el `parseScaleBarcode` real y la API simulada.
- **Aceptación** (sobre el código sin cambios):
  - etiqueta con peso: `PESO` con los kilos de la etiqueta;
  - etiqueta con precio: `PESO` con precio ÷ precio por kilo de la lista elegida, a 3 decimales;
  - etiqueta en un `UNIDAD`: las unidades de la etiqueta, y 1 si trae 0;
  - báscula desactivada y dígito verificador inválido: el aviso de hoy, sin agregar;
  - código que no existe como etiqueta: sigue con la búsqueda normal;
  - `código*precio`, código exacto, varios resultados y ninguno.
- **Verificación:** `npx vitest run src/components/ventas/ProductSearch.etiquetas.test.tsx`

### T02 — Interpretar la cantidad y redondear

- **Archivos:** `src/lib/ventas/cantidadPos.ts` y su test (nuevos).
- **Qué:** `leerCantidad(texto, tipoVenta)` devuelve una cantidad, un código de barras o un error con su mensaje (R2 a R4); `redondearCantidad` (3 decimales) y `redondearCentavos`.
- **Aceptación:** A4; `0,355` y `0.355` dan lo mismo; `1.500` en un `PESO` es 1,5; 8, 12 y 13 dígitos son código, y 9 o 14 dígitos son error por máximo; `1,2,3`, letras y negativos son error.
- **Verificación:** `npx vitest run src/lib/ventas/cantidadPos.test.ts`

### T03 — Redondeo del carrito

- **Archivos:** `src/store/ventaStore.ts`, `src/store/ventaStore.redondeo.test.ts` (nuevo).
- **Qué:** R7 en todas las acciones que cambian cantidad o subtotal; exportar `calcularPrecio`.
- **Aceptación:** A13; 0,333 kg a $1.234,55 da $411,11; con cantidades enteras y precios de hasta 2 decimales, los totales no cambian.
- **Verificación:** `npx vitest run src/store src/components/ventas`

### T04 — Buscador

- **Archivos:** `src/components/ventas/ProductSearch.tsx`, `ProductSearch.test.tsx`.
- **Qué:** PD2 y PD3: `origen` en `onProductSelect`, aviso de inicio y fin de búsqueda, y una función para buscar un código desde afuera. Con un `PESO`, cerrar la cámara (D8).
- **Aceptación:** los tests de etiquetas de T01 pasan sin cambios; cada camino informa su origen; un error de red avisa el fin de la búsqueda.
- **Verificación:** `npx vitest run src/components/ventas/ProductSearch`

### T05 — Campo Cantidad / Peso y su estado

- **Archivos:** `src/components/ventas/CantidadInput.tsx`, `src/components/ventas/useArticuloEnEspera.ts` y sus tests (nuevos).
- **Qué:** spec §6.1 y §6.2, y los estados del plan, con la cola de PD4.
- **Aceptación:** etiqueta según el tipo; 1 seleccionado en `UNIDAD` y vacío en `PESO`; total previo con lista y promoción; `Enter`, `Esc`, `F2` y `F10`; Enter anticipado (A12) y códigos en cola.
- **Verificación:** `npx vitest run src/components/ventas/CantidadInput src/components/ventas/useArticuloEnEspera`

### T06 — Unión en la pantalla de venta

- **Archivos:** `src/components/ventas/VentasScreen.tsx`, `VentaFooter.tsx`, `VentaGrid.tsx`, `VentasScreen.cantidad.test.tsx` (nuevo), y los tests existentes de `VentasScreen`.
- **Qué:** R1, R4 a R6 y R8 a R11, foco, diseño en escritorio y celular, y el control en `handleFinalizeSale` (PD7). La grilla (`VentaGrid.tsx`) muestra `item.subtotal` en vez de recalcularlo sin redondear (hallazgo de T03, para cumplir A3).
- **Aceptación:** A1 a A16; el modo pedido sigue igual, salvo que agregar un artículo pasa por el campo.
- **Verificación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, y prueba a mano en escritorio y celular.

### T07 — E2E

- **Archivos:** `06-caja.spec.ts`, `07-ventas.spec.ts`, `12-viaje-completo.spec.ts`, `13-portal-proveedores.spec.ts` y el README de la fase 8.
- **Qué:** confirmar la cantidad (`#product-quantity-input`) donde hoy se agrega con un Enter o un clic. En la fase 8, sumar una venta por peso escrita a mano y otra con etiqueta.
- **Aceptación:** las cuatro fases en verde y después la suite completa.
- **Verificación:** `npx playwright test <fase> --project=chromium --workers=1`

### T08 — Documentación y cierre

- **Archivos:** `docs/modules/ventas.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `Specs/README.md`, `docs/README.md`, y la spec.
- **Qué:** flujo y atajos nuevos en el módulo; Etapa A como implementada y Etapa B pendiente.
- **Aceptación:** los documentos dicen lo mismo que el código y los enlaces funcionan.
