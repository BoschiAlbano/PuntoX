# Módulo: pedidos B2B con reserva de stock y su venta

> **Specs:** [SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) (v1.7.5), cerrada el 16/12/2026, la spec 8 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md) (paso 7); y [SPEC-PROV-006](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md) (v1.5.3), cerrada el 16/12/2026, la spec 9 (paso 8), que cierra la etapa 1: [del pedido a la venta](#10-del-pedido-a-la-venta-spec-prov-006). La [fecha de entrega y la zona](#11-fecha-de-entrega-y-zona-spec-prov-007) las suma [SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) (v1.3.3), cerrada el 17/12/2026 (spec 10, paso 9; módulo [reparto.md](reparto.md)). Lo que pasa después de facturar (carga, entrega, cobro y anulación) es de [SPEC-PROV-008](../../Specs/portal-proveedores/entregas-hoja-carga/spec.md) (v1.5.4), cerrada el 18/12/2026 (spec 11, paso 11; módulo [entregas.md](entregas.md)).

La **tienda vinculada** ([vinculos-comerciales.md](vinculos-comerciales.md)) arma un **carrito por proveedor** desde el catálogo ([publicaciones-proveedor.md](publicaciones-proveedor.md)) y **envía el pedido**. El pedido **reserva el stock** en el depósito de pedidos del proveedor, así nadie más se lo lleva: ni otra tienda ni el mostrador del propio proveedor.

La reserva es **mixta**: el pedido de un cliente de confianza reserva al enviarse; el que necesita una decisión entra **en revisión** y reserva cuando el proveedor lo acepta.

**Para quién:**

- la **tienda**, que pide sin llamar ni mandar mensajes y sigue el estado de cada pedido;
- el **proveedor**, que recibe los pedidos en una bandeja con el stock ya apartado y carga los que le llegan por teléfono o WhatsApp.

Con la spec 9 ([pedidos-b2b-venta](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md)) el proveedor **factura el pedido en un clic** ("Generar venta" abre el POS en modo pedido, también desde Caja › Cobros), la reserva **vence** a los días que configure y una tarea diaria la libera. Ver la [sección 10](#10-del-pedido-a-la-venta-spec-prov-006).

Con la spec 10 ([SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md), cerrada el 17/12/2026) el pedido guarda su **fecha estimada de entrega o de retiro** y su **zona de reparto**, el carrito la muestra antes de enviar y el aviso de facturado dice el día. Ver la [sección 11](#11-fecha-de-entrega-y-zona-spec-prov-007) y [reparto.md](reparto.md).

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
    - **Pedido del preventista** (SPEC-CALLE-002 D7, D12): origen `PREVENTISTA`, cargado desde el teléfono. Se arma como el interno, pero **sí entra en revisión**. El preventista puede agregar artículos a un pedido sin facturar de su cartera (evento `AGREGAR`). La bandeja filtra por preventista ([preventa.md](preventa.md)).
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

**Estados:** `EN_REVISION` ("En revisión del proveedor"), `PENDIENTE` ("Pendiente"), `RECHAZADO` ("Rechazado"), `CANCELADO` ("Cancelado") y, desde la spec 9, `FACTURADO` ("Facturado"). La spec 11 suma los de la entrega: `EN_REPARTO`, `ENTREGADO`, `ENTREGADO_PARCIAL`, `NO_ENTREGADO` y `ANULADO` (filas T11 a T17 y T13b; ver [entregas.md](entregas.md)).

**Tabla única** (D18, `SIS-5`, [flujo-y-reglas §4.1](../../Specs/portal-proveedores/flujo-y-reglas.md)). Las filas hasta la factura:

| Fila | Desde | Acción | Hacia | Quién |
|---|---|---|---|---|
| T1 | (alta) | `ENVIAR` con un motivo de revisión | `EN_REVISION` | Tienda |
| T2 | (alta) | `ENVIAR` sin motivo, o `CREAR_INTERNO` | `PENDIENTE` | Tienda / proveedor |
| T5 | `EN_REVISION` | `ACEPTAR` | `PENDIENTE` | Proveedor |
| T6 | `EN_REVISION`, `PENDIENTE` | `RECHAZAR` (con motivo) | `RECHAZADO` | Proveedor |
| T7 | `EN_REVISION`, `PENDIENTE` | `CANCELAR` | `CANCELADO` | Tienda |
| T8 | `PENDIENTE`, `EN_REVISION` | `FACTURAR` (el evento guarda el comprobante) | `FACTURADO` | Proveedor (o la caja) |

- **Un solo lugar escribe el estado:** [`src/lib/pedidos/estado.ts`](../../src/lib/pedidos/estado.ts). `transicionarPedido()` busca la fila; si no existe, **409** con el texto de pantalla ("El pedido está cancelado: no se puede aceptar"). Si la acción es del otro lado (la tienda rechazando), **403**. Hace la actualización condicional (`where { Id, Estado: desde }`): si otro usuario lo cambió antes, 409 con el estado nuevo y no hace nada. Un test (`estado-escrituras.test.ts`) recorre `src/` y falla si encuentra otra escritura de `Estado`.
- **Historial** (D19): `PedidoB2BEvento` guarda cada cambio de estado y cada hecho, con fecha, acción, estado anterior y nuevo, usuario y un detalle corto, en la misma transacción. No se edita ni se borra.
  - El **proveedor** ve la línea de tiempo completa, con el nombre de cada usuario.
  - La **tienda** ve solo los eventos `VisibleTienda`, sin nombres de empleados ("Distribuidora Norte aceptó el pedido"): enviado (con el **motivo de la revisión** si la hubo), cargado por el proveedor, aceptado, rechazado y cancelado. Decisiones de Albano del 16/12 (la cancelación y el pedido interno) y del 16/12/2026 (el motivo de la revisión).
- **Tres estados, no uno** (D20): el estado sigue a la mercadería. `resumenPedido()` arma "Pendiente · Sin factura"; el estado de pago real ("Pagada", "Pago parcial: faltan $…" o "Pendiente") sale de `estadoPago.ts` desde la spec 11 y se ve en los detalles del proveedor y de la tienda. El encabezado del detalle del proveedor usa todavía el texto fijo "Facturado · Sin factura" (ver el [ROADMAP](../ROADMAP.md)); la rendición llega con la spec 20.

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
| `ArticuloStock` | Suma `CantidadReservada Decimal(18,3) @default(0)` (con 3 decimales desde SPEC-STOCK-002) |
| `PerfilProveedor` | Suma `MontoMinimoPedido` (0), `AceptaContraEntrega` (sí), `AceptaAnticipado` (no), `DiasToleranciaDeudaVencida` (0), `RevisarTodosLosPedidos` (no), `PermiteRetiro` (no) y `UltimoNumeroPedido` (0) |
| `PedidoB2B` | `ProveedorTenantId`, `PersonaClienteId` (el cliente en el proveedor), `TiendaTenantId?` (vacío si no usa PuntoX), `SucursalEntregaId?`, `NumeroPedido` (único por proveedor), `Origen`, `Estado`, `DepositoId`, `CondicionPago`, `FormaEntrega`, `Total` (con IVA, sin percepciones), `MontoMinimoAplicado`, `NotasTienda`, `NotasProveedor`, `MotivoRevision`, `DetalleRevision`, `MotivoRechazo`, `FechaReserva`, `FechaAceptacion`, `UsuarioAceptacionId`, `UsuarioCreadorId`, fechas. Índices `[ProveedorTenantId, Estado]`, `[TiendaTenantId, Estado]` y `[PersonaClienteId]` |
| `DetallePedidoB2B` | Renglón con las fotos (`CodigoSnapshot`, `DescripcionSnapshot`, `CodigoBarraSnapshot`, `NombreUnidadVentaSnapshot`, `UnidadesPorBultoSnapshot`), `CantidadPedida`, `CantidadReservada`, `PrecioUnitario` (con IVA) y `Subtotal` |
| `PedidoB2BEvento` | Historial: `Fecha`, `Accion`, `EstadoAnterior?`, `EstadoNuevo?`, `UsuarioId?`, `ComprobanteId?`, `RepartoId?`, `Detalle` (300), `VisibleTienda` |

**SPEC-PROV-006** (migración `20261216140000_pedidos_venta`, aditiva, aplicada **solo en la base de prueba** con autorización de Albano el 16/12/2026; los pedidos que ya tenían reserva quedan con `ReservaVenceEn` nulo, o sea sin vencimiento, hasta que se vuelvan a reservar):

| Modelo | Campos |
|---|---|
| `EstadoPedidoB2B` | Suma `FACTURADO` |
| `PerfilProveedor` | Suma `DiasVigenciaReserva Int @default(3)` (0 = no vence) |
| `PedidoB2B` | Suma `ReservaVenceEn?`, `ReservaVencida` (no), `ComprobanteVentaId? @unique` (relación `ComprobanteVenta` con `Comprobante`, `RESTRICT`), `FechaFacturacion?`, `UsuarioFacturacionId?`, `AvisoFacturaPendiente` (no) y el índice `[Estado, ReservaVencida, ReservaVenceEn]` |
| `DetallePedidoB2B` | Suma `CantidadFacturada Decimal(18,3) @default(0)` (con 3 decimales desde SPEC-STOCK-002, como las demás cantidades del renglón) y `AgregadoAlFacturar` (no) |

**SPEC-PROV-007** (migración `20261216200000_zonas_reparto`, aditiva, aplicada **solo en la base de prueba** con autorización de Albano el 16/12/2026): `PedidoB2B` suma `FechaEntregaEstimada DateTime? @db.Date` y `ZonaRepartoId BigInt?` (→ `ZonaReparto`, `RESTRICT`), con el índice `[ProveedorTenantId, ZonaRepartoId, FechaEntregaEstimada]`. Los pedidos anteriores quedan sin fecha. El resto del modelo (zonas, fechas sin reparto, perfil y sucursal) está en [reparto.md](reparto.md#3-datos-prisma).

Enums: `EstadoPedidoB2B` (5 desde la spec 9), `AccionPedidoB2B` (todas las de la tabla única, con `ENTREGAR_SIN_SENAL`, y los hechos sin cambio de estado), `OrigenPedidoB2B` (`MARKETPLACE`, `INTERNO`, `PREVENTISTA`, `AUTOVENTA`), `FormaEntregaPedido`, `CondicionPagoPedido` y `MotivoRevisionPedido`. Los borrados son `RESTRICT`.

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
| [`src/lib/pedidos/facturarPedido.ts`](../../src/lib/pedidos/facturarPedido.ts) | SPEC-PROV-006: `prepararVentaPedido()`, `alConfirmar`, `avisarFactura()`, `datosParaVenta()` y los textos del aviso (`textoAvisoFactura()`, `textoCambiosFactura()`). No se re-exporta desde `index.ts` (solo sus tipos) |
| [`src/lib/pedidos/vencimiento.ts`](../../src/lib/pedidos/vencimiento.ts) | SPEC-PROV-006: `reservaVenceEn()`, `calcularReservaVenceEn()`, `seleccionarVencidas()`, `seleccionarPorVencerHoy()`, `liberarReservaVencida()`, `volverAReservar()` y `liberarReservas()` (compartida con rechazar y cancelar) |
| [`src/lib/pedidos/facturaDelPedido.ts`](../../src/lib/pedidos/facturaDelPedido.ts) | SPEC-PROV-006: número, tipo y link vigente de la factura del pedido, de solo lectura (nunca crea un link) |
| [`src/components/ventas/usePedidoVenta.ts`](../../src/components/ventas/usePedidoVenta.ts), [`modoPedido.ts`](../../src/components/ventas/modoPedido.ts), [`FranjaPedido.tsx`](../../src/components/ventas/FranjaPedido.tsx) | SPEC-PROV-006: el POS en modo pedido (carga del pedido, armado del cliente y de los renglones, franja) |
| [`src/components/cobros/PedidosParaFacturar.tsx`](../../src/components/cobros/PedidosParaFacturar.tsx) | SPEC-PROV-006: pestaña "Pedidos para facturar" de Caja › Cobros |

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
- **SPEC-PROV-006** (detalle en la [sección 10](#10-del-pedido-a-la-venta-spec-prov-006)):
  - rutas nuevas: `GET /api/caja/pedidos-para-facturar` (`caja:get`, solo proveedores) y `GET /api/cron/reservas-pedidos` (`CRON_SECRET`);
  - cambian: `POST /api/comprobantes` (`pedidoB2BId`), `GET`/`PATCH /api/portal-proveedor/pedidos` (venta, reserva, `textoAviso`, `?paraVenta=true`, `porVencerHoy`, estado `FACTURADO`, acción `VOLVER_A_RESERVAR`), `GET /api/marketplace/pedidos` (`factura`, `cantidadFacturada`, `reservaVencida`), `/api/portal-proveedor/perfil` (`diasVigenciaReserva`) y `GET /api/ventas/clientes` (`?Id=`).
- **SPEC-PROV-007** (detalle en la [sección 11](#11-fecha-de-entrega-y-zona-spec-prov-007)): `POST /api/marketplace/carrito/validar` suma `sucursalEntregaId` y `formaEntrega` opcionales en el body y `entrega` en la respuesta; las filas y el detalle de `GET /api/marketplace/pedidos` y `GET /api/portal-proveedor/pedidos` suman `entrega`; la bandeja suma `?zonaId=` y `?sortBy=fechaEntrega&sortOrder=`; `textoAviso` dice el día.

Cada lado filtra por el comercio de su sesión (R4): un pedido ajeno es 404.

## 7. Pantallas

| Ruta | Para | Qué hace |
|---|---|---|
| `/compras/marketplace` y `/compras/marketplace/proveedores/[id]` | Tienda, `marketplace:page` | Cada tarjeta suma la cantidad (desde el mínimo, de a múltiplo) y **"Agregar"**, con "En tu carrito: N". El ícono **Carrito** cuenta los renglones. Con el vínculo suspendido, la página del proveedor dice "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar" |
| `/compras/marketplace/carrito` | Tienda | Una sección por proveedor: renglones con sus errores, total, **barra hacia el mínimo**, "Lo que debés a este proveedor" ("Según {proveedor}"), condición de pago, sucursal de entrega, "¿Cómo lo recibís?" si hay retiro y notas. **"Enviar pedido"**, deshabilitado con el motivo |
| `/compras/marketplace/pedidos` ("Mis pedidos") y `/[id]` | Tienda | Lista con estado, proveedor, total, entrega y "Con artículos a reponer"; filtros por estado y proveedor. Detalle con renglones (pedido, reservado, a reponer), "Rechazado: {motivo}", línea de tiempo, **"Cancelar pedido"** (con confirmación) y **"Repetir pedido"**. Desde la spec 9: estado y filtro **"Facturado"**, marca "Reserva vencida" (lista y detalle), la **factura** (tipo, número, total, fecha y "Ver factura"; mientras ARCA no la autorice, "Facturado: la factura se está corrigiendo", sin link) y la tabla Pedido / Facturado con "Agregado", "Menos de lo pedido", "Más de lo pedido" y "Sin facturar". "Repetir pedido" saltea los renglones agregados |
| `/portal-proveedor/pedidos` ("Pedidos") | Proveedor, `pedidos_b2b:page` | Bandeja con pestañas **En revisión** (destacada, con el motivo), **Pendientes**, **Rechazados**, **Cancelados** y, desde la spec 9, **Facturados**; buscador por número o cliente, filtros por origen y cliente, columna "Entrega". En Pendientes, la columna **"Reserva vence"** y el filtro **"Por vencer hoy"**. El menú muestra el número de pedidos en revisión (se refresca cada 30 s). Desde la spec 10: columnas **"Entrega estimada"** y **"Zona"**, filtro por zona y orden por fecha de entrega |
| `/portal-proveedor/pedidos/[id]` | Proveedor | Cliente, tienda y sucursal de entrega, condición de pago, renglones (pedido, reservado, a reponer), "Revisión del pedido" con el motivo y el detalle, línea de tiempo completa; **"Aceptar"**, **"Rechazar"** (el modal pide el motivo) y "Cambiar a retiro" / "Cambiar a reparto". Desde la spec 9: **"Generar venta"** (en `PENDIENTE` y `EN_REVISION`), "Reserva hasta / vencida el dd/MM" con **"Volver a reservar"**, y en `FACTURADO` la tarjeta de la factura ("Ver factura", quién facturó, aviso de ARCA pendiente), lo pedido frente a lo facturado y **"Compartir aviso"** (WhatsApp) |
| `/portal-proveedor/pedidos/new` ("Nuevo pedido") | Proveedor, `pedidos_b2b:set` | Elegir cliente y artículos, condición, forma de entrega y notas; los avisos de D7 antes de guardar, con "Guardar igual" |
| `/portal-proveedor/perfil` | Administrador del proveedor | Sección **"Pedidos"**: monto mínimo, condiciones de pago que acepta, días de tolerancia de deuda vencida, "Revisar todos los pedidos", "Los clientes pueden retirar en el local" y, desde la spec 9, **"Días de vigencia de la reserva"** (0 a 30) |
| `/ventas` (POS) | Todos | "Disponible: N (M reservadas)" en la tarjeta; el aviso al agregar habla del disponible; el aviso amarillo de `avisosStock` después de cobrar. Desde la spec 9, el **modo pedido** (`/ventas?pedido={id}`) |
| `/caja/cobros` (Caja › Cobros) | Proveedor, `caja:page` | Desde la spec 9, pestañas **"Cobros"** y **"Pedidos para facturar"** (`?tab=pedidos`) con "Facturar" |
| `/productos` y `/productos/[id]` | Todos | En la lista, "Reservado: N" (tabla) o "Reservado por pedidos: N" (tarjetas) cuando hay reservas; en la edición, el modal de D15 al guardar el stock |

## 8. Permisos

- Módulo nuevo **`pedidos_b2b`** ("Pedidos", `page`/`get`/`set`, `tipos: ["PROVEEDOR"]`). El proveedor pasa a **19 módulos y 54 claves** (20 y 57 desde SPEC-PROV-007, con `reparto`); la tienda sigue con **17 y 48**. Ver [permisos.md](permisos.md).
- La tienda usa `marketplace:get` para ver y validar, y `marketplace:set` para enviar y cancelar.
- `routePermissions` mapea `/portal-proveedor/pedidos` a `pedidos_b2b:page`; "Mis pedidos" (`/compras/marketplace/pedidos`) y el carrito usan `marketplace:page`.
- **Facturar un pedido** (SPEC-PROV-006, D4, D14): `ventas:set` y, además, `pedidos_b2b:set` o una caja abierta en el depósito del pedido (ver [10.4](#104-permisos-para-facturar-d4-d14)). "Pedidos para facturar" se lee con `caja:get`. Sin módulos ni claves nuevas.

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
- **SPEC-PROV-006:**
  - **Unitarios:** `src/lib/pedidos/{facturarPedido,vencimiento,facturaDelPedido}.test.ts` (nuevos), `estado.test.ts` y `crearPedido.test.ts` ampliados; `src/lib/ventas/crearVenta.pedido.test.ts` (las cuatro opciones nuevas; los tests de siempre de `crearVenta` pasan sin tocarlos, R7); rutas: `src/app/api/comprobantes/route.pedido.test.ts`, `caja/pedidos-para-facturar/route.test.ts`, `cron/reservas-pedidos/route.test.ts`, y ampliados `portal-proveedor/pedidos`, `marketplace/pedidos`, `portal-proveedor/perfil`, `ventas/clientes` y `permisos-rutas.test.ts`; pantallas: `VentasScreen.pedido.test.tsx`, `src/store/ventaStore.pedido.test.ts`, `CobrosScreen.test.tsx`, `marketplace/pedidos/presentacion.test.ts` y los de `portal-proveedor/pedidos`, `PerfilComercialForm` y `marketplace/pedidos` ampliados. Total del proyecto al cierre: **7562 verdes**.
  - **Concurrencia contra la base de prueba** (D18), en el mismo `pedidos.concurrent.test.ts`: escenario 6 (dos y tres facturaciones simultáneas del mismo pedido: una sola venta), 7 (la tarea de reservas dos veces a la vez: libera una vez) y 8 (una venta que falla en `alConfirmar`, en `antesDeComprobante`, por las formas de pago o por stock insuficiente: el pedido queda `PENDIENTE` con su reserva y el stock intacto). **Corrido el 16/12/2026 con autorización: 24/24 en 451 s.**
  - **E2E:** fase 14, pasos 14.20 y 14.21 más su preparación y limpieza (30 tests en la fase):
    1. 14.20: el proveedor toca "Generar venta", el POS abre en modo pedido, reduce un renglón, agrega otro artículo y cobra → el stock baja lo facturado, la reserva queda en 0, el pedido queda "Facturado" y la tienda lo ve con lo facturado frente a lo pedido y el link;
    2. 14.21: con la reserva vencida el proveedor ve "Reserva vencida el dd/MM" y "Volver a reservar" la renueva.

    La limpieza cancela el pedido con reserva, restaura el stock y cierra la caja que abrió la fase.
- **SPEC-PROV-007:** `src/lib/pedidos/{carrito,crearPedido,facturarPedido}.test.ts` ampliados (fecha en el carrito y en el pedido, recálculo al cambiar la forma de entrega, al aceptar y al facturar solo para adelante, aviso con el día, sin zonas igual que antes), las rutas `marketplace/{carrito/validar,pedidos,proveedores/[id]}` y `portal-proveedor/pedidos`, y los componentes de la bandeja, el detalle, el carrito y "Mis pedidos". E2E: fase 14, pasos 14.22 a 14.26 y la limpieza del reparto (ver [reparto.md](reparto.md#9-tests)).

## 10. Del pedido a la venta (SPEC-PROV-006)

El proveedor **factura un pedido en un clic**: "Generar venta" abre el POS con el cliente, los renglones, los precios y la forma de pago del pedido. En la misma transacción de la venta se descuenta el stock, se libera la reserva y el pedido queda `FACTURADO` (R1). La tienda recibe el aviso con el link a su factura. Además la reserva **vence** y una tarea diaria la libera.

### 10.1 Estado `FACTURADO` y T8

- **T8** (`FACTURAR`): desde `PENDIENTE` **o `EN_REVISION`** (D16, flujo-y-reglas 1.6.2). Facturar un pedido en revisión cuenta como aceptado: guarda `FechaAceptacion`. El evento guarda el `ComprobanteId` y la tienda lo ve como "{proveedor} facturó el pedido".
- Lo no facturado **se libera y el pedido se cierra** (D7): no queda saldo pendiente para otra factura.
- Un pedido facturado ya no se cancela, rechaza ni acepta (409 con el texto de pantalla). Para el **depósito en uso** (D16 de la spec 8) sigue contando como abierto ("sin entregar") hasta que la spec 11 sume la entrega.
- `PedidoB2B.Estado` lo sigue escribiendo solo `estado.ts` (`transicionarPedido()`).

### 10.2 El POS en modo pedido

- **Entrada:** `/ventas?pedido={id}` desde el detalle del pedido, o `/ventas?pedido={id}&desde=caja` desde Caja › Cobros. La página lee los parámetros (con `Suspense`) y `usePedidoVenta` pide lo que el POS precarga (`datosParaVenta`): del portal (`GET /api/portal-proveedor/pedidos?Id=&paraVenta=true`) o, con `desde=caja`, de `GET /api/caja/pedidos-para-facturar?Id=&paraVenta=true`. Trae cada artículo del POS y los datos completos del cliente (`GET /api/ventas/clientes?Id=`).
- **Carga:** `cargarPedido()` de `useVentaStore` (estado `pedido`, que **no se persiste** y se limpia al facturar, al salir o al entrar a `/ventas` sin `?pedido`). Si había un carrito, un modal pide confirmar antes de pisarlo.
- **Franja** (`FranjaPedido`): "Facturando el pedido PED-000123 de Almacén Don Pepe · Cuenta corriente", con **"Salir del pedido"**.
- **Renglones** (`VentaGrid`): "pedido: N" al lado de la cantidad; lo que no estaba en el pedido, marcado **"Agregado"**. Se puede bajar (hasta 0), quitar, subir y agregar artículos con el buscador de siempre (D2). El disponible de un artículo del pedido suma lo que el propio pedido reservó (D6).
- **Precios** (D2): el POS precarga los del pedido y se cambian con los permisos de siempre del POS; el artículo agregado toma la lista del cliente. **El servidor no traba el precio** de un renglón del pedido.
- **Cliente fijo** (R3): no se cambia.
- **Forma de pago según la condición** (D3, D19): `CTA_CTE` y `CONTRA_ENTREGA` precargan cuenta corriente por el total (contra entrega la ofrece aunque el cliente no tenga la cuenta corriente activa); `ANTICIPADO`, las formas de pago de siempre. Si el vendedor la cambia, aparece "La condición del pedido es …" y deja seguir.
- **Sucursal = depósito** (D1): con otra sucursal activa, el POS muestra "Este pedido se factura desde Depósito Central. Cambiá de sucursal" y el cobro queda deshabilitado (el servidor responde lo mismo con 400).
- **Comprobante:** el selector de siempre (factura A, B o C según el cliente, presupuesto o remito).
- **Al terminar:** la venta manda `pedidoB2BId`, nunca queda diferida y, al terminar de imprimir, vuelve a `/portal-proveedor/pedidos/{id}` o a `/caja/cobros?tab=pedidos`.
- **Sin `?pedido`**, el POS es exactamente el de siempre (R7).

### 10.3 La venta: `facturarPedido.ts` y `crearVenta()`

`crearVenta()` no sabe que viene de un pedido (R7 de la spec 1): todo entra por sus `opciones` y el `alConfirmar` que arma `prepararVentaPedido()`.

- **Opciones nuevas de `crearVenta()`**, todas apagadas por defecto (sin ellas, el resultado es idéntico al de antes; tests de caracterización):
  - `reservaPropia` (`Map<articuloId, cantidad>`): el control previo suma esa cantidad al disponible (con combos, a sus componentes), así el pedido no se frena con su propia reserva (D6);
  - `antesDeComprobante(tx)`: corre al empezar la transacción, antes del comprobante y del descuento de stock;
  - `permitirDiferido` (por defecto sí): con `false` la venta nunca queda diferida, aunque el comercio use puesto de caja separado (D8);
  - `permitirCtaCteSinActivar`: saltea el control de `ActivarCtaCte` (D3, solo contra entrega).
- **`prepararVentaPedido()`** controla, en este orden: el pedido es del comercio (404); está `PENDIENTE` o `EN_REVISION` (409 "Este pedido ya fue facturado", o "El pedido está cancelado: no se puede facturar"); el comprobante es factura A/B/C, presupuesto o remito (400 "Un pedido se factura con factura, presupuesto o remito"); la sucursal activa es el depósito (400 "Este pedido se factura desde {depósito}. Cambiá de sucursal"); el cliente es el del pedido (400). Devuelve las opciones: `descuentaStock: true` (descuenta con cualquier comprobante, sin mirar la configuración, `STOCK-3`, R9), `permitirDiferido: false`, `vencimientoPago` según la condición (`PLAZO_CLIENTE` en `CTA_CTE`; `SIN_VENCIMIENTO` y `permitirCtaCteSinActivar` en `CONTRA_ENTREGA`), la `reservaPropia` y los dos pasos.
- **`antesDeComprobante`:** bloquea la fila del pedido (`FOR UPDATE`), vuelve a mirar el estado (409 si otro lo facturó antes) y **libera su reserva**, así el descuento atómico ve el stock libre (R4). El stock baja una sola vez, acá.
- **`alConfirmar`** (dentro de la transacción, después del comprobante): T8 con el comprobante; guarda `ComprobanteVentaId`, `FechaFacturacion`, `UsuarioFacturacionId` y la `CantidadFacturada` de cada renglón (0 si no se vendió); suma los artículos agregados como renglones nuevos (pedido 0, marcados `AgregadoAlFacturar`, con su foto y su precio); `FechaAceptacion` si estaba en revisión; `AvisoFacturaPendiente` si el comprobante va a ARCA. Si algo falla, no queda nada (R1).
- **`avisarFactura()`**, **después del commit y de ARCA:** si la factura está lista (`facturaLista()`: ARCA la autorizó, o no corresponde ARCA), crea o reutiliza el link público, apaga `AvisoFacturaPendiente` con una actualización condicional (si otra corrida ya avisó, no repite), avisa a la tienda si usa PuntoX y registra `AVISO_FACTURA`. Si la factura no tiene CAE, el aviso queda pendiente para la tarea diaria. **Nunca lanza:** una venta hecha no se deshace por un aviso.
- **Texto del aviso** (D17): "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega" o, para retirar, "… Listo para retirar en Casa Central", con lo que cambió ("Sprite: 1 de 2, Fanta: se agregó 2") y el link. **Desde la spec 10 dice el día** ("… Llega el martes 15/12", "… Listo para retirar en Casa Central desde el martes 15/12" y, si la fecha se corrió al facturar, "… Cambió la fecha de entrega: ahora llega el jueves 17/12"); el texto de antes queda para un pedido sin fecha. Ver la [sección 11](#11-fecha-de-entrega-y-zona-spec-prov-007).
- **`datosParaVenta()`:** lo que el POS precarga (cliente, renglones con pedido, reservado y precio, condición, depósito y nombre).

### 10.4 Permisos para facturar (D4, D14)

`POST /api/comprobantes` pide siempre `ventas:set`. Con `pedidoB2BId` además hace falta **`pedidos_b2b:set`** (o ser administrador; se relee de la base si el JWT está viejo) **o una caja abierta, que se pueda operar, en la sucursal activa**, que tiene que ser el depósito del pedido (`CAJA-3`). Si el usuario tiene la caja abierta en **otra** sucursal, **409** "Tu caja está abierta en Local Centro: cambiá a esa sucursal"; sin permiso ni caja, 403. El permiso se controla antes de leer el pedido: quien no puede facturar no se entera si existe.

### 10.5 Vencimiento de la reserva (D11 a D13)

- `PerfilProveedor.DiasVigenciaReserva` (por defecto 3; **0 = no vence**; de 0 a 30 en el perfil).
- Al reservar (enviar, cargar el interno, aceptar o volver a reservar) el pedido guarda `ReservaVenceEn` = **las 23:59 (hora Argentina) del día de la reserva más los días** (`reservaVenceEn()` en `vencimiento.ts`; `null` con 0).
- Al vencer, se libera la reserva y el pedido **sigue `PENDIENTE`** con `ReservaVencida`: el detalle dice "Reserva vencida el dd/MM" y la tienda ve "Reserva vencida". Se puede facturar igual, con el stock que haya, o rechazar.
- **Volver a reservar** (`PATCH { id, accion: "VOLVER_A_RESERVAR" }`, solo en `PENDIENTE` con la reserva vencida, si no 409): reserva lo disponible de cada renglón (lo que falta queda "a reponer", como al aceptar), fija un vencimiento nuevo, apaga `ReservaVencida` y registra `VOLVER_A_RESERVAR`.

### 10.6 Tarea diaria `/api/cron/reservas-pedidos`

`vercel.json`: `0 9 * * *` (6:00 en Argentina), con `Authorization: Bearer CRON_SECRET` como `cron/suscripciones`. En cada corrida:

1. libera las reservas vencidas de los pedidos `PENDIENTE` (`ReservaVencida = false` y `ReservaVenceEn` pasado), **una transacción por pedido** con `liberarReservaVencida()`, que marca con una actualización condicional (corrida dos veces, libera una vez, R5); después del commit avisa al proveedor ("La reserva del pedido PED-000123 venció y se liberó el stock") y a la tienda;
2. avisa a cada proveedor cuántas reservas **vencen hoy** ("Reservas que vencen hoy"), una vez por proveedor y día (se deduplica con la notificación `RESERVAS_VENCEN_HOY` y la fecha argentina);
3. manda los **avisos de factura pendientes** (`FACTURADO` con `AvisoFacturaPendiente`) cuya factura ya se puede compartir (`evaluarCompartible()`: CAE autorizado o sin ARCA), con `avisarFactura()`.

Cada fase y cada pedido fallan sin cortar a los demás. Responde `{ liberadas, avisosVencenHoy, avisosFactura, errores }`.

### 10.7 Lo que ven el proveedor, la caja y la tienda

- **Proveedor:** ver la [tabla de pantallas](#7-pantallas): "Generar venta", la factura con "Ver factura" y quién facturó, lo pedido frente a lo facturado (diferencias resaltadas), "Compartir aviso" por WhatsApp (el texto con el nombre del proveedor y el link; solo con la factura lista), la reserva y "Volver a reservar"; en la bandeja, "Facturados", "Reserva vence" y "Por vencer hoy"; en el perfil, "Días de vigencia de la reserva".
- **Caja › Cobros** (D14): un comercio proveedor ve las pestañas "Cobros" y **"Pedidos para facturar"** (`?tab=pedidos`): los pedidos `PENDIENTE` o `EN_REVISION` cuyo depósito es la sucursal activa, de los más viejos a los más nuevos, con pedido, cliente, origen, total, condición y reserva, y **"Facturar"** (`/ventas?pedido={id}&desde=caja`). Se refresca al montar y cada 15 s. Las marcas de la calle ("Entregado", "Entregado sin facturar hace N días", cobros a rendir) llegan con las specs 19, 20 y 22.
- **Tienda:** "Facturado", la factura con su link (o "la factura se está corrigiendo"), lo facturado frente a lo pedido, los agregados y "Reserva vencida". Nunca ve quién facturó ni las notas internas.

### 10.8 Fuera de esta spec

El pedido entregado en la calle (D15, R10, R11, T9, "Entregado sin facturar") llega con las specs 19, 20 y 22; la fecha de entrega en el aviso llegó con la spec 10 ([sección 11](#11-fecha-de-entrega-y-zona-spec-prov-007)); la entrega y el cobro de lo entregado (incluido el contra entrega) llegaron con la spec 11 ([entregas.md](entregas.md)). Facturar varios pedidos en una factura no está previsto (Q3).

## 11. Fecha de entrega y zona (SPEC-PROV-007)

El cálculo, las zonas y la configuración están en [reparto.md](reparto.md). Lo que cambia en el pedido:

- **Al enviar y al cargar el interno** (D8, R3): el servidor calcula la fecha con `fechaParaPedido()` dentro de la transacción y guarda `FechaEntregaEstimada` y `ZonaRepartoId`, también si el pedido queda en revisión. La localidad es la de la sucursal de entrega, si la tiene, o la del cliente (D3). Fuera de zona con días estimados se guarda la fecha sin zona; sin zonas (R6), nada.
- **Retiro** (D11): la fecha "para retirar" se guarda sin zona y existe aunque el proveedor no tenga zonas.
- **Recálculos** con `correrFechaSiHaceFalta()`, con el hecho `FECHA_ENTREGA` ("Del viernes 11/12 al martes 15/12") en el historial:
  - `CAMBIAR_FORMA_ENTREGA`: en cualquier sentido (cambia el tipo de entrega);
  - `ACEPTAR` un pedido en revisión (D12) y la **facturación** (`alConfirmar`, D8): **solo para adelante** (R5), sin notificación aparte al aceptar.
- **Línea de tiempo de la tienda:** el hecho se ve como "{proveedor} cambió la fecha de entrega".
- **Aviso de facturado con el día** (`textoAvisoFactura()` con `fechaEntrega` y `fechaCambio`; `huboCorrimientoAlFacturar()` mira si hay un `FECHA_ENTREGA` después del último `FACTURAR`):
  - reparto: "Tu pedido PED-000123 fue facturado. Llega el martes 15/12"; si se corrió, "… Cambió la fecha de entrega: ahora llega el jueves 17/12";
  - retiro: "… Listo para retirar en Casa Central desde el martes 15/12"; si se corrió, "… Cambió la fecha: listo para retirar en Casa Central desde el …" (redacción a confirmar, no está en la spec);
  - sin fecha, como antes: "Te avisamos el día de entrega" o "Listo para retirar en Casa Central".

  Vale para el aviso a la tienda, para "Compartir aviso" (`textoAviso` del detalle) y para la tarea diaria.
- **Lo que devuelven las rutas:** `entrega: { fecha, zonaId, zonaNombre, texto }` ([`src/lib/pedidos/entrega.ts`](../../src/lib/pedidos/entrega.ts)) en las filas y el detalle de los dos lados: "Entrega estimada: viernes 11/12", "Entrega estimada: viernes 11/12 (aproximada)" (reparto sin zona) o "Para retirar desde el martes 15/12"; sin fecha, todo `null`.
- **Bandeja del proveedor:** columnas **"Entrega estimada"** y **"Zona"**, filtro por zona (`?zonaId=`, "Todas las zonas", solo si hay zonas) y orden "Más recientes primero", "Entrega más próxima primero" o "Entrega más lejana primero" (`?sortBy=fechaEntrega&sortOrder=asc|desc`, los que no tienen fecha al final; lo ordena el servidor porque la tabla genérica ordena solo la página). El detalle muestra la fecha bajo el número y la zona en "Entrega".
- **Tienda:** el carrito muestra la fecha debajo del total de cada proveedor y la recalcula al cambiar la sucursal o la forma de entrega; "Mis pedidos" y el detalle, el texto de `entrega`; la página del proveedor, "Reparte en tu zona: martes y viernes · Corte 18 h" (D14).

## 12. Limitaciones y pendientes

Detalle en el [ROADMAP](../ROADMAP.md) ("Retoques de SPEC-PROV-005", "Retoques de SPEC-PROV-006" y "Retoques de SPEC-PROV-007"):

- **Empleado sin acceso al perfil del proveedor:** en el pedido interno ve "Cambiar a retiro" y las tres condiciones de pago aunque el proveedor no las acepte (la API lo rechaza). Para ocultarlo hay que exponer `permiteRetiro` y las condiciones en una ruta que no sea solo de administradores.
- **`AddStockModal`** ("Sumar stock" en Artículos) no muestra un toast si falla el guardado (solo `console.error`), así que el aviso de D15 no se ve ahí.
- **Rendimiento del envío:** enviar un pedido tarda ~3,3 s contra Supabase (medido en el test de concurrencia).
- **Búsqueda de "Mis pedidos":** filtra solo la página visible; la API de la tienda no tiene `q`.
- **E2E del cobro en el POS:** la fase 14 prueba el freno de pantalla al agregar; el rechazo del servidor al cobrar de más lo cubren los unitarios (la fase no abre caja en el proveedor).
- **Ícono del carrito:** está en el catálogo, la página del proveedor y "Mis pedidos", no en el encabezado global.
- **Lo que está en la calle** (spec 19) y los **cobros a rendir** (spec 20) todavía no existen: el disponible y el aviso de D15 hablan solo de lo reservado, y "lo que debe" no incluye cobros a rendir.
- **SPEC-PROV-006:**
  - el resumen de un pedido facturado dice "Facturado · Sin factura": `resumenPedido()` fija el texto del pago. Desde la spec 11 el estado de pago correcto se muestra aparte, en los detalles;
  - la tarea de reservas tiene que excluir los pedidos entregados en la calle cuando exista ese dato (spec 19, `STOCK-7`);
  - una factura rechazada por ARCA que nunca obtiene CAE se vuelve a consultar todos los días en la tarea diaria;
  - un artículo del pedido que ya no está en el POS se carga sin IVA ni stock y lo valida el servidor al cobrar;
  - al volver del POS, la bandeja de pedidos depende del refresco de la tabla genérica (el detalle y la lista de la caja ya refrescan al montar).
- **SPEC-PROV-007:** con el carrito en "retirar", si el proveedor deja de ofrecer retiro, el validar sigue calculando la fecha de retiro y la pantalla puede mostrarla mientras el pedido se envía como reparto; la redacción del aviso de retiro con la fecha corrida está a confirmar. Ver [reparto.md](reparto.md#8-limitaciones-y-pendientes).
