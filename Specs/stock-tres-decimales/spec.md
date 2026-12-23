# ⚖️ Especificación Técnica (SDD): Stock con 3 decimales

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-STOCK-002` |
| **Versión** | `1.1.0` |
| **Estado** | ✅ **Implementada y cerrada** (23/12/2026); aprobada por Albano (22/12/2026) |
| **Fecha de actualización** | 2026-12-23 |
| **Módulos relacionados** | Productos y stock, Ventas, Compras, Portal de Proveedores (pedidos, entregas y recepción) |
| **Plan y tareas** | [plan.md](plan.md) · [task.md](task.md), aprobados (22/12/2026) |
| **Depende de** | Nada. Conviene antes de las specs 13, 19 y 21 del Portal, que crean cantidades de stock nuevas |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-22 | Borrador: relevamiento del código y de la base de prueba, decisiones propuestas D2 a D8 y pregunta Q1. |
| 1.1.0 | 2026-12-22 | **Aprobada por Albano:** D2 a D8 como se propusieron y Q1 con "sí" (el factor también pasa a 3 decimales: D9 y A13). Actualizadas las specs 13, 19 y 21 (D7). |

---

## 1. Problema y objetivo

Una venta por peso guarda la cantidad con 3 decimales (gramos), pero el stock tiene 2 (decenas de gramos). Con 10 kg en stock, al vender 0,355 kg quedan 9,65 y no 9,645.

El desvío es de hasta 5 g por venta. A veces suma y a veces resta, pero con un peso que se repite va siempre para el mismo lado: 1.000 ventas de 0,355 kg dejan 5 kg de más en el sistema.

**Objetivo:** que el stock baje y suba exactamente lo que dicen la venta, la compra, la baja o la devolución.

## 2. Cómo funciona hoy

Relevado sobre `3cb714e`.

| # | Hecho | Dónde |
|---|---|---|
| E1 | Ya tienen 3 decimales: el renglón del comprobante (ventas y compras), la cantidad de cada componente de un combo y la de las promociones. | `DetalleComprobante`, `ArticuloComboItem`, `PromocionCantidad` |
| E2 | Tienen 2: stock, reservado, stock mínimo, límite de venta, bajas, y las cantidades de los pedidos del Portal. | `ArticuloStock`, `Articulo`, `BajaArticulo`, `DetallePedidoB2B` |
| E3 | **Cambiar solo las columnas no alcanza.** El código redondea cantidades a 2 decimales con la función de los importes (`redondear2`) al calcular el disponible, reservar, dar de baja, entregar y recibir. | `src/lib/stock/`, `src/lib/pedidos/`, `src/lib/entregas/`, `src/lib/marketplace/recepcion/` |
| E4 | "Sumar stock" acepta 3 decimales y avisa que se guardó, pero la base redondea a 2. | `AddStockModal.tsx` |
| E5 | El Portal solo publica artículos por unidad. Pero al facturar un pedido en el POS se puede agregar uno por peso: la factura guarda 0,355 kg y el renglón del pedido, 0,36. | `consolidarVenta()` en `facturarPedido.ts` |
| E6 | **Error que ya existe en combos:** por cómo calcula JavaScript, 3 combos que llevan 0,1 kg piden 0,30000000000000004 kg. Con 0,3 kg justos en stock, la venta se rechaza por stock insuficiente. Al revés, con 0,6 kg y 0,2 kg por combo, la pantalla dice que alcanza para 2 y alcanza para 3. | `crearVenta.ts`, `api/ventas/productos`, `api/productos`, `ComboCRUD.tsx` |
| E7 | No hay vistas, índices, triggers ni restricciones que dependan de estas columnas. En la base de prueba, la tabla más grande a cambiar tiene unas 240 filas. | Consultado el 22/12/2026 |

## 3. Alcance

**Incluye**

- Las columnas de E2 con 3 decimales.
- Una sola función para redondear cantidades, usada en todo lo que mueve, reserva, compara o muestra stock.
- El arreglo de los combos (E6): es el mismo problema de redondeo y toca las mismas líneas.
- Las pantallas donde se carga o se muestra una cantidad.

**No incluye**

- Importes, precios y costos: siguen con 2 decimales.
- Recalcular el stock histórico (D5).
- Publicar artículos por peso en el Portal, y pedirlos con decimales.
- Impedir decimales en el stock de los artículos por unidad: hoy se puede y sigue igual.
- Transferencias, carga del preventista y devoluciones del Portal: las hacen sus specs (D7).

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Precisión | El stock pasa a 3 decimales. | ✅ Aprobada por Albano (22/12/2026) |
| D2 | Columnas | Todas las de E2, no solo `Stock`. Si el reservado o el pedido quedan con 2, el disponible vuelve a desviarse. | ✅ Confirmada (22/12/2026) |
| D3 | Redondeo | Una función, `redondearCantidad`, en `src/lib/stock/`. `redondear2` queda solo para importes. Se redondea al calcular, no solo al guardar: así el control y el descuento usan el mismo número. | ✅ Confirmada (22/12/2026) |
| D4 | Combos | Lo que baja cada componente es cantidad × requerido, a 3 decimales. "Cuántos combos alcanzan" se calcula en milésimas enteras. | ✅ Confirmada (22/12/2026) |
| D5 | Lo ya desviado | **No se corrige solo.** Reconstruirlo exigiría saber el stock inicial real de cada artículo. Se arregla contando y cargando el stock, como hoy. | ✅ Confirmada (22/12/2026) |
| D6 | Cómo se muestra | Hasta 3 decimales, sin ceros de más: `9,645`, `9,5`, `12`. | ✅ Confirmada (22/12/2026) |
| D7 | Specs pendientes del Portal | Las cantidades que definen la 13 (devoluciones), la 19 (preventista) y la 21 (transferencias) pasan a `Decimal(18, 3)` en su texto, antes de implementarlas. | ✅ Confirmada (22/12/2026) |
| D8 | Más de 3 decimales | Lo que se escribe a mano se redondea a 3 en el servidor, sin error. | ✅ Confirmada (22/12/2026) |
| D9 | Factor de conversión | También pasa a 3 decimales. A diferencia de D8, con más de 3 avisa y no lo guarda, como hoy con más de 2. | ✅ Confirmada (22/12/2026) |

## 5. Reglas

- **R1.** Todo movimiento de stock (venta, compra, nota de crédito, devolución, baja, edición, "Sumar stock" y recepción) cambia el stock en la cantidad exacta del renglón, a 3 decimales.
- **R2.** Disponible = stock − reservado, a 3 decimales. Reservar y liberar usan la misma precisión.
- **R3.** Una venta por la cantidad exacta disponible se acepta. Una por 0,001 más se rechaza, salvo que el artículo permita stock negativo.
- **R4.** El renglón de un pedido del Portal guarda la misma cantidad que la factura, también en un artículo por peso agregado al facturar. Las cantidades entregadas y recibidas se comparan a 3 decimales.
- **R5.** Una baja de 0,001 es válida. Una que redondea a 0 se rechaza.
- **R6.** Stock y stock mínimo de un artículo por peso se cargan en pasos de 0,001.
- **R7.** Con cantidades de hasta 2 decimales, nada cambia: mismos totales, mismos avisos y mismo stock.

## 6. Datos y migración

Una migración, sin columnas nuevas. Pasan de `Decimal(18, 2)` a `Decimal(18, 3)`:

| Tabla | Columnas |
|---|---|
| `ArticuloStock` | `Stock`, `CantidadReservada`, `StockMinimo` |
| `Articulo` | `Stock` (en desuso, para que no quede distinto), `StockMinimo`, `LimiteVenta` |
| `BajaArticulo` | `Cantidad` |
| `DetallePedidoB2B` | `CantidadPedida`, `CantidadReservada`, `CantidadFacturada`, `CantidadEntregada`, `CantidadRecibida` |
| `AsociacionArticuloProveedor` | `Factor` |

- **No se pierden datos:** 9,65 pasa a 9,650.
- **Bloqueo:** PostgreSQL reescribe cada tabla y la bloquea mientras tanto. Con los tamaños de hoy es un instante; con clientes, se aplica fuera del horario de venta.
- **Orden:** primero la migración y después el código. El código actual funciona con las columnas nuevas; el nuevo, con las viejas, volvería a redondear.
- **Volver atrás:** se puede, pero se pierde el tercer decimal de lo cargado desde entonces.
- **Autorización:** se aplica solo en la base de prueba y con el permiso de Albano. Hay que avisarle antes a quien use la misma base.

## 7. Dónde se toca

| Área | Cambio |
|---|---|
| Núcleo de stock | `disponible.ts` y `bajas.ts` |
| Venta | `crearVenta.ts` (control previo) y `comprobantes.ts` (descuento y devolución de componentes de combos) |
| Artículos | API y formularios de productos y combos; "Sumar stock" ya envía 3 decimales |
| Pedidos | `facturarPedido.ts`, `crearPedido.ts`, `diferencias.ts`, `vencimiento.ts` y sus rutas |
| Entregas | `parada.ts`, `hoja.ts`, el formulario de entrega y la hoja de carga en PDF |
| Recepción | `calculos.ts`, `comun.ts`, `confirmar.ts`, `pendientes.ts`, `pantalla.ts` y su pantalla |

En esos archivos hay importes y cantidades mezclados. **Cada `redondear2` se revisa uno por uno**: cambiar el de un importe alteraría totales.

No cambian las rutas de la API, los permisos ni los números que ya se envían.

## 8. Criterios de aceptación

- [x] A1. Con 10 kg, vender 0,355 deja 9,645. La nota de crédito de esa venta lo devuelve a 10.
- [x] A2. Mil ventas de 0,355 kg sobre 1.000 kg dejan 645 kg exactos. *(Probado con el mismo `UPDATE` de la venta, mil veces en la base.)*
- [x] A3. Con 0,355 disponibles se venden 0,355; con 0,354 se rechaza y el aviso muestra los dos números.
- [x] A4. Comprar 12,345 kg suma 12,345. "Sumar stock" de 1,540 y editar el stock a 9,645 se guardan igual.
- [x] A5. Tres combos con 0,1 kg de un componente se venden con 0,3 kg en stock y lo dejan en 0. Con 0,6 kg y 0,2 por combo, alcanza para 3.
- [x] A6. Una baja de 0,125 kg baja 0,125; una de 0,0004 se rechaza.
- [x] A7. En un pedido facturado con 0,355 kg agregados, el renglón dice 0,355. Entregarlo completo no marca diferencia; entregar 0,350 marca 0,005.
- [x] A8. Con 1 kg y 0,355 reservados, el disponible es 0,645 en el POS y en la API.
- [x] A9. Un artículo por peso con mínimo 0,125 entra en "stock bajo" con 0,125 y no con 0,126.
- [x] A10. Las pantallas y la hoja de carga muestran `9,645`, `9,5` y `12`.
- [x] A11. Los tests actuales de ventas, compras, pedidos, entregas y recepción pasan sin cambiar los importes esperados.
- [x] A12. Después de migrar, todos los valores son iguales a los de antes.
- [x] A13. Un factor de 4,535 se acepta: recibir 2 cajas suma 9,070. Uno de 4,5355 se rechaza con un aviso.

## 9. Tests

- **Antes de cambiar código:** tests del comportamiento actual con cantidades de hasta 2 decimales, para cuidar R7.
- **Unitarios:** la función de redondeo, disponible, reservas, bajas, combos, entregas y recepción.
- **Concurrencia en PostgreSQL:** los casos de último stock de `pedidos.concurrent.test.ts`, más dos ventas a la vez por 0,355 kg con 0,355 en stock. Necesita autorización.
- **E2E:** en la fase 8, comprobar el stock guardado después de 8.31 (0,355 kg) y 8.32 (etiqueta de 250 g). **Suite completa al cierre: sí**, cambia el esquema y el stock de todos los módulos.

## 10. Riesgos

| Riesgo | Cómo se cuida |
|---|---|
| Cambiar por error el redondeo de un importe | Revisión uno por uno (§7) y A11 |
| Que quede una cantidad con redondeo a 2 | Búsqueda final de `redondear2`, `toFixed(2)` y `* 100` en los archivos de §7 |
| Choque con el trabajo en paralelo en el Portal | La 14 y la 18 casi no se cruzan. **La 13 toca entregas y recepción: tiene que empezar después de esta.** Avisar antes de migrar |

## 11. Preguntas

| # | Pregunta | Recomendación |
|---|---|---|
| Q1 | ✅ **Resuelta (22/12/2026): sí** (D9). ¿El **factor de conversión** de la recepción también pasa a 3 decimales? Dice cuántas unidades de la tienda entran por cada una del proveedor. Hoy admite 2: una caja de 4,535 kg se carga como 4,54 y suma 5 g de más por caja. | **Sí.** Ya se tocan esos archivos; suma la columna `Factor`, su validación y dos pantallas |

## 12. Límites

- **Siempre:** cantidades con `redondearCantidad`, importes con `redondear2`.
- **Preguntar antes:** aplicar la migración en cualquier base; tocar una cantidad fuera de §6.
- **Nunca:** recalcular stock existente, editar migraciones aplicadas o aceptar un reset de la base.
