# SPEC-STOCK-002 — Plan de implementación

> **Estado (22/12/2026):** ✅ **aprobado por Albano**; ejecutado y cerrado el 23/12/2026. Cubre la [spec](spec.md) v1.1.0. Parte del código de `3cb714e`.

**Objetivo:** que toda cantidad de stock se calcule, compare y guarde con 3 decimales, sin mover un centavo en los importes.

Una migración. **Sin** rutas, permisos ni dependencias nuevas.

## Decisiones técnicas

- **PD1. Un archivo para las cantidades:** `src/lib/stock/cantidad.ts`, con funciones puras. Lo usan el servidor y las pantallas.
  - `redondearCantidad(n)`: se muda desde `cantidadPos.ts`, que la sigue exportando para no tocar el POS. Es la que ya limpia el error de coma flotante.
  - `milesimas(n)`: entero para comparar y sumar. Reemplaza a `aCentavos` y `* 100` cuando el dato es una cantidad.
  - `combosPosibles(stock, requerido)`: división entera en milésimas (D4). Reemplaza los cuatro `Math.floor(stock / requerido)`.
  - `textoCantidad(n)`: hasta 3 decimales, coma y sin ceros de más (D6).
- **PD2. `redondear2` no cambia.** Es de los importes y la usan pagos, totales y costos. Se reemplaza **solo** en las líneas del inventario.
- **PD3. Redondear al calcular y al guardar.** El producto cantidad × requerido se redondea antes de sumarlo al control previo y antes del `UPDATE`, así los dos usan el mismo número (R3).
- **PD4. Las tolerancias de 0,0005 quedan.** Son menores que un gramo, así que distinguen 0,001.
- **PD5. Validaciones:** los esquemas de artículos redondean `Stock`, `StockAnterior`, `StockMinimo` y `LimiteVenta` (D8). El factor, en cambio, avisa si tiene más de 3 decimales (D9).
- **PD6. Pantalla de artículos:** el paso de stock y stock mínimo es 0,001 en un `PESO`. En un `UNIDAD` queda como hoy.
- **PD7. Migración a mano**, solo con `ALTER COLUMN … TYPE DECIMAL(18,3)`, juntando las columnas de una tabla en una sentencia para reescribirla una vez. Se aplica con `prisma migrate deploy`, que nunca propone un reset, y no con `migrate dev`.

## Inventario

**Pasa a cantidades** (líneas de `3cb714e`):

| Archivo | Líneas |
|---|---|
| `src/lib/stock/disponible.ts` | 69, 78, 124, 221 |
| `src/lib/stock/bajas.ts` | 85, 88, 155 |
| `src/lib/ventas/crearVenta.ts` | Reserva propia más disponible; `reqQty` y el acumulado `required` |
| `src/lib/services/comprobantes.ts` | `cantidadDescontar` de los combos; `cantidad` de `detalleComprobanteSchema`, que se redondea al validar (D8): así el control, el renglón y el descuento usan el mismo número *(agregada en T05)* |
| `src/lib/validations/compra.schema.ts` | `cantidad` del renglón de compra: se redondea al validar (D8) *(agregada al cierre)* |
| `src/components/ventas/VentasScreen.tsx` | Sumas que se comparan con el disponible: carrito más lo que se agrega, renglón editado más los otros del mismo artículo, y disponible más la reserva del pedido (R3) *(agregadas en T05)* |
| `src/lib/pedidos/facturarPedido.ts` | 241, 245, 333 |
| `src/lib/pedidos/crearPedido.ts` | 227, 677 |
| `src/lib/pedidos/carrito.ts` | 168 |
| `src/lib/pedidos/diferencias.ts` | 154, 186, 200 |
| `src/lib/pedidos/vencimiento.ts` | 327 |
| `src/app/api/marketplace/pedidos/route.ts` | 72 |
| `src/app/api/portal-proveedor/pedidos/route.ts` | 422 |
| `src/app/api/portal-proveedor/pedidos/desde-factura/route.ts` | 192 |
| `src/lib/entregas/parada.ts` | 328, 337, 598, 611, 671 |
| `src/lib/entregas/hoja.ts` | 240, 259, 297 |
| `src/lib/entregas/carga.ts` | `sumar`, 238: solo la usan los bultos de "Para entregar" *(agregada en T08)* |
| `src/lib/entregas/pdf/textos.ts` | `cantidadAr`: pasa a 3 decimales y **conserva el separador de miles** (R7) |
| `src/components/portal-proveedor/entregas/` | `cuerpoEntrega.ts` 76, 129, 132, 137; `FormularioEntrega.tsx` 302; `tipos.ts` 342, 355, 387 a 389 |
| `src/components/portal-proveedor/pedidos/` | `entrega.ts` 155; `tipos.ts` 377 y `formatearCantidad` |
| `src/lib/marketplace/recepcion/` | `calculos.ts` 104, 125, 371, 378, 387, 453; `comun.ts` 104, 170; `confirmar.ts` 195, 349; `pantalla.ts` 339, 375, 514; `pendientes.ts` 476; `asociaciones.ts` 223, 229 |
| `src/components/marketplace/` | `recepcion/presentacion.ts` 164, 184, 186, 277; `asociaciones/EditarAsociacionModal.tsx` 36; `asociaciones/ArticulosAsociados.tsx` 32 |
| Recepción, agregadas en T09 | `calculos.ts` 104 (`factorSugerido` guardado) y 435 (`cantidadCubiertaPorNc`); `comun.ts` 108 (lo que devuelve `validarFactor`); `presentacion.ts` 70, 104, 105 y 168 (`numeroATexto` no cambia: también es de importes); `RenglonRecepcion.tsx`: los campos Factor y Recibido pasan a texto con teclado decimal, porque un campo numérico muestra vacío un valor precargado con coma |
| Muestran stock (D6) | `ProductoCard`, `CompraProductoCard`, `GlobalSearchModal`, panel de inicio, `notificaciones.ts`, `resumen/diario.ts`; en el POS, `VentaProductoCard`, `VentaGrid` y los avisos de `VentasScreen` |
| Control al bajar el stock (R2) | `api/productos/route.ts`: `actual + delta` |
| Combos | `api/productos/route.ts` 244; `api/ventas/productos/route.ts` 245, 249; `ComboCRUD.tsx` 469 |

**Se queda como importe, aunque la línea hable de cantidades:** `carrito.ts` 595; `revision.ts` 87 (es crédito disponible); `calculos.ts` 120, 153 y 203; `comun.ts` 174 y 175; `pantalla.ts` 319 y 320; `presentacion.ts` 307 a 312; `notaCreditoProveedor.ts` 200; `entregas/tipos.ts` 443.

## Orden

1. **Red de seguridad:** tests del comportamiento actual con hasta 2 decimales (R7).
2. **Base:** funciones, migración y núcleo de stock.
3. **Módulos:** venta y combos, artículos, pedidos, entregas y recepción.
4. **Concurrencia, E2E, documentación y cierre.**

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Cambiar un importe | El inventario dice qué línea es cada cosa, y los importes esperados de los tests no se tocan |
| Una cantidad que quedó a 2 decimales | En T10, revisión de `redondear2`, `toFixed(2)`, `aCentavos` y `* 100` en los archivos del inventario |
| El código nuevo llega antes que la migración | Funciona, pero la base sigue guardando 2 decimales. En cada ambiente, la migración va primero |
| La base de prueba tiene migraciones de otra rama | Antes de aplicar, `prisma migrate status` y aviso al compañero |

## Puntos de control

- **Después de T01:** los tests nuevos pasan sobre el código **sin cambios**.
- **Antes de T03:** autorización de Albano para aplicar la migración en la base de prueba.
- **Después de T09:** `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet`.
- **Antes de T10:** autorización para los tests de concurrencia sobre la base de prueba.
- **Cierre:** suite E2E completa.
