# Módulo: Ventas (punto de venta) y comprobantes

**Actualizado:** 2 de diciembre de 2026

La pantalla de venta (POS), la emisión de comprobantes y las notas que los corrigen. La autorización en ARCA está en [facturacion-afip.md](facturacion-afip.md).

---

## 1. Pantalla de venta (`/ventas`)

`components/ventas/VentasScreen.tsx`, con el estado de la venta en `store/ventaStore.ts` (Zustand).

- **Tipo de comprobante** (`ComprobanteSelector`): Factura A/B/C, Presupuesto o Remito. La letra sale de la condición de IVA del comercio y del cliente (un comercio RI le hace Factura A a un monotributista, RG 5003) y se corrige sola al cambiar de cliente; ver [facturacion-afip.md](facturacion-afip.md).
- **Cliente** (`ClienteSearch`, `ClienteSearchModal`): "Consumidor Final" por defecto (se crea solo si no existe).
- **Lista de precios** (`PriceListSelector`): minorista, mayorista, etc.
- **Búsqueda de productos** (`ProductSearch`) por código, código de barras o texto, en pestañas **Carrito / Buscar productos** en desktop y mobile ([features/ventas-busqueda-tabs.md](../features/ventas-busqueda-tabs.md)). Escáner con la cámara (`CameraScannerModal`).
- **Precio especial**: `código*precio` (ej. `2*350`) agrega el artículo 2 a $350.
- **Renglones** (`VentaGrid`, `VentaProductosPanel`): cantidades, descuento por renglón y acciones masivas (eliminar, cambiar lista, descuento). Con "Unificar renglones" activado, el mismo artículo suma cantidad; desactivado (o con precio especial), va en otro renglón.
- **Límite de venta** por artículo (`Articulo.LimiteVenta`) con aviso al superarlo.
- **Totales y pagos** (`VentaFooter`, `PaymentModal`): descuento global en % o $, IVA y varias formas de pago en la misma venta.
- **Ticket** (`TicketImpresion`): con letra, número de ARCA, CAE y QR cuando corresponde, y la leyenda de la Ley 27.618 en los comprobantes A a monotributistas (al final del ticket, en letra chica). Los datos del comercio, del cliente, la leyenda y el pie salen de la **foto tomada al emitir** (`datosImpresion`, ver §3), así que la reimpresión desde el detalle y el ticket del cobro muestran lo mismo que el de la venta aunque después cambien el comercio o el cliente.

### Atajos de teclado

| Tecla | Acción |
|---|---|
| `F2` | Ir a la búsqueda de productos |
| `F6` | Elegir cliente |
| `↑` / `↓` / `Enter` | Moverse por los resultados y agregar el resaltado |
| `Esc` | Volver al carrito |
| `Ctrl+K` / `Cmd+K` | Búsqueda global (desde el header, en cualquier pantalla) |

## 2. Formas de pago

| Código | Forma | Notas |
|---|---|---|
| 1 | Efectivo | Suma al efectivo de la caja |
| 2 | Tarjeta | Tarjeta, cuotas y cupón |
| 3 | Cheque | |
| 4 | Cuenta corriente | Solo clientes con cuenta corriente activada (`ActivarCtaCte`); nunca Consumidor Final |
| 5 | Transferencia | |

- La suma de los pagos tiene que coincidir con el total (salvo en el modo "puesto de caja separado").
- Al quitar el único pago, el selector vuelve al método de ese pago (antes saltaba a Tarjeta).
- El límite de crédito del cliente (`MontoMaximoCtaCte`) **no bloquea** la venta: el resumen diario lista a los clientes que lo superan.

## 3. Reglas al emitir (`POST /api/comprobantes`)

1. Todo en **una transacción**: comprobante, renglones, pagos, tabla específica del tipo, stock, caja y contador.
2. **Caja abierta del usuario** obligatoria (ver [caja.md](caja.md)), salvo las facturas del modo "puesto de caja separado", que quedan **pendientes** y se cobran en Caja › Cobros.
3. **Stock por sucursal** (`ArticuloStock`): las tres facturas siguen `Configuracion.FacturaDescuentaStock`; presupuestos y remitos, `PresupuestoDescuentaStock` y `RemitoDescuentaStock` (`comprobanteDescuentaStock` en `src/lib/comprobantes/reglasVenta.ts`), además de `Articulo.DescuentaStock`. Si el comprobante descuenta y `Articulo.PermiteStockNegativo` es falso, se valida antes que alcance; si no descuenta, no se valida.
4. **Numeración** por tipo de comprobante y sucursal (`Contador`, único por `(TenantId, SucursalId, TipoComprobante)`; `src/lib/services/contadores.ts`).
5. **Pertenencia**: el cliente tiene que ser del comercio.
6. **Factura A**: solo a clientes Responsables Inscriptos o monotributistas con **CUIT válido** en "DNI / CUIT"; si no, la venta no se guarda y el mensaje dice qué falta (`errorClienteFacturaA`). Las notas A heredan el cliente de la factura; si igual falta el CUIT, se guardan sin enviarse a ARCA y avisan.
7. **Foto de los datos de impresión** ([SPEC-COMP-001](../../Specs/datos-impresion-comprobante/spec.md)): dentro de la misma transacción se guarda en `Comprobante.DatosImpresion` (JSON, versión 1) lo que se imprime y no está en los renglones: emisor (razón social, CUIT, domicilio…), sucursal, receptor (o `null` para el Consumidor Final sin documento), leyenda fiscal y pie (`tomarFotoComprobante` en `src/lib/comprobantes/datosImpresion.ts`). La toman todos los comprobantes de venta: facturas, presupuestos, remitos, notas de crédito y débito, y los movimientos de cuenta corriente. Si falla, la venta no se guarda. Al autorizarse en ARCA se vuelve a tomar una vez; con CAE ya no cambia. Los comprobantes anteriores, sin foto, se imprimen con los datos actuales.
8. **Después de guardar**: notificaciones de stock bajo de los artículos vendidos y autorización en ARCA si corresponde.

## 4. Notas de Crédito y de Débito

Se emiten **desde el detalle de la factura** (`/comprobantes/[id]`, `ComprobanteDetalleScreen`), nunca desde el punto de venta. No tienen letra propia: usan la de la factura.

| | Nota de Crédito (`NotaCreditoModal`) | Nota de Débito (`NotaDebitoModal`) |
|---|---|---|
| Para qué | Devolver productos de la factura | Recargo sobre la factura |
| Contenido | Productos y cantidades de la factura, con sus precios y descuento; no se puede acreditar más de lo facturado | Concepto e importe libre con IVA incluido; alícuota 21 / 10,5 / 27 (la C no discrimina) |
| Dinero | Devolución (resta a la caja o a la cuenta corriente) | Cobro por cuenta corriente, efectivo o transferencia |
| Stock | Vuelve al stock (si las facturas descuentan stock) | No mueve stock |
| Caja | Necesita la caja abierta del usuario | Necesita la caja abierta del usuario |
| API | `POST /api/comprobantes/nota-credito` | `POST /api/comprobantes/nota-debito` |
| Lógica | `src/lib/comprobantes/notaCredito.ts` | en la ruta |

La ND solo se puede hacer sobre una factura ya cobrada (y autorizada, si el comercio usa ARCA). El detalle de la factura muestra sus notas y cada nota muestra "Corrige a Factura X".

## 5. Constantes (`src/lib/constants/comprobantes.ts`)

```ts
TIPO_COMPROBANTE_VENTA = {
  FACTURA_A: 1, FACTURA_B: 2, FACTURA_C: 3,
  PRESUPUESTO: 4, REMITO: 5,
  NOTA_CREDITO: 6,
  CUENTA_CORRIENTE_CLIENTE: 7, // cobro de cuenta corriente
  NOTA_DEBITO: 10,             // 8 y 9 son de compras
}
TIPO_PAGO = { EFECTIVO: 1, TARJETA: 2, CHEQUE: 3, CUENTA_CORRIENTE: 4, TRANSFERENCIA: 5 }
ESTADO_FACTURA = { PENDIENTE: 1, CONFIRMADO: 2, ANULADO: 3 }
```

## 6. Datos (Prisma)

`Comprobante` (cabecera, con la foto `DatosImpresion` en JSON) + una tabla por tipo (`Comprobante_Factura`, `_Presupuesto`, `_Remito`, `_NotaCredito`, `_NotaDebito`, `_CuentaCorriente`), `DetalleComprobante` (renglones; `ArticuloId` opcional para la ND), `FormaPago` (+ `_Tarjeta`, `_CtaCte`, `_Cheque`), `Movimiento` (caja), `Movimiento_CuentaCorriente`, `ArticuloStock`, `Contador`, `FacturaElectronica`.

## 7. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | GET · POST · PATCH | `ventas:get` / `ventas:set` | Ver y emitir comprobantes (el POST y el `GET ?id=` devuelven `datosImpresion` con `origen` `EMISION` o `ACTUAL`); corregir un rechazado por ARCA |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Nota de Crédito |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Nota de Débito |
| `/api/ventas/productos` | GET | `ventas:get` | Búsqueda del POS |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda de clientes del POS |
| `/api/contadores` | GET | Según el tipo | Próximo número |
| `/api/tarjetas` | GET | `caja:get` | Tarjetas |

## 8. Tests

- **Unitarios**: `src/components/ventas/*.test.tsx` (pantalla, búsqueda, grilla, footer, pagos, ticket, clientes), `src/lib/ventas/calculos.test.ts`, `src/lib/comprobantes/{notaCredito,datosImpresion,reglasVenta}.test.ts`, `src/lib/services/comprobantes.test.ts` (foto al crear cada tipo), `src/components/comprobantes/ComprobanteDetalleScreen.test.tsx` (reimpresión), `src/app/api/comprobantes/**/route.test.ts`, `src/app/api/ventas/{productos,clientes}/route.test.ts`, `src/store/renglonesRepetidos.test.ts`, `src/test/validation/comprobantes-validation.test.ts`.
- **E2E**: Fase 8 — `e2e/journey/07-ventas.spec.ts` (venta, ND y NC); Fase 13 — `12-viaje-completo.spec.ts` (venta del día completo).
