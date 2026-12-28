# 🏷️ Catálogo, productos y stock — PuntoX

**Actualizado:** 16 de diciembre de 2026 (lo reservado por pedidos B2B y el aviso de D15, por SPEC-PROV-005)

Artículos y combos, sus catálogos (marcas, rubros, unidades), listas de precios, stock por sucursal y fotos.

---

## 1. Documentos relacionados

| Documento | Qué cubre |
|---|---|
| [base-comun-articulos.md](base-comun-articulos.md) | Base común de artículos: copiar uno que ya cargó otro comercio, aporte automático y panel del superadmin (SPEC-ART-001) |
| [productos-cache-imagenes.md](productos-cache-imagenes.md) | Diseño original del cache de fotos (04/08/2026), reemplazado por la base común |
| [guias/imagenes.md](../guias/imagenes.md) | Redimensión y conversión a WebP en el navegador antes de subir a Supabase Storage (implementado 05/08/2026) |
| [archivo/productos-stock-por-sucursal.md](../archivo/productos-stock-por-sucursal.md) | Bitácora de la migración a `ArticuloStock` (histórica; lo vigente está en este documento) |

## 2. Modelo

| Modelo | Qué guarda |
|---|---|
| `Articulo` | Del comercio: código interno, código de barras (`CodigoBarraGenerado` si se generó), descripción, marca, rubro, IVA, unidad, `PrecioCosto`, foto, `StockMinimo`, `DescuentaStock`, `PermiteStockNegativo`, `TipoVenta` (`UNIDAD` / `PESO`), `EsCombo`, límite de venta por horario. `Articulo.Stock` está **deprecado**: usar `ArticuloStock` |
| `ArticuloStock` | Cantidad por `(ArticuloId, SucursalId)`, y desde SPEC-PROV-005 `CantidadReservada` (lo reservado por pedidos B2B, 0 por defecto). **Disponible = Stock − CantidadReservada**, calculado solo en `src/lib/stock/disponible.ts` ([pedidos-b2b.md](pedidos-b2b.md)) Stock, reservado y mínimo tienen 3 decimales (SPEC-STOCK-002); en un artículo por peso se cargan en pasos de 0,001. |
| `ListaPrecio` / `PrecioLista` | Listas (minorista, mayorista…) y, por artículo, `% de ganancia` y `PrecioFinal` |
| `ArticuloComboItem` | Componentes de un combo y su cantidad |
| `PromocionCantidad` | Descuento por llevar cierta cantidad |
| `Marca`, `Rubro`, `UnidadMedida` | Catálogos del comercio |
| `Iva` | Alícuotas: catálogo **global** de la plataforma (solo el superadmin las modifica) |
| `BajaArticulo` | Bajas de stock con motivo, por sucursal, con quién la registró. La escribe `registrarBaja()` (`src/lib/stock/bajas.ts`, SPEC-PROV-008), hoy solo desde las entregas con rotura o vencido; no hay pantalla de bajas |
| `ArticuloBase` (tabla `ImagenProductoCache`) | Base común de artículos, compartida entre comercios y sin datos comerciales |

## 3. Reglas

1. **Código interno y código de barras únicos** entre los productos activos del comercio (alta, edición y reactivación), `src/lib/productos/codigos.ts`. `GET /api/productos/ultimo-codigo` sugiere el siguiente libre (cuenta también los eliminados).
2. **Marcas, rubros y unidades sin nombres repetidos** (sin distinguir mayúsculas, acentos ni espacios); si coincide con uno desactivado, sugiere reactivarlo (`src/lib/catalogos/descripcionRepetida.ts`). Los errores se ven también al crearlos desde el formulario del producto.
3. **Precios**: cada lista calcula `PrecioFinal = costo × (1 + % / 100)`. Una compra actualiza el costo y recalcula los precios ([modules/compras.md](compras.md)).
4. **Actualización masiva** (`/productos/actualizar-precios`, `PATCH /api/precios/actualizar-masivo`; en el momento o programada, ver [cambios-precio.md](cambios-precio.md)): ajuste sobre el costo o sobre el **% de ganancia** de las listas de los productos elegidos (el precio final se recalcula desde el costo; sin costo, el artículo se omite), con vista previa y confirmación. El redondeo es compartido entre la ruta y la vista previa (`src/lib/precios/redondeo.ts`).
   - **Stock al editar** ([SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md)): el formulario y "Sumar stock" mandan `StockAnterior` y el servidor aplica solo la diferencia; dentro de la venta, un artículo sin stock negativo se descuenta solo si alcanza.
5. **Límite del plan**: crear artículos o combos controla el máximo de artículos del plan.
6. **Balanza**: artículos por peso o por unidad con código de barras de báscula (prefijo configurable en Configuración › Ventas).
7. **Lo reservado por pedidos** ([SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md)): solo un comercio que recibe pedidos B2B tiene reservas; para el resto nada cambia.
   - **Indicador "Reservado":** `GET /api/productos` devuelve `CantidadReservada` de la sucursal activa (0 en un combo). En `/productos` (`ProductoCRUD`), la tabla muestra "Reservado: N" bajo el stock y la vista de tarjetas, "Reservado por pedidos: N", solo si hay algo reservado.
   - **Stock por debajo de lo comprometido** (D15, `STOCK-10`): si al editar el stock de la sucursal el nuevo queda por debajo de lo reservado (y baja), `PATCH /api/productos` responde **400 `STOCK_BAJO_COMPROMETIDO`** ("Hay 8 reservadas para pedidos: el stock quedaría por debajo", `details.reservado`) sin escribir nada. La edición del artículo (`/productos/[id]`) lo muestra en `ConfirmarStockBajoModal` y, con "Confirmar", reenvía con `confirmarBajoComprometido: true`. Con la confirmación los pedidos **conservan su reserva** y el disponible queda negativo (el catálogo muestra "Sin stock"). Sin reservas, nunca aparece. "Sumar stock" (`AddStockModal`) todavía no muestra este aviso (ver el [ROADMAP](../ROADMAP.md)).
8. **Stock bajo**: cuando el stock de una sucursal queda en o por debajo del mínimo se crea una notificación; se resuelve sola al reponer (`isLowStock` en `src/lib/stock/lowStock.ts`; `triggerStockBajoNotifications` y `resolveStockNotifications`).
9. **Desactivar / borrar**: `DELETE ?Id=` alterna la baja lógica; en catálogos, `&permanente=true` borra si no está en uso.

## 4. Pantallas

| Ruta | Componente |
|---|---|
| `/productos` | `ProductoCRUD.tsx` (tabla o tarjetas, filtro "bajo stock", acciones masivas, impresión de códigos de barras `BulkPrintBarcodesModal`, carga de stock `AddStockModal`; en un comercio proveedor con `publicaciones:set`, la acción masiva "Publicar para clientes", ver [publicaciones-proveedor.md](publicaciones-proveedor.md)) |
| `/productos/new`, `/productos/[id]` | `ProductoForm.tsx`, `SeleccionarFotoModal.tsx` |
| `/productos/promociones-combo` (+ `new`, `[id]`) | `ComboCRUD.tsx`, `ComboForm.tsx` |
| `/productos/actualizar-precios` | `ActualizarPrecios/` |
| `/productos/cambios-precio` | `CambiosPrecio/` ([cambios-precio.md](cambios-precio.md)) |
| `/productos/listas-precios`, `/marcas`, `/rubros`, `/unidades` | CRUD con `GenericCrud` |

## 5. API

| Ruta | Métodos | Acceso |
|---|---|---|
| `/api/productos` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` (filtros `?q=`, `?bajoStock=true`, `?incluirInactivos=true`, `?tipo=`). El GET suma `CantidadReservada`; el PATCH acepta `confirmarBajoComprometido` (D15) |
| `/api/productos/[id]`, `/con-precios`, `/ultimo-codigo` | GET | `productos:get` |
| `/api/productos/buscar-foto`, `/buscar-foto-texto` | GET | `productos:get` (30 por minuto por usuario) |
| `/api/precios/actualizar-masivo` | PATCH | `productos:set` |
| `/api/precios/actualizar-masivo/vista-previa` | POST | `productos:get` |
| `/api/precios/cambios` | GET · PATCH | `productos:get` / `productos:set` |
| `/api/listas-precios`, `/api/marcas`, `/api/rubros`, `/api/unidades-medidas` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` |
| `/api/ivas` | GET (· POST · PATCH · DELETE) | `productos:get` (escritura: superadmin) |
| `/api/articulos-base` | GET | `productos:set` (60 por minuto por usuario) |
| `/api/admin/articulos-base` | GET · POST · PATCH · DELETE | Superadmin |

## 6. Tests

`src/app/api/{productos,productos/[id],productos/ultimo-codigo,marcas,rubros,unidades-medidas,ivas}/route.test.ts`, `src/components/productos/{ProductoCRUD,ProductoForm}.test.tsx`, `src/lib/productos/codigos.test.ts`, `src/lib/catalogos/descripcionRepetida.test.ts`, `src/lib/stock/lowStock.test.ts`, `src/lib/utils/barcode.test.ts`, `src/lib/adapters/producto.adapter.test.ts`, `src/test/validation/{producto,catalogos,iva}-validation.test.ts`, hook `useProductos`. SPEC-PROV-005: `src/lib/stock/disponible.test.ts`, `src/components/productos/ConfirmarStockBajoModal.test.tsx`, `src/app/(dashboard)/productos/[id]/page.test.tsx` y los casos de D15 en `src/app/api/productos/route.test.ts`. E2E: Fases 3 (maestros) y 4 (productos).
