# Módulo: Ventas (punto de venta) y comprobantes

**Actualizado:** 22 de diciembre de 2026 (campo Cantidad / Peso, por SPEC-VENT-002; antes, "Enviar a entregas" en el detalle del comprobante, por SPEC-PROV-008; antes, la Devolución de presupuestos y remitos, `STOCK-5` y `CTA-2` en la Nota de Crédito, y `crearNotaCredito()` / `crearDevolucion()` en el núcleo, por SPEC-COMP-003; antes, el POS en modo pedido y las opciones nuevas de `crearVenta()`, por SPEC-PROV-006; el POS controla contra el disponible, por SPEC-PROV-005; antes, cuenta corriente con plazo y deuda vencida, por SPEC-CTA-001)

La pantalla de venta (POS), la emisión de comprobantes y las notas y devoluciones que los corrigen. La autorización en ARCA está en [facturacion-afip.md](facturacion-afip.md).

---

## 1. Pantalla de venta (`/ventas`)

`components/ventas/VentasScreen.tsx`, con el estado de la venta en `store/ventaStore.ts` (Zustand).

- **Tipo de comprobante** (`ComprobanteSelector`): Factura A/B/C, Presupuesto o Remito. La letra sale de la condición de IVA del comercio y del cliente (un comercio RI le hace Factura A a un monotributista, RG 5003) y se corrige sola al cambiar de cliente; ver [facturacion-afip.md](facturacion-afip.md).
- **Cliente** (`ClienteSearch`, `ClienteSearchModal`): "Consumidor Final" por defecto (se crea solo si no existe).
- **Lista de precios** (`PriceListSelector`): minorista, mayorista, etc.
- **Búsqueda de productos** (`ProductSearch`) por código, código de barras o texto, en pestañas **Carrito / Buscar productos** en desktop y mobile ([archivo/ventas-busqueda-tabs.md](../archivo/ventas-busqueda-tabs.md)). Escáner con la cámara (`CameraScannerModal`).
- **Stock que muestra el POS** ([SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md), D2): el **disponible** de la sucursal (`Stock − CantidadReservada`, lo reservado por pedidos B2B; ver [pedidos-b2b.md](pedidos-b2b.md)). Con reservas, la tarjeta (`VentaProductoCard`) dice "Disponible: 1 (49 reservadas)" y el aviso al agregar habla del disponible y de lo reservado; sin reservas dice "Stock: N", como siempre (`src/lib/ventas/disponiblePos.ts`).
- **Precio especial**: `código*precio` (ej. `2*350`) busca el artículo 2 y lo deja en espera a $350.
- **Renglones** (`VentaGrid`, `VentaProductosPanel`): cantidades, descuento por renglón y acciones masivas (eliminar, cambiar lista, descuento). Con "Unificar renglones" activado, el mismo artículo suma cantidad; desactivado (o con precio especial), va en otro renglón.
- **Límite de venta** por artículo (`Articulo.LimiteVenta`) con aviso al superarlo.
- **Totales y pagos** (`VentaFooter`): descuento global en % o $, IVA y varias formas de pago en la misma venta. Si la venta falla, el toast muestra el texto real del error (`extractErrorMessage`; antes, un error con forma `{ message }` se veía como "[object Object]", corregido el 16/12/2026).
- **Ticket** (`TicketImpresion`): con letra, número de ARCA, CAE y QR cuando corresponde, y la leyenda de la Ley 27.618 en los comprobantes A a monotributistas (al final del ticket, en letra chica). Los datos del comercio, del cliente, la leyenda y el pie salen de la **foto tomada al emitir** (`datosImpresion`, ver §3), así que la reimpresión desde el detalle y el ticket del cobro muestran lo mismo que el de la venta aunque después cambien el comercio o el cliente.
- **Barra de última venta** (`VentaFooter`): después de cobrar muestra el comprobante con **"Reimprimir"** y **"Compartir"**. Se va al cargar el primer artículo de la venta siguiente o con la cruz; no aparece en modo diferido (la venta queda pendiente de cobro en Caja).
- **Compartir el comprobante** ([SPEC-COMP-002](../../Specs/link-compartir-comprobante/spec.md)): el botón "Compartir" (`CompartirComprobante`), en el detalle junto a "Reimprimir" y en la barra de última venta, tiene **WhatsApp**, **Copiar link** y **Anular link** (solo si ya hay uno, con confirmación).
  - Aparece si el usuario tiene `ventas:set` y el comprobante se puede compartir (`src/lib/comprobantes/compartible.ts`): facturas A, B y C, notas, presupuestos, remitos y devoluciones. Una factura o nota, solo si su estado fiscal es `Sí` o `No aplica` (SPEC-FISC-004, PD7); en un comercio sin ARCA lleva "Comprobante no válido como factura".
  - Un link por comprobante (`/c/<código>`, sin vencimiento): compartir de nuevo devuelve el mismo; anulado deja de andar y el siguiente es otro (`src/lib/comprobantes/enlaces.ts`).
  - El cliente lo abre sin cuenta, ve un resumen y descarga la **factura A4 en PDF**, armada al vuelo con la foto de impresión (`representacion.ts`, `pdf/FacturaA4.tsx`).
  - WhatsApp (`src/lib/utils/whatsapp.ts`): el teléfono del cliente pasa a solo dígitos y, si no empieza con 54, se le antepone 549; sin teléfono se abre WhatsApp para elegir el contacto. **Limitación:** no corrige el 0 de la característica ni el 15 del celular; en ese caso, "Copiar link".
- **Modo pedido** ([SPEC-PROV-006](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md), solo un comercio proveedor; detalle en [pedidos-b2b.md](pedidos-b2b.md#102-el-pos-en-modo-pedido)): `/ventas?pedido={id}` (o `&desde=caja`, desde Caja › Cobros) carga un pedido B2B para facturarlo: franja "Facturando el pedido PED-000123 de …" con "Salir del pedido", "pedido: N" al lado de la cantidad, "Agregado" en lo que no estaba en el pedido, cliente fijo, precios del pedido (se cambian con los permisos de siempre), forma de pago según la condición (si se cambia, "La condición del pedido es …") y la sucursal tiene que ser el depósito del pedido (si no, aviso y cobro deshabilitado). El estado `pedido` del store no se persiste y se limpia al facturar, al salir o al entrar a `/ventas` sin `?pedido`; si había un carrito, pide confirmar antes de pisarlo. Al terminar de imprimir vuelve al detalle del pedido o a Caja › Cobros. **Sin `?pedido`, el POS es el de siempre.**

### Cantidad y peso

[SPEC-VENT-002](../../Specs/cantidad-peso-balanza/spec.md), Etapa A. El artículo encontrado queda **en espera** (`useArticuloEnEspera`) y el foco pasa al campo "Cantidad" o "Peso (kg)" (`CantidadInput`); con Enter entra a la venta y el foco vuelve al buscador.

- **Por unidad:** arranca en 1 y acepta enteros. **Por peso:** arranca vacío y acepta hasta 3 decimales, con coma o punto; `1.500` es 1,5 kg. El máximo es 99999 (`leerCantidad` en `src/lib/ventas/cantidadPos.ts`).
- **Lector:** un número de 8, 12 o 13 dígitos en el campo es un código de barras. Con un artículo por unidad en espera, lo agrega con 1 y busca el siguiente; con uno por peso, avisa que falta el peso.
- **Entran directo**, sin pasar por el campo: las etiquetas de balanza (con peso o con precio, según Configuración › Ventas) y los artículos por unidad leídos con la cámara.
- **Stock, límite y horario** se controlan al confirmar. Si algo falla, el artículo sigue en espera para corregir la cantidad.
- **No se cobra** con un artículo en espera. Buscar otro desde el buscador lo reemplaza y avisa cuál se descartó.
- **Redondeo** (`ventaStore`): cantidad a 3 decimales y subtotal del renglón a centavos. El servidor también redondea la cantidad a 3, y el control de stock y el descuento usan ese mismo número (en un combo, cantidad × requerido): el stock baja los gramos exactos ([SPEC-STOCK-002](../../Specs/stock-tres-decimales/spec.md)).

### Peso en vivo desde la balanza

[SPEC-VENT-002](../../Specs/cantidad-peso-balanza/spec.md), Etapa B: **implementada, pendiente de prueba con una balanza real** (§7.6 y B7). No ofrecerla a los comercios como función terminada.

- **Solo Chrome o Edge en una computadora** (Web Serial) y con la balanza habilitada en ese navegador; se configura en [Configuración › Ventas](configuracion.md#balanza-de-esta-computadora). En cualquier otro caso, el POS es el de siempre.
- Con un artículo por peso en espera, el campo muestra el peso en vivo y el estado: "Pesando…", "Estable", "Vaciá la balanza" o "Balanza sin conexión". Enter carga el peso si es estable, mayor a cero y de hace menos de 1 segundo.
- **Si el cajero escribe, manda lo escrito**; "Usar la balanza" la retoma. Sin conexión se escribe a mano: la balanza nunca frena la venta.
- **El mismo peso no se carga dos veces:** hay que vaciar la balanza antes del siguiente artículo. Con una tara informada por la Cuora, el peso se escribe a mano hasta confirmar si es neto o bruto (R21).
- El renglón queda con el ícono "Ingresado desde la balanza", igual que con una etiqueta.

| Código (`src/lib/balanza/`) | Qué hace |
|---|---|
| `perfiles.ts` y `lectores.ts` | Los modelos y cómo se lee cada uno. **Corregir o sumar una balanza es tocar solo estos dos** y agregar su mensaje real a `lectores.test.ts` |
| `conexion.ts` y `puertos.ts` | Abrir, pedir el peso, reconectar, "Detectar". Solo envían pedidos de peso: la Cuora tiene órdenes que borran artículos o cierran ventas |
| `balanzaPos.ts` | Qué peso se puede cargar en la venta |
| `simulador.ts` | Balanza simulada, solo con `next dev`: se prende en Configuración › Ventas |

### Atajos de teclado

| Tecla | Acción |
|---|---|
| `F2` | Ir a la búsqueda de productos; con un artículo en espera, lo descarta |
| `F6` | Elegir cliente |
| `↑` / `↓` / `Enter` | Moverse por los resultados y elegir el resaltado (queda en espera) |
| `Enter` en Cantidad / Peso | Agregar el artículo a la venta |
| `Esc` | Volver al carrito; en Cantidad / Peso, descartar el artículo en espera |
| `Ctrl+K` / `Cmd+K` | Búsqueda global (desde el header, en cualquier pantalla) |

## 2. Formas de pago

| Código | Forma | Notas |
|---|---|---|
| 1 | Efectivo | Suma al efectivo de la caja |
| 2 | Tarjeta | Crédito o débito (obligatorio); opcionales: tarjeta, cuotas (solo crédito), cupón y plataforma |
| 3 | Cheque | |
| 4 | Cuenta corriente | Solo clientes con cuenta corriente activada (`ActivarCtaCte`); nunca Consumidor Final. Lo controla también el servidor: `crearVenta()` responde 400 "El cliente no tiene habilitada la cuenta corriente" sin escribir nada. Guarda el vencimiento si el cliente tiene plazo |
| 5 | Transferencia | |

- La suma de los pagos tiene que coincidir con el total (salvo en el modo "puesto de caja separado").
- Al quitar el único pago, el selector vuelve al método de ese pago (antes saltaba a Tarjeta).
- **Medios habilitados** ([SPEC-PAGO-001](../../Specs/gestion-medios-pago/spec.md)): se ofrecen solo los que el comercio habilitó en Configuración › Ventas (`useMediosPago`) y el servidor rechaza el resto. Si el medio por defecto está deshabilitado, el selector arranca vacío.
- **Un medio se puede repetir** en la misma venta (dos transferencias, por ejemplo). Después de un pago se propone el primero sin usar.
- **Detalle** (`DetallePago`): Crédito y Débito a la vista; lo opcional se carga en una ventana. Con Efectivo no hay pasos nuevos.
- Los pagos anteriores con tarjeta, sin crédito o débito, se ven como "Tarjeta (sin especificar)"; en el ticket, "Tarjeta". La plataforma se ve con el nombre que tenía al cobrar.
- **Reglas en un solo lugar:** `src/lib/pagos/medios.ts` (puras), `src/lib/pagos/lineas.ts` (`validarLineasDePago`, contra la base) y `src/lib/validations/lineaPago.schema.ts`.
- El límite de crédito del cliente (`MontoMaximoCtaCte`) **no bloquea** la venta: el resumen diario lista a los clientes que lo superan.
- **Plazo y deuda vencida** ([SPEC-CTA-001](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md), detalle en [clientes.md](clientes.md#2-plazo-de-pago-y-deuda-vencida-spec-cta-001)): si la venta tiene una parte en cuenta corriente y el cliente tiene plazo, el comprobante guarda su vencimiento (día de la venta en hora Argentina + plazo; una venta toda de contado no guarda nada). Al elegir un cliente con saldo, el pie del POS muestra "Saldo en cuenta corriente: $X" y, si tiene deuda vencida, "Tiene $X vencidos hace N días". **Solo avisa: no bloquea la venta.** El cobro de una venta diferida a cuenta corriente (`POST /api/cobros/[id]`) guarda el vencimiento contado desde el día del cobro, y la Nota de Débito a cuenta corriente, desde el día de la nota.

## 3. Reglas al emitir (`POST /api/comprobantes`)

La ruta es una capa fina: sesión, sucursal (header o predeterminada), validación y `crearVenta()` (`src/lib/ventas/crearVenta.ts`, [SPEC-VENT-001](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md)), que concentra las reglas de abajo y acepta un gancho `alConfirmar(tx, comprobante)` dentro de la transacción.

1. Todo en **una transacción**: comprobante, renglones, pagos, tabla específica del tipo, stock, caja y contador.
2. **Caja abierta del usuario en la sucursal de la venta** obligatoria (ver [caja.md](caja.md); con la caja en otra sucursal, 400 "Tu caja está abierta en {sucursal}: cambiá a esa sucursal"), salvo las facturas del modo "puesto de caja separado", que quedan **pendientes** y se cobran en Caja › Cobros.
3. **Stock por sucursal** (`ArticuloStock`): las tres facturas siguen `Configuracion.FacturaDescuentaStock`; presupuestos y remitos, `PresupuestoDescuentaStock` y `RemitoDescuentaStock` (`comprobanteDescuentaStock` en `src/lib/comprobantes/reglasVenta.ts`), además de `Articulo.DescuentaStock`. Si el comprobante descuenta y `Articulo.PermiteStockNegativo` es falso, se valida antes que alcance; si no descuenta, no se valida.
   - **El POS no vende lo reservado** ([SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md), D2, R7): el control previo de `crearVenta()` es contra el **disponible** de la sucursal de la venta (`Stock − CantidadReservada`, con `disponible()` de `src/lib/stock/disponible.ts`), también para los componentes de un combo, con el mensaje de siempre ("Stock insuficiente para Coca-Cola. Requerido: 3, Disponible: 2"). El descuento atómico de `createBaseComprobante()` es un `UPDATE` SQL condicional con `"Stock" - "CantidadReservada" >= cantidad`, así dos ventas a la vez no se llevan lo reservado. **Sin reservas, todo da igual que antes** (R9, tests de caracterización en `crearVenta.test.ts`).
   - **Stock negativo permitido con reservas** (D25): la venta pasa como siempre, pero `crearVenta()` arma `avisosStock` ("Hay 8 reservadas para pedidos de Coca-Cola") y el `POST` lo devuelve; el POS lo muestra en un aviso amarillo ("Stock comprometido") después de cobrar, sin frenar nada. Sin avisos, la respuesta no cambia.
   - **`DescontoStock`** ([SPEC-COMP-003](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md), D9): `createBaseComprobante()` guarda en `Comprobante.DescontoStock` el interruptor con el que se emitió cada factura, presupuesto o remito (verdadero si el comprobante descontaba stock). Los comprobantes anteriores quedan en `null`. Lo usan la NC y la Devolución para devolver stock solo si el origen lo descontó (`STOCK-5`, ver §4).
   - **Opciones de `crearVenta()` para la venta de un pedido** ([SPEC-PROV-006](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md), PD2), todas apagadas por defecto (sin ellas, el resultado es idéntico; tests de caracterización y `crearVenta.pedido.test.ts`): `reservaPropia` (el control previo suma lo que el propio pedido reservó, también a los componentes de un combo), `antesDeComprobante(tx)` (corre al empezar la transacción, antes del comprobante y del descuento de stock), `permitirDiferido` (con `false`, nunca queda diferida) y `permitirCtaCteSinActivar` (saltea el control de `ActivarCtaCte`). Se suman a `descuentaStock` y `vencimientoPago`, que ya existían.
4. **Numeración** por tipo de comprobante (`Contador`, único por `(TenantId, SucursalId, TipoComprobante)`; `src/lib/services/contadores.ts`). Hoy todos los comprobantes de venta (facturas, presupuestos, remitos, NC, ND y la Devolución) piden el número con sucursal `null`: se numeran **por comercio**, con un contador propio por tipo (lo ratificó SPEC-COMP-003 D14 para la Devolución). El número fiscal de ARCA va aparte, por punto de venta.
5. **Pertenencia**: el cliente tiene que ser del comercio. Si una forma de pago es cuenta corriente, además tiene que tener la cuenta corriente activa y no ser el Consumidor Final (400).
6. **Factura A**: solo a clientes Responsables Inscriptos o monotributistas con **CUIT válido** en "DNI / CUIT"; si no, la venta no se guarda y el mensaje dice qué falta (`errorClienteFacturaA`). Las notas A heredan el cliente de la factura; si igual falta el CUIT, se guardan sin enviarse a ARCA y avisan.
7. **Foto de los datos de impresión** ([SPEC-COMP-001](../../Specs/datos-impresion-comprobante/spec.md)): dentro de la misma transacción se guarda en `Comprobante.DatosImpresion` (JSON, versión 1) lo que se imprime y no está en los renglones: emisor (razón social, CUIT, domicilio…), sucursal, receptor (o `null` para el Consumidor Final sin documento), leyenda fiscal y pie (`tomarFotoComprobante` en `src/lib/comprobantes/datosImpresion.ts`). La toman todos los comprobantes de venta: facturas, presupuestos, remitos, notas de crédito y débito, y los movimientos de cuenta corriente. Si falla, la venta no se guarda. Al autorizarse en ARCA se vuelve a tomar una vez; con CAE ya no cambia. Los comprobantes anteriores, sin foto, se imprimen con los datos actuales.
8. **Después de guardar**: notificaciones de stock bajo de los artículos vendidos y autorización en ARCA si corresponde. La venta ya está confirmada: si ARCA falla, no responde o queda por verificar, **nada se revierte** y la respuesta trae el bloque `fiscal` con el estado real (ver [facturacion-afip.md](facturacion-afip.md#5-integridad-y-concurrencia-fiscal-spec-fisc-003)).
9. **Venta de un pedido B2B** (`pedidoB2BId` en el body, [SPEC-PROV-006](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md)): además de `ventas:set`, `pedidos_b2b:set` o una caja abierta en la sucursal activa (409 si la caja está abierta en otra sucursal); la sucursal tiene que ser el depósito del pedido y el cliente, el del pedido. La ruta llama a `crearVenta()` con lo que arma `prepararVentaPedido()` (`src/lib/pedidos/facturarPedido.ts`): descuenta stock con cualquier comprobante, nunca diferida, vencimiento según la condición, libera la reserva y pasa el pedido a `FACTURADO` en la misma transacción. Después del commit y de ARCA, `avisarFactura()` crea el link y avisa a la tienda. El 201 suma `pedidoB2B: { id, numeroTexto }`. Ver [pedidos-b2b.md](pedidos-b2b.md#103-la-venta-facturarpedidots-y-crearventa).

## 4. Notas de Crédito, Devoluciones y Notas de Débito

Se emiten **desde el detalle del comprobante** (`/comprobantes/[id]`, `ComprobanteDetalleScreen`), nunca desde el punto de venta. Una **factura** se corrige con una Nota de Crédito; un **presupuesto o un remito de venta**, con una **Devolución** ([SPEC-COMP-003](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md), cerrada el 17/12/2026). Las notas no tienen letra propia: usan la de la factura.

| | Nota de Crédito (`NotaCreditoModal`) | Devolución (`NotaCreditoModal` con `modo="devolucion"`) | Nota de Débito (`NotaDebitoModal`) |
|---|---|---|---|
| Sobre qué | Factura A, B o C cobrada (no pendiente ni anulada) y, con ARCA, autorizada | Presupuesto (4) o remito de venta (5) del comercio, no eliminado | Factura cobrada (y autorizada, si el comercio usa ARCA) |
| Para qué | Devolver productos de la factura | Devolver productos del presupuesto o remito | Recargo sobre la factura |
| Contenido | Productos y cantidades del origen, con sus precios y el descuento prorrateado; nunca más de lo que tiene, contando lo ya acreditado (por artículo, `calcularNotaCredito()`) | Igual que la NC: el mismo cálculo, contra lo ya devuelto | Concepto e importe libre con IVA incluido; alícuota 21 / 10,5 / 27 (la C no discrimina) |
| Forma | Efectivo, transferencia, tarjeta o cuenta corriente | Las mismas | Cuenta corriente, efectivo o transferencia |
| Cuenta corriente (`CTA-2`) | Para cualquier cliente identificado, tenga o no `ActivarCtaCte`; nunca para el Consumidor Final (400 "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución.") | Igual | Pide `ActivarCtaCte` (sin cambios) |
| Stock (`STOCK-5`) | Vuelve a la sucursal recibida **solo si la factura lo descontó** (`DescontoStock`; sin el dato, la configuración de hoy) | Igual, con el interruptor del presupuesto o remito | No mueve stock |
| Caja | Caja abierta de la sucursal; salida por su forma de pago | Caja abierta de la sucursal; deja su `Movimiento` de salida como registro, pero **no resta de los totales ni del arqueo**, como su origen no sumó (D13, regla 19 de [caja.md](caja.md)) | Caja abierta de la sucursal |
| Fiscal | Va a ARCA después del commit (bloque `fiscal`) | **No fiscal** (R5): sin letra, CAE, QR ni percepciones; leyenda "Documento no válido como factura" | Va a ARCA |
| Numeración | Por comercio | Por comercio, con su contador del tipo 11 (D14) | Por comercio |
| API | `POST /api/comprobantes/nota-credito` | `POST` y `GET /api/comprobantes/devolucion` | `POST /api/comprobantes/nota-debito` |
| Lógica | `crearNotaCredito()` (`src/lib/comprobantes/crearNotaCredito.ts`) | `crearDevolucion()` (`src/lib/comprobantes/crearDevolucion.ts`) | en la ruta |

### 4.1 El núcleo de la NC y la Devolución

Las dos rutas son finas: sesión (`ventas:set`), Zod, sucursal (header `x-sucursal-id` o la predeterminada del usuario) y la función del núcleo. Las entregas y la anulación de pedidos (spec 11, [entregas.md](entregas.md)) usan el mismo núcleo con el depósito del pedido; lo van a usar también las specs 13 y 20.

- **`crearNotaCredito()` y `crearDevolucion()`** (D10) reciben `{ tenantId, usuarioId, empleadoId, sucursalId, comprobanteOrigenId, renglones, formaDevolucion, alConfirmar? }`, con la **sucursal explícita**: la mercadería vuelve a esa sucursal y se usa su caja. Cada una hace sus controles propios y después llama a `acreditarEnTransaccion()`:
  - la NC: factura del comercio (404 "Factura no encontrada"), no pendiente ("La factura todavía está pendiente de cobro: cobrala antes de emitir una Nota de Crédito."), no anulada y, con ARCA, autorizada. Devuelve la nota y si el comercio tiene ARCA; la ruta la envía **después del commit**, sin cambios;
  - la Devolución (D15): comprobante del comercio (404 "Comprobante no encontrado", también si es de otro comercio, R6); una factura responde 400 "Las facturas se corrigen con una Nota de Crédito" y cualquier otro tipo que no sea 4 ni 5, 400 "La devolución es solo para presupuestos y remitos de venta". "Un remito de entrega no se devuelve" lo suma la spec 19 cuando cree el tipo 12.
- **`acreditarEnTransaccion()`** (`src/lib/comprobantes/acreditar.ts`) abre **una transacción** (R4) con el orden de locks de CAJA-001: `lock_timeout`, caja de la sucursal (`exigirCajaParaEscritura()`, 403/409), `FOR UPDATE` del origen, contador y escrituras; al final corre `alConfirmar(tx, comprobante)`. Si algo falla, no queda nada.
- **`acreditarComprobante()`** es el paso común (PD4): controla `CTA-2`, bloquea el origen, lee lo ya acreditado (NC con `acreditadoDe()`, devoluciones con `devueltoDe()` de `src/lib/comprobantes/devolucion.db.ts`), calcula con `calcularNotaCredito()` (R1: "De "{artículo}" se puede acreditar como máximo N"), decide el stock (`STOCK-5`: `origen.DescontoStock ?? comprobanteDescuentaStock(tipo, configuración de hoy)`, y por artículo `Articulo.DescuentaStock` y los combos por componentes, espejo de la venta), numera y crea con `createNotaCredito()` o `createDevolucion()` (`src/lib/services/comprobantes.ts`). No pregunta por pedidos ni por el tipo de comercio (R7).
- **`createDevolucion()`** crea el comprobante tipo 11 (sin IVA discriminado), su fila `Comprobante_Devolucion { Id, ComprobanteId }` y la foto de impresión; el cliente y los datos del receptor salen del presupuesto o remito.

### 4.2 Pantallas

- **Detalle de una factura:** "Nota de Crédito" (con acceso a la página `/ventas`) y "Nota de Débito", sus notas y "Corrige a Factura X" en cada nota.
- **Detalle de un presupuesto o remito de venta:** botón **"Devolución"** si el usuario tiene `ventas:set` y queda algo por devolver; abre `NotaCreditoModal` en modo devolución (título "Devolución", "Sobre el Presupuesto #…", lo que queda de cada renglón y la forma de devolución). Al emitir avisa "Devolución N.º 00000008 emitida". El detalle suma la lista **"Devoluciones"** (número, fecha e importe) y, por renglón, **"Devuelto: 2 de 5"**.
- **Detalle de una devolución:** "Devolución del Presupuesto N.º 00000120" con el link a su origen, y "Compartir" como cualquier comprobante.
- **"Enviar a entregas"** (solo proveedores, con `entregas:set`): en una factura, presupuesto o remito a un cliente identificado, crea un pedido ya facturado para repartirlo (SPEC-PROV-008 D13, `EnviarAEntregasBoton.tsx`).
- **Link público y PDF** (`/c/[token]`, `representacion.ts`, `pdf/FacturaA4.tsx`): tipo "DEVOLUCIÓN", sin letra ni CAE, con "Documento no válido como factura" y la referencia "Devolución del Presupuesto N.º 00000120".
- **Caja actual y cuentas corrientes:** la etiqueta "Devolución" sale de `TIPO_COMPROBANTE_VENTA_LABELS`.

La ND solo se puede hacer sobre una factura ya cobrada (y autorizada, si el comercio usa ARCA). La Devolución no se anula (Q2): si se emitió por error, se corrige con una venta nueva.

## 5. Constantes (`src/lib/constants/comprobantes.ts`)

```ts
TIPO_COMPROBANTE_VENTA = {
  FACTURA_A: 1, FACTURA_B: 2, FACTURA_C: 3,
  PRESUPUESTO: 4, REMITO: 5,
  NOTA_CREDITO: 6,
  CUENTA_CORRIENTE_CLIENTE: 7, // cobro de cuenta corriente
  NOTA_DEBITO: 10,             // 8 y 9 son de compras
  DEVOLUCION: 11,              // no fiscal, corrige presupuestos y remitos (SPEC-COMP-003)
}
TIPOS_CREDITO_VENTA = [NOTA_CREDITO, DEVOLUCION] // restan de las ventas y acreditan al cliente
TIPO_PAGO = { EFECTIVO: 1, TARJETA: 2, CHEQUE: 3, CUENTA_CORRIENTE: 4, TRANSFERENCIA: 5 }
ESTADO_FACTURA = { PENDIENTE: 1, CONFIRMADO: 2, ANULADO: 3 }
```

## 6. Datos (Prisma)

`Comprobante` (cabecera, con la foto `DatosImpresion` en JSON y `DescontoStock`, SPEC-COMP-003) + una tabla por tipo (`Comprobante_Factura`, `_Presupuesto`, `_Remito`, `_NotaCredito`, `_NotaDebito`, `_CuentaCorriente`, `_Devolucion` con el origen en `ComprobanteId`), `DetalleComprobante` (renglones; `ArticuloId` opcional para la ND), `FormaPago` (+ `_Tarjeta`, `_CtaCte`, `_Cheque`), `Movimiento` (caja), `Movimiento_CuentaCorriente`, `ArticuloStock`, `Contador`, `FacturaElectronica`.

## 7. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | GET · POST · PATCH | `ventas:get` / `ventas:set` / `comprobantes:set` | Ver el detalle (`GET ?id=`, con acceso a la sucursal del comprobante) y emitir comprobantes (el POST y el `GET ?id=` devuelven `datosImpresion` con `origen` `EMISION` o `ACTUAL`; el POST y el GET suman el estado fiscal visible); corregir un rechazado por ARCA (PATCH, `comprobantes:set`). Con `pedidoB2BId`, factura un pedido B2B (SPEC-PROV-006). El detalle de un presupuesto o remito suma `devoluciones` y `disponibleDevolucion`; el de una devolución, `origenDevolucion` (SPEC-COMP-003) |
| `/api/comprobantes` (sin `id`) · `/api/comprobantes/resumen` | GET | `comprobantes:get` | Listado general (`/comprobantes`) y sus contadores; ver [facturacion-afip.md](facturacion-afip.md#9-pantallas) |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Nota de Crédito (`crearNotaCredito()`) |
| `/api/comprobantes/devolucion` | GET · POST | `ventas:get` / `ventas:set` | Devolución de un presupuesto o remito (`crearDevolucion()`); `GET ?comprobanteId=`, lo vendido, devuelto y disponible por renglón (SPEC-COMP-003) |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Nota de Débito |
| `/api/comprobantes/enlace` | GET · POST · DELETE | `ventas:get` / `ventas:set` | Link para compartir: ver, crear o devolver el vigente, anular |
| `/api/publico/comprobantes/[token]/pdf` | GET | Pública (30 por minuto por IP) | Factura A4 en PDF del link |
| `/api/ventas/productos` | GET | `ventas:get` | Búsqueda del POS; cada producto trae `Stock`, `CantidadReservada` y `Disponible` de la sucursal (en un combo, calculados desde sus componentes; SPEC-PROV-005) |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda de clientes del POS; `?Id=` trae uno puntual (modo pedido, SPEC-PROV-006) |
| `/api/contadores` | GET | Según el tipo | Próximo número |
| `/api/medios-pago` | GET | Sesión | Medios habilitados, tarjetas y plataformas para registrar un pago (SPEC-PAGO-001) |

## 8. Tests

- **Unitarios**: `src/lib/balanza/*.test.ts`, `src/lib/ventas/cantidadPos.test.ts`, `src/store/ventaStore.redondeo.test.ts`, `src/components/ventas/*.test.tsx` (pantalla, búsqueda, grilla, footer, pagos, ticket, clientes), `src/lib/ventas/calculos.test.ts`, `src/lib/comprobantes/{notaCredito,datosImpresion,reglasVenta}.test.ts`, `src/lib/services/comprobantes.test.ts` (foto al crear cada tipo), `src/components/comprobantes/{ComprobanteDetalleScreen,CompartirComprobante}.test.tsx` (reimpresión y compartir), `src/lib/comprobantes/{enlaces,compartible,representacion,qrArca,fechaComprobante}.test.ts`, `src/lib/comprobantes/pdf/FacturaA4{,.contenido}.test.tsx`, `src/lib/utils/whatsapp.test.ts`, `src/app/c/[token]/page.test.tsx`, `src/app/api/comprobantes/**/route.test.ts`, `src/app/api/ventas/{productos,clientes}/route.test.ts`, `src/store/renglonesRepetidos.test.ts`, `src/test/validation/comprobantes-validation.test.ts`. Disponible y reservas (SPEC-PROV-005): `src/lib/ventas/{crearVenta,disponiblePos}.test.ts`, `src/components/ventas/{VentaProductoCard,VentaFooter.avisosStock,VentasScreen.disponible}.test.tsx`; la concurrencia real contra lo reservado, `src/lib/pedidos/pedidos.concurrent.test.ts`. Modo pedido (SPEC-PROV-006): `src/lib/ventas/crearVenta.pedido.test.ts`, `src/app/api/comprobantes/route.pedido.test.ts`, `src/components/ventas/VentasScreen.pedido.test.tsx` y `src/store/ventaStore.pedido.test.ts`. NC y Devolución (SPEC-COMP-003): caracterización de la NC (`src/app/api/comprobantes/nota-credito/route.caracterizacion.test.ts`, `src/lib/services/comprobantes.notaCredito.caracterizacion.test.ts`), `src/lib/comprobantes/{acreditar,crearNotaCredito,crearDevolucion}.test.ts`, `src/lib/services/comprobantes.devolucion.test.ts`, `src/app/api/comprobantes/devolucion/route.test.ts`, `src/app/api/comprobantes/route.devolucion.test.ts`, `src/lib/validations/devolucion.schema.test.ts`, `src/lib/constants/comprobantes.test.ts` y `src/components/comprobantes/{NotaCreditoModal,ComprobanteDetalleDevolucion}.test.tsx`.
- **E2E**: Fase 8 — `e2e/journey/07-ventas.spec.ts` (venta, compartir la factura y abrir el link sin sesión, ND y NC; la devolución de un presupuesto (D16, SPEC-COMP-003; 8.24 a 8.29); 8.21 a 8.23: venta a cuenta corriente con vencimiento y cobro aplicado a la factura; 8.30 a 8.34: cantidad, peso, balanza simulada y etiqueta de balanza); Fase 14 — 14.19 (`13-portal-proveedores.spec.ts`: el POS del proveedor muestra "Disponible: 1 (49 reservadas)" y no deja agregar lo reservado), 14.20 ("Generar venta": el POS en modo pedido reduce un renglón, agrega otro artículo y cobra); Fase 13 — `12-viaje-completo.spec.ts` (venta del día completo).
