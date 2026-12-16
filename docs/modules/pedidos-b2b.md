# Módulo: pedidos B2B con reserva de stock

> **Spec:** [SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) (v1.7.5), cerrada el 16/12/2026. Es la spec 8 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md) (paso 7).

La **tienda vinculada** ([vinculos-comerciales.md](vinculos-comerciales.md)) arma un **carrito por proveedor** desde el catálogo ([publicaciones-proveedor.md](publicaciones-proveedor.md)) y **envía el pedido**. El pedido **reserva el stock** en el depósito de pedidos del proveedor, así nadie más se lo lleva: ni otra tienda ni el mostrador del propio proveedor.

La reserva es **mixta**: el pedido de un cliente de confianza reserva al enviarse; el que necesita una decisión entra **en revisión** y reserva cuando el proveedor lo acepta.

**Para quién:**

- la **tienda**, que pide sin llamar ni mandar mensajes y sigue el estado de cada pedido;
- el **proveedor**, que recibe los pedidos en una bandeja con el stock ya apartado y carga los que le llegan por teléfono o WhatsApp.

Generar la venta desde el pedido, el vencimiento de las reservas y la fase E2E completa de la etapa 1 llegan con la spec 9 ([pedidos-b2b-venta](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md)).

## 1. Reglas de negocio

1. **Disponible** (D1, `STOCK-1`): `ArticuloStock.CantidadReservada` guarda lo reservado por pedidos en cada sucursal. **Disponible = Stock − CantidadReservada.** Reservar no toca el stock físico.
   - Se calcula en un solo lugar, [`src/lib/stock/disponible.ts`](../../src/lib/stock/disponible.ts); la spec 19 le va a restar lo que está en la calle.
   - Sin fila de stock en el depósito, el disponible es 0.
   - Un artículo que **no descuenta stock** no reserva ni se controla: siempre se puede pedir y nunca queda "a reponer" (`STOCK-11`).
2. **Reserva atómica** (R1): reservar y liberar son actualizaciones SQL condicionales dentro de la transacción del pedido.
   - `reservar()`: todo o nada, `"Stock" - "CantidadReservada" >= cantidad`.
   - `reservarHasta()`: lo que haya (pedir sin stock y aceptar), con `RETURNING`.
   - `liberar()`: nunca baja de 0.
3. **Carrito** (D3, D26): uno por proveedor, en el navegador (`localStorage`), separado por comercio y usuario. Cada renglón guarda solo el proveedor, el artículo y la cantidad; en cada cambio la pantalla pide `POST /api/marketplace/carrito/validar` (con 400 ms de espera), que devuelve precio, disponible, errores, total, mínimo y lo que debe. **El servidor calcula todo** (R2): el body nunca trae precios, totales ni disponible.
4. **Cantidades** (D4, D23): en la unidad de venta del proveedor (cajas), desde el **mínimo** y de a **múltiplo** de la publicación ("Se vende de a 2 cajas"). Si el pedido supera el disponible:
   - el renglón se rechaza, salvo que la publicación permita **pedir sin stock**: entonces se reserva lo disponible y el resto queda **"a reponer"**;
   - el texto depende de cómo muestra el stock la publicación: con `EXACTO`, "Quedan N cajas de Coca-Cola"; con `RANGO`, "No hay stock suficiente de Coca-Cola para esa cantidad", sin número (D23). Vale en el carrito, al enviar y al repetir.
5. **Precio** (D11, R8): el de la lista de la tienda en el momento del envío, con la misma resolución que el catálogo ([`precioTienda.ts`](../../src/lib/marketplace/precioTienda.ts)). Cada renglón guarda una **foto** del artículo (código, descripción, código de barras, unidad de venta y unidades por bulto) y el precio con IVA; no cambian si después cambia el artículo o la lista.
6. **Monto mínimo** (D5): `PerfilProveedor.MontoMinimoPedido` (0 = sin mínimo), uno para todas las tiendas. Se compara con el **total con IVA y sin percepciones**, recalculado al enviar.
   - El carrito muestra la barra "Te faltan $12.400 para el mínimo de $100.000" y deja "Enviar pedido" deshabilitado con el motivo.
   - Por la API, 400 `MONTO_MINIMO_NO_ALCANZADO` con el mínimo y lo que falta. Vale para cualquier origen, también el interno.
   - El pedido guarda el mínimo aplicado.
7. **Percepción estimada** (D22): mientras la spec 4 esté pospuesta, el carrito no la muestra y `validar` devuelve `percepcionEstimada: null`.
8. **Condición de pago** (D6): `CTA_CTE` si el cliente tiene la cuenta corriente activa; `CONTRA_ENTREGA` si el proveedor la acepta (por defecto sí; no exige cuenta corriente activa); `ANTICIPADO` si la acepta (por defecto no). El pedido guarda la elegida.
9. **Forma de entrega** (D17, R11): `REPARTO` ("Que me lo traigan") o `RETIRO` ("Lo retiro en Casa Central", con la dirección del depósito). El retiro solo se ofrece si el proveedor prende "Los clientes pueden retirar en el local"; si no, 400 "Este proveedor no ofrece retiro en el local". Mismo mínimo, misma reserva y mismos motivos de revisión. Después de enviado, solo el proveedor la cambia ("Cambiar a retiro" / "Cambiar a reparto") y la tienda recibe el aviso.
10. **Revisión** (D7): con el vínculo `APROBADO`, el pedido queda `PENDIENTE` y reserva al enviarse, salvo que se cumpla un motivo. Entonces queda `EN_REVISION`, **sin reserva**. Los motivos, en este orden:
    - `VINCULO_SUSPENDIDO`;
    - `DEUDA_VENCIDA`: días de atraso mayores a la tolerancia del proveedor (por defecto 0), con el cálculo de la spec 3 ("Debe $85.000 vencidos hace 12 días");
    - `SUPERA_CREDITO`: solo en cuenta corriente y si el cliente tiene límite; el total supera límite − saldo − pedidos `PENDIENTE` a cuenta corriente ("Supera el crédito disponible de $30.000"). Contra entrega no controla el crédito;
    - `REVISION_MANUAL`: el proveedor prendió "Revisar todos los pedidos".

    Se guarda el primero y un detalle con todos. El saldo, lo vencido y lo en curso se leen dentro de la transacción del pedido (R5). Con el vínculo `BLOQUEADO`, `PENDIENTE`, `RECHAZADO` o `CANCELADO` no se puede pedir (409). Cambiar el vínculo **no cambia** los pedidos ya enviados (R10, `VINC-3`).
11. **Aceptar y rechazar** (D8): el proveedor **acepta** un pedido `EN_REVISION`: reserva lo disponible de cada renglón y lo que falta queda "a reponer"; pasa a `PENDIENTE`. **Rechaza** uno `EN_REVISION` o `PENDIENTE` con motivo obligatorio y libera lo reservado.
12. **Cancelar** (D9): la tienda cancela un pedido `EN_REVISION` o `PENDIENTE` y se libera lo reservado. No puede editar un pedido enviado.
13. **Pedido interno** (D10): el proveedor lo carga para **cualquier cliente suyo**, use o no PuntoX. Puede usar cualquier artículo activo por unidad, publicado o no (los publicados respetan su mínimo y múltiplo) y respeta el monto mínimo. **No entra en revisión**: con `?validar=true` la pantalla muestra antes de guardar los avisos de D7 ("Debe $85.000 vencidos hace 12 días") y el proveedor decide ("Guardar igual"). Queda `PENDIENTE` y reserva. Si el cliente es una tienda vinculada, lo ve en "Mis pedidos".
14. **Número** (D12): propio de cada proveedor, `PED-000123`. `PerfilProveedor.UltimoNumeroPedido` sube con un `UPDATE … RETURNING` dentro de la transacción del pedido: si la transacción falla, el número no se consume.
15. **Lo que debe la tienda** (D13): en el carrito, "Según Distribuidora Norte": saldo, vencido y "A cuenta de pedidos sin facturar" de la cuenta de su cliente en el proveedor (cálculo de la spec 3). Es la cuenta del proveedor; la tienda no ve nada más de ella.
16. **Repetir pedido** (D21): en "Mis pedidos" y en el detalle, suma al carrito de ese proveedor los renglones de un pedido en cualquier estado, con lo pedido.
    - No copia precios: el carrito se valida con lo de hoy.
    - Una cantidad que ya no cumple el mínimo o el múltiplo sube a la siguiente válida ("Ajustado al múltiplo de 6").
    - Lo que ya no está publicado no se suma ("1 artículo ya no está disponible: Sprite").
    - Si el carrito ya tiene renglones, pregunta "Sumar al carrito" o "Reemplazar el carrito".
    - No envía nada.
17. **Avisos** (D14, `notificarAdministradores`, después del commit): al proveedor, pedido nuevo (en revisión, con el motivo) y pedido cancelado; a la tienda, pedido aceptado (con lo que quedó sin reserva), rechazado (con el motivo), pedido interno cargado a su nombre y cambio de la forma de entrega.

## 2. Ciclo de vida e historial

**Estados:** `EN_REVISION` ("En revisión del proveedor"), `PENDIENTE` ("Pendiente"), `RECHAZADO` ("Rechazado") y `CANCELADO` ("Cancelado"). `FACTURADO` y los de la entrega los suman las specs 9 y 11.

**Tabla única** (D18, `SIS-5`, [flujo-y-reglas §4.1](../../Specs/portal-proveedores/flujo-y-reglas.md)). Hoy tiene las filas cuyos estados existen:

| Fila | Desde | Acción | Hacia | Quién |
|---|---|---|---|---|
| T1 | (alta) | `ENVIAR` con un motivo de revisión | `EN_REVISION` | Tienda |
| T2 | (alta) | `ENVIAR` sin motivo, o `CREAR_INTERNO` | `PENDIENTE` | Tienda / proveedor |
| T5 | `EN_REVISION` | `ACEPTAR` | `PENDIENTE` | Proveedor |
| T6 | `EN_REVISION`, `PENDIENTE` | `RECHAZAR` (con motivo) | `RECHAZADO` | Proveedor |
| T7 | `EN_REVISION`, `PENDIENTE` | `CANCELAR` | `CANCELADO` | Tienda |

- **Un solo lugar escribe el estado:** [`src/lib/pedidos/estado.ts`](../../src/lib/pedidos/estado.ts). `transicionarPedido()` busca la fila; si no existe, **409** con el texto de pantalla ("El pedido está cancelado: no se puede aceptar"). Si la acción es del otro lado (la tienda rechazando), **403**. Hace la actualización condicional (`where { Id, Estado: desde }`): si otro usuario lo cambió antes, 409 con el estado nuevo y no hace nada. Un test (`estado-escrituras.test.ts`) recorre `src/` y falla si encuentra otra escritura de `Estado`.
- **Historial** (D19): `PedidoB2BEvento` guarda cada cambio de estado y cada hecho, con fecha, acción, estado anterior y nuevo, usuario y un detalle corto, en la misma transacción. No se edita ni se borra.
  - El **proveedor** ve la línea de tiempo completa, con el nombre de cada usuario.
  - La **tienda** ve solo los eventos `VisibleTienda`, sin nombres de empleados ("Distribuidora Norte aceptó el pedido"): enviado (con el **motivo de la revisión** si la hubo), cargado por el proveedor, aceptado, rechazado y cancelado. Decisiones de Albano del 16/12 (la cancelación y el pedido interno) y del 16/12/2026 (el motivo de la revisión).
- **Tres estados, no uno** (D20): el estado sigue a la mercadería. `resumenPedido()` arma "Pendiente · Sin factura"; el pago y la rendición se completan con las specs 9 y 20.

## 3. Impacto en el núcleo

- **El POS no vende lo reservado** (D2, R7): `crearVenta()` controla contra el **disponible** de la sucursal de la venta (también los componentes de un combo), con el mismo mensaje de siempre ("Stock insuficiente para Coca-Cola. Requerido: 3, Disponible: 2"). El descuento atómico de `createBaseComprobante()` pasó a SQL directo con `"Stock" - "CantidadReservada" >= cantidad`, así dos ventas a la vez no se llevan lo reservado. **Sin reservas, todo da igual que antes** (R9, tests de caracterización). Ver [ventas.md](ventas.md).
- **Stock negativo permitido** (D25): la venta pasa como siempre, pero si se come lo reservado la respuesta trae `avisosStock` ("Hay 8 reservadas para pedidos de Coca-Cola") y el POS lo muestra en un aviso amarillo, sin frenar la venta.
- **Buscador del POS:** `/api/ventas/productos` devuelve además `CantidadReservada` y `Disponible`; la tarjeta dice "Disponible: 1 (49 reservadas)" si hay reservas y "Stock: N" si no.
- **Catálogo** (R6): `disponibleEnDeposito()` resta lo reservado; el catálogo muestra el disponible y sus rangos ("Sin stock", "Pocas unidades", "Disponible") ya lo descuentan.
- **Stock por debajo de lo comprometido** (D15, `STOCK-10`): al editar el stock en Artículos, si el nuevo queda por debajo de lo reservado, `PATCH /api/productos` responde 400 `STOCK_BAJO_COMPROMETIDO` ("Hay 8 reservadas para pedidos: el stock quedaría por debajo", `details.reservado`). La pantalla lo muestra en un modal con "Confirmar" y reenvía con `confirmarBajoComprometido: true`. Con la confirmación los pedidos **conservan su reserva** y el disponible queda negativo. Sin reservas, nunca aparece. Ver [productos.md](productos.md).
- **Depósito en uso** (D16, `STOCK-12`): una sola función, [`depositoEnUso()`](../../src/lib/proveedor/depositoEnUso.ts).
  - En el **perfil**, el depósito no se cambia mientras tenga pedidos abiertos (cualquier estado salvo `CANCELADO` y `RECHAZADO`, y los finales que sumen otras specs): "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito".
  - En **sucursales**, la sucursal que es el depósito de pedidos no se desactiva ni se da de baja, haya o no pedidos: "Es el depósito de pedidos: cambialo antes en el perfil". Cierra la R6 de la spec 2. Ver [sucursales.md](sucursales.md) y [portal-proveedor.md](portal-proveedor.md).

## 4. Datos (Prisma)

Migración `20261216120000_pedidos_b2b` (aditiva; deja `CantidadReservada` en 0), aplicada **solo en la base de prueba** con autorización de Albano el 16/12/2026.

| Modelo | Campos |
|---|---|
| `ArticuloStock` | Suma `CantidadReservada Decimal(18,2) @default(0)` |
| `PerfilProveedor` | Suma `MontoMinimoPedido` (0), `AceptaContraEntrega` (sí), `AceptaAnticipado` (no), `DiasToleranciaDeudaVencida` (0), `RevisarTodosLosPedidos` (no), `PermiteRetiro` (no) y `UltimoNumeroPedido` (0) |
| `PedidoB2B` | `ProveedorTenantId`, `PersonaClienteId` (el cliente en el proveedor), `TiendaTenantId?` (vacío si no usa PuntoX), `SucursalEntregaId?`, `NumeroPedido` (único por proveedor), `Origen`, `Estado`, `DepositoId`, `CondicionPago`, `FormaEntrega`, `Total` (con IVA, sin percepciones), `MontoMinimoAplicado`, `NotasTienda`, `NotasProveedor`, `MotivoRevision`, `DetalleRevision`, `MotivoRechazo`, `FechaReserva`, `FechaAceptacion`, `UsuarioAceptacionId`, `UsuarioCreadorId`, fechas. Índices `[ProveedorTenantId, Estado]`, `[TiendaTenantId, Estado]` y `[PersonaClienteId]` |
| `DetallePedidoB2B` | Renglón con las fotos (`CodigoSnapshot`, `DescripcionSnapshot`, `CodigoBarraSnapshot`, `NombreUnidadVentaSnapshot`, `UnidadesPorBultoSnapshot`), `CantidadPedida`, `CantidadReservada`, `PrecioUnitario` (con IVA) y `Subtotal` |
| `PedidoB2BEvento` | Historial: `Fecha`, `Accion`, `EstadoAnterior?`, `EstadoNuevo?`, `UsuarioId?`, `ComprobanteId?`, `RepartoId?`, `Detalle` (300), `VisibleTienda` |

Enums: `EstadoPedidoB2B` (4), `AccionPedidoB2B` (todas las de la tabla única, con `ENTREGAR_SIN_SENAL`, y los hechos sin cambio de estado), `OrigenPedidoB2B` (`MARKETPLACE`, `INTERNO`, `PREVENTISTA`, `AUTOVENTA`), `FormaEntregaPedido`, `CondicionPagoPedido` y `MotivoRevisionPedido`. Los borrados son `RESTRICT`.

## 5. Código

| Archivo | Qué |
|---|---|
| [`src/lib/stock/disponible.ts`](../../src/lib/stock/disponible.ts) | `disponible()`, `disponibleParaVenta()`, `reservar()`, `reservarHasta()`, `liberar()` y `comprometido()` (para D15) |
| [`src/lib/pedidos/estado.ts`](../../src/lib/pedidos/estado.ts) | `TRANSICIONES`, `transicionarPedido()`, `crearPedidoConEstadoInicial()`, `registrarEventoPedido()`, `esVisibleParaTienda()`, `resumenPedido()` y `textoEstado()` |
| [`src/lib/pedidos/revision.ts`](../../src/lib/pedidos/revision.ts) | `motivosRevision()` (D7) y la lectura de la cuenta y los pedidos en curso |
| [`src/lib/pedidos/carrito.ts`](../../src/lib/pedidos/carrito.ts) | `validarCarrito()` y las piezas comunes: contexto de la tienda o del interno, renglones, evaluación, condiciones permitidas |
| [`src/lib/pedidos/crearPedido.ts`](../../src/lib/pedidos/crearPedido.ts) | `enviarPedido()`, `crearPedidoInterno()`, `aceptarPedido()`, `rechazarPedido()`, `cancelarPedido()` y `cambiarFormaEntrega()`, cada una en una transacción. No se re-exporta desde `index.ts` |
| [`src/lib/pedidos/numero.ts`](../../src/lib/pedidos/numero.ts) | `PED-000123`: tomar, formatear y leer el número |
| [`src/lib/marketplace/precioTienda.ts`](../../src/lib/marketplace/precioTienda.ts) | La lista y el precio de cada tienda, compartidos con `catalogo.ts` |
| [`src/lib/proveedor/depositoEnUso.ts`](../../src/lib/proveedor/depositoEnUso.ts) | D16 y sus textos |
| [`src/lib/ventas/disponiblePos.ts`](../../src/lib/ventas/disponiblePos.ts) | Disponible y "(N reservadas)" en el POS; sin dato cae al stock |
| [`src/lib/validations/pedido.schema.ts`](../../src/lib/validations/pedido.schema.ts) | Zod de las rutas (cuerpos estrictos) |
| [`src/store/useCarritoB2BStore.ts`](../../src/store/useCarritoB2BStore.ts) | Carrito en el navegador, por comercio y usuario |

## 6. API

Todas en [API.md](../API.md):

- **Tienda** (`tipoComercio: "TIENDA"`):
  - `POST /api/marketplace/carrito/validar` (`marketplace:get`): valida el carrito de un proveedor; no guarda nada;
  - `GET /api/marketplace/pedidos` (`marketplace:get`): Mis pedidos paginado (`?estado=&proveedorId=`), `?Id=` el detalle con la línea de tiempo de la tienda;
  - `POST /api/marketplace/pedidos` (`marketplace:set`): envía (201);
  - `PATCH /api/marketplace/pedidos` (`marketplace:set`): `{ id, accion: "CANCELAR" }`.
- **Proveedor** (`tipoComercio: "PROVEEDOR"`):
  - `GET /api/portal-proveedor/pedidos` (`pedidos_b2b:get`): bandeja (`?estado=&origen=&q=&clienteId=`; `q` busca por número o por nombre del cliente), `?Id=` el detalle completo;
  - `POST /api/portal-proveedor/pedidos` (`pedidos_b2b:set`): pedido interno; `?validar=true` responde 200 con errores y avisos sin guardar; si guarda, 201;
  - `PATCH /api/portal-proveedor/pedidos` (`pedidos_b2b:set`): `ACEPTAR`, `RECHAZAR` (con `motivo`) o `CAMBIAR_FORMA_ENTREGA`;
  - `GET /api/portal-proveedor/pedidos/resumen` (`pedidos_b2b:get`): `{ enRevision }` para el número del menú.
- **Cambios en rutas existentes:** `PATCH /api/productos` (D15), `POST /api/comprobantes` (`avisosStock`), `GET /api/ventas/productos` (`CantidadReservada` y `Disponible`), `/api/sucursales` y `/api/sucursales/[id]` (D16), `/api/portal-proveedor/perfil` (campos de pedidos y D16) y `/api/marketplace/catalogo` (resta lo reservado; cada item suma `articuloId`).

Cada lado filtra por el comercio de su sesión (R4): un pedido ajeno es 404.

## 7. Pantallas

| Ruta | Para | Qué hace |
|---|---|---|
| `/compras/marketplace` y `/compras/marketplace/proveedores/[id]` | Tienda, `marketplace:page` | Cada tarjeta suma la cantidad (desde el mínimo, de a múltiplo) y **"Agregar"**, con "En tu carrito: N". El ícono **Carrito** cuenta los renglones. Con el vínculo suspendido, la página del proveedor dice "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar" |
| `/compras/marketplace/carrito` | Tienda | Una sección por proveedor: renglones con sus errores, total, **barra hacia el mínimo**, "Lo que debés a este proveedor" ("Según {proveedor}"), condición de pago, sucursal de entrega, "¿Cómo lo recibís?" si hay retiro y notas. **"Enviar pedido"**, deshabilitado con el motivo |
| `/compras/marketplace/pedidos` ("Mis pedidos") y `/[id]` | Tienda | Lista con estado, proveedor, total, entrega y "Con artículos a reponer"; filtros por estado y proveedor. Detalle con renglones (pedido, reservado, a reponer), "Rechazado: {motivo}", línea de tiempo, **"Cancelar pedido"** (con confirmación) y **"Repetir pedido"** |
| `/portal-proveedor/pedidos` ("Pedidos") | Proveedor, `pedidos_b2b:page` | Bandeja con pestañas **En revisión** (destacada, con el motivo), **Pendientes**, **Rechazados** y **Cancelados**; buscador por número o cliente, filtros por origen y cliente, columna "Entrega". El menú muestra el número de pedidos en revisión (se refresca cada 30 s) |
| `/portal-proveedor/pedidos/[id]` | Proveedor | Cliente, tienda y sucursal de entrega, condición de pago, renglones (pedido, reservado, a reponer), "Revisión del pedido" con el motivo y el detalle, línea de tiempo completa; **"Aceptar"**, **"Rechazar"** (el modal pide el motivo) y "Cambiar a retiro" / "Cambiar a reparto". "Generar venta" llega con la spec 9 |
| `/portal-proveedor/pedidos/new` ("Nuevo pedido") | Proveedor, `pedidos_b2b:set` | Elegir cliente y artículos, condición, forma de entrega y notas; los avisos de D7 antes de guardar, con "Guardar igual" |
| `/portal-proveedor/perfil` | Administrador del proveedor | Sección **"Pedidos"**: monto mínimo, condiciones de pago que acepta, días de tolerancia de deuda vencida, "Revisar todos los pedidos" y "Los clientes pueden retirar en el local" |
| `/ventas` (POS) | Todos | "Disponible: N (M reservadas)" en la tarjeta; el aviso al agregar habla del disponible; el aviso amarillo de `avisosStock` después de cobrar |
| `/productos` y `/productos/[id]` | Todos | En la lista, "Reservado: N" (tabla) o "Reservado por pedidos: N" (tarjetas) cuando hay reservas; en la edición, el modal de D15 al guardar el stock |

## 8. Permisos

- Módulo nuevo **`pedidos_b2b`** ("Pedidos", `page`/`get`/`set`, `tipos: ["PROVEEDOR"]`). El proveedor pasa a **19 módulos y 54 claves**; la tienda sigue con **17 y 48**. Ver [permisos.md](permisos.md).
- La tienda usa `marketplace:get` para ver y validar, y `marketplace:set` para enviar y cancelar.
- `routePermissions` mapea `/portal-proveedor/pedidos` a `pedidos_b2b:page`; "Mis pedidos" (`/compras/marketplace/pedidos`) y el carrito usan `marketplace:page`.

## 9. Tests

- **Unitarios:**
  - `src/lib/pedidos/{estado,estado-escrituras,revision,carrito,crearPedido,numero}.test.ts`;
  - `src/lib/stock/disponible.test.ts`, `src/lib/proveedor/depositoEnUso.test.ts`, `src/lib/marketplace/precioTienda.test.ts`, `src/lib/ventas/disponiblePos.test.ts`, `src/lib/validations/pedido.schema.test.ts`, `src/store/useCarritoB2BStore.test.ts`;
  - núcleo: `crearVenta.test.ts` (caracterización sin reservas, venta contra lo reservado, stock negativo con aviso, combos), `services/comprobantes.test.ts`, `marketplace/{catalogo,stock}.test.ts`, `proveedor/perfil.test.ts`;
  - rutas: `marketplace/{carrito/validar,pedidos}`, `portal-proveedor/pedidos` (+ `resumen`), `productos`, `sucursales`, `sucursales/[id]`, `ventas/productos`, `portal-proveedor/perfil` y `permisos-rutas.test.ts`;
  - componentes de `src/components/marketplace/{carrito,pedidos}`, `src/components/portal-proveedor/pedidos`, `ConfirmarStockBajoModal`, `VentaProductoCard`, `VentaFooter.avisosStock`, `VentasScreen.disponible` y las páginas nuevas.
- **Concurrencia contra la base de prueba** (D24): [`src/lib/pedidos/pedidos.concurrent.test.ts`](../../src/lib/pedidos/pedidos.concurrent.test.ts), salteado salvo `PEDIDOS_DB_TESTS=1` (opcionales `PEDIDOS_DB_INFORME=<archivo>` para dejar el informe y `PEDIDOS_DB_CONSERVAR=1` para no borrar los pedidos al terminar). Usa los comercios propios "PROV-005 concurrencia" (proveedor y tienda) y el usuario `prov005conc_admin`, que se crean la primera vez y se reutilizan; borra sus pedidos al empezar y al terminar y nunca toca otro comercio. Prueba el último stock con dos pedidos a la vez, la venta del POS contra un pedido, que cancelar y rechazar liberan, aceptar y cancelar a la vez (409 al segundo) y que la reserva nunca queda negativa. **Corrido el 16/12/2026 con autorización: 17/17 en 264 s.**
- **E2E:** fase 14, pasos 14.15 a 14.19 más su preparación y limpieza (`e2e/journey/13-portal-proveedores.spec.ts`, [README de la fase](../../e2e/journey/README-fase-14.md)):
  1. la tienda agrega al carrito y envía: `PENDIENTE` con reserva y el disponible del proveedor baja;
  2. la tienda cancela y se libera;
  3. con "Revisar todos los pedidos", un pedido en revisión se acepta desde la bandeja;
  4. otro se rechaza con motivo y la tienda lo ve;
  5. el POS del proveedor no deja agregar lo reservado.

  La fase no deja pedidos abiertos.

## 10. Limitaciones y pendientes

Detalle en el [ROADMAP](../ROADMAP.md) ("Retoques de SPEC-PROV-005"):

- **Empleado sin acceso al perfil del proveedor:** en el pedido interno ve "Cambiar a retiro" y las tres condiciones de pago aunque el proveedor no las acepte (la API lo rechaza). Para ocultarlo hay que exponer `permiteRetiro` y las condiciones en una ruta que no sea solo de administradores.
- **`AddStockModal`** ("Sumar stock" en Artículos) no muestra un toast si falla el guardado (solo `console.error`), así que el aviso de D15 no se ve ahí.
- **Rendimiento del envío:** enviar un pedido tarda ~3,3 s contra Supabase (medido en el test de concurrencia).
- **Búsqueda de "Mis pedidos":** filtra solo la página visible; la API de la tienda no tiene `q`.
- **E2E del cobro en el POS:** la fase 14 prueba el freno de pantalla al agregar; el rechazo del servidor al cobrar de más lo cubren los unitarios (la fase no abre caja en el proveedor).
- **Ícono del carrito:** está en el catálogo, la página del proveedor y "Mis pedidos", no en el encabezado global.
- **Lo que está en la calle** (spec 19) y los **cobros a rendir** (spec 20) todavía no existen: el disponible y el aviso de D15 hablan solo de lo reservado, y "lo que debe" no incluye cobros a rendir.
- **Generar la venta, vencimiento de reservas y "volver a reservar":** spec 9.
