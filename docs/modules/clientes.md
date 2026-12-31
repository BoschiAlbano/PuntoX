# Módulo: Clientes y cuenta corriente

**Actualizado:** 18 de diciembre de 2026 (el cobro aplicado en la entrega y el vencimiento del contra entrega, por [SPEC-PROV-008](../../Specs/portal-proveedores/entregas-hoja-carga/spec.md); antes, la Devolución como haber imputado a su origen y `CTA-2` en la NC, por [SPEC-COMP-003](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md); antes, plazo de pago y deuda vencida, por [SPEC-CTA-001](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md))

Clientes del comercio, sus datos fiscales y su cuenta corriente: ventas a crédito, pagos, límite de crédito, plazo de pago y deuda vencida.

---

## 1. Reglas de negocio

1. **Documento**: DNI (7 u 8 dígitos) o CUIT (11, con dígito verificador), opcional y guardado solo con números (`documentoSchema` en `src/lib/validations/documento.ts`, migración `20261130180000_documento_cuit`). Una **Factura A** exige un cliente con CUIT.
2. **Obligatorios**: nombre, apellido, dirección, email, localidad y condición de IVA.
3. **Ubicación** en cascada: provincia → departamento → localidad (`/api/provincias`, `/api/departamentos`, `/api/localidades`).
4. **Lista de precios por cliente** (`ListaPrecioId`, opcional).
5. **Cuenta corriente**: `ActivarCtaCte` habilita **comprar a plazo**, no tener saldo (SPEC-CTA-001, D11). Sin la marca no se le puede vender a cuenta corriente: el POS no ofrece la forma de pago y `crearVenta()` lo controla en el servidor (400 "El cliente no tiene habilitada la cuenta corriente", también para el Consumidor Final, sin escribir nada). La Nota de Débito y el cobro de una venta diferida a cuenta corriente exigen la misma marca. **La Nota de Crédito y la Devolución, no** (`CTA-2`, [SPEC-COMP-003](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md), 17/12/2026): devuelven a cuenta corriente a cualquier cliente identificado, tenga o no la marca, y nunca al Consumidor Final (400 "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución."). El **saldo vale para cualquier cliente identificado**: una deuda de un contra entrega, los cobros, las Notas de Crédito y las devoluciones se ven aunque la marca esté apagada. Con `TieneLimiteCompra` se fija `MontoMaximoCtaCte` (máximo 999.999.999.999). El límite **no bloquea** la venta: el resumen diario avisa qué clientes lo superan.
6. **Consumidor Final**: cliente por defecto del punto de venta; nunca puede comprar a cuenta corriente ni tener plazo. Se reconoce por nombre y apellido ("Consumidor" "Final"; `src/lib/clientes/consumidorFinal.ts`), así que un cliente real con ese nombre se trata como el genérico.
7. **Desactivar y reactivar**: `DELETE ?Id=` alterna `EstaEliminado`; `&permanente=true` borra de verdad solo si estaba desactivado y no tiene comprobantes (si no, 409).
8. **Edición**: `GET ?Id=` trae ese cliente con condición de IVA, ubicación, cuenta corriente y plazo (antes se ignoraba y se editaba otro).
9. **Alta en un solo lugar**: `crearCliente()` (`src/lib/clientes/crearCliente.ts`) tiene la lógica del `POST /api/clientes` (validaciones, mail único por comercio, reglas del plazo) y la reutiliza la aprobación de un vínculo cuando el proveedor crea el cliente con los datos de la tienda (SPEC-PROV-003). Esos clientes se crean con apellido `"-"` (la tienda es un comercio y el apellido es obligatorio).
10. **Comercio proveedor** (SPEC-PROV-003): la ficha suma la sección **"PuntoX"** (estado del vínculo con la tienda o "Invitar a PuntoX") y el listado, el chip **"En PuntoX"**; la API devuelve `VinculoPuntoX` solo a los proveedores. Ver [vinculos-comerciales.md](vinculos-comerciales.md).

## 2. Plazo de pago y deuda vencida (SPEC-CTA-001)

### 2.1 Plazo y vencimiento

- **Plazo del cliente** (`Persona_Cliente.DiasPlazoPago`): entero de 0 a 365 o vacío, solo con la cuenta corriente activada y nunca en el Consumidor Final (si no, 400 "El plazo de pago requiere la cuenta corriente activada" / "El Consumidor Final no puede tener plazo de pago"). **Vacío = sin plazo**: sus ventas no llevan vencimiento y nunca figuran vencidas, como siempre. **0 = contado**: vence el mismo día. Apagar la cuenta corriente borra el plazo.
- **Vencimiento del comprobante** (`Comprobante.FechaVencimientoPago`, un día calendario sin hora): se guarda **solo si el comprobante tiene una parte en cuenta corriente** y el cliente tiene plazo (una venta toda de contado no guarda nada). Es el día del comprobante en hora Argentina más el plazo. Lo guardan `crearVenta()` (facturas, presupuestos y remitos), la Nota de Débito a cuenta corriente y el **cobro de una venta diferida a cuenta corriente** (`POST /api/cobros/[id]`), este último contado desde el **día del cobro**. Si después cambia el plazo, lo ya emitido **no cambia**; los comprobantes anteriores a la spec quedan sin vencimiento.
- **Fechas `@db.Date`**: se leen con `fechaDbAString()` y se escriben con `fechaStringADb()` (`src/lib/utils/rangoFechas.ts`), nunca con `fechaArgentina()` (daría el día anterior).

### 2.2 Un solo cálculo

Todo saldo sale de `src/lib/cuentaCorriente/`: ninguna ruta suma `FormaPago` de cuenta corriente por su cuenta.

| Pieza | Qué hace |
|---|---|
| `movimientos.ts` — `leerMovimientosCtaCte()` | Lee, por lotes (dos consultas sin importar cuántos clientes), los movimientos de un comercio. **Debe**: la parte en cuenta corriente de facturas A, B y C, presupuestos, remitos y Notas de Débito. **Haber**: los cobros (tipo 7) y la parte en cuenta corriente de las Notas de Crédito y de las **Devoluciones** (tipo 11, `TIPOS_CREDITO_VENTA`; el origen sale de `Comprobante_NotaCredito` o de `Comprobante_Devolucion`). Siempre con el `TenantId` de la sesión y sin mirar `ActivarCtaCte` |
| `estado.ts` — `estadoCuentaCorriente()` | Función pura: saldo, vencido, días de atraso, pendientes, estado de pago de cada factura y cobros en espera |
| `movimientos.ts` — `estadoDeClientes()` | Atajo: lectura más cálculo para varios clientes con "hoy" en hora Argentina (`hoyArgentina()`) |
| `vencimiento.ts` — `fijarVencimientoPago()` | Pone el vencimiento de un comprobante que no lo tiene; si ya tiene uno, no hace nada |
| `cobrosEnEspera.ts` — `resolverCobrosEnEspera()` | Resuelve los cobros que esperan la factura de un pedido |

**Imputación** (se calcula, no se guarda): (1) cada cobro con factura elegida va a esa factura; (2) cada Nota de Crédito o Devolución, a su comprobante de origen (la factura, o el presupuesto o remito); (3) los cobros que esperan la factura de un pedido no se imputan; (4) lo que sobra y los demás cobros, del comprobante más viejo al más nuevo. De cada factura queda una parte pendiente.

- **Vencido**: suma de las partes pendientes con vencimiento **anterior a hoy** (una factura que vence hoy todavía no está vencida). **Días de atraso**: del vencimiento pendiente más viejo a hoy. Sin vencimiento no hay vencido, pero sí saldo.
- **Estado de pago** de cada factura: Pagada, Pago parcial (con lo que falta) o Pendiente.
- Si el haber supera al debe, el saldo queda negativo (a favor del cliente) y no hay nada vencido. Elegir o no una factura al cobrar cambia qué está vencido, nunca el saldo.
- Un **cobro que espera** la factura de un pedido cuenta en el saldo pero no baja lo vencido de ninguna factura, así que lo vencido puede ser mayor que el saldo.

Piezas para otros módulos (sin pantalla ni ruta): `crearVenta({ opciones: { vencimientoPago } })` acepta `PLAZO_CLIENTE` (el de siempre), `SIN_VENCIMIENTO` o `FECHA` (`AAAA-MM-DD`, que puede ser anterior a la venta); `registrarPagoCuentaCorriente(…, { facturaImputadaId?, esperaFactura? })` (las dos juntas, 400); `esperaFactura` no se expone en la API.

**En la entrega** (SPEC-PROV-008, [entregas.md](entregas.md)): el cobro se registra con `registrarPagoCuentaCorriente()` aplicado a la factura del pedido hasta lo que debe; lo que sobra es otro recibo sin factura. Un pedido **contra entrega** se factura sin vencimiento y, al entregarlo, `fijarVencimientoPago()` le pone el de ese día: lo que no se cobró pasa a vencido al día siguiente.

### 2.3 Las cuatro pantallas dan el mismo saldo

El listado de clientes, la pantalla de cuentas corrientes, el buscador del POS y el resumen diario usan el mismo cálculo (test `src/lib/resumen/r1.pantallas.test.ts`). Eso cambió el saldo de algunos clientes: una **Nota de Crédito a cuenta corriente resta** de la deuda (antes el listado y el resumen la sumaban) y el POS cuenta los **presupuestos** a cuenta corriente.

## 3. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Persona` | Nombre, apellido, documento (`Dni`: DNI o CUIT), dirección, teléfono, mail, localidad, `TenantId` |
| `Persona_Cliente` (1:1 con `Persona`) | Condición de IVA, `ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte`, `ListaPrecioId`, `DiasPlazoPago` (plazo en días; nulo = sin plazo) |
| `Comprobante` | `FechaVencimientoPago`: vencimiento de la parte en cuenta corriente (nulo = sin vencimiento) |
| `Comprobante_CuentaCorriente` (tipo 7) | Pagos del cliente a su cuenta, con `FacturaImputadaId` (la factura a la que se aplica, opcional, FK a `Comprobante`) y `EsperaFactura` (cobro que espera la factura de un pedido) |
| `FormaPago_CtaCte` / `Movimiento_CuentaCorriente` | Ventas a cuenta corriente y movimientos de la cuenta |
| `CondicionIva` | Catálogo fiscal (Responsable Inscripto, Monotributista, Exento, Consumidor Final…) |

`CondicionIva` (condición fiscal de una persona) no es lo mismo que `Iva` (alícuotas de los productos). Migración `20261214130000_plazo_pago`: aditiva y sin datos (nada cambia hasta cargar un plazo o elegir una factura al cobrar).

## 4. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/clientes` | GET · POST · PATCH · DELETE | `clientes:get` / `clientes:set` | CRUD (`?q=`, `?Id=`, `?incluirInactivos=`, `DELETE ?Id=&permanente=`). El listado suma `SaldoCtaCte`, `VencidoCtaCte` y `DiasAtrasoCtaCte`; el plazo viaja en `Persona_Cliente.DiasPlazoPago` (alta y edición lo reciben como `DiasPlazoPago` y responden `diasPlazoPago`) |
| `/api/CtaCteCliente` | GET · POST | `clientes:get` / `clientes:set` | GET: movimientos de un cliente (`?clienteId=`) con saldo acumulado, `resumen` (saldo, vencido, días de atraso, cobros en espera) y `facturasPendientes`; en cada movimiento `vencimiento`, `pendiente`, `estadoPago`, `vencida`, `esperaFactura` y `facturaImputadaId`. POST: registrar un pago, con `facturaImputadaId` opcional; el body es estricto (un campo de más, 400) |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda rápida desde el punto de venta (máx. 50); devuelve `saldoActual`, `vencido` y `diasAtraso` de cualquier cliente, tenga o no la cuenta corriente activa |
| `/api/condiciones-iva` | GET | Pública | Condiciones de IVA |

El body usa los nombres de Prisma (`Nombre`, `Apellido`, `Dni`, `Mail`, `LocalidadId`, `CondicionIvaId`, …); ver `src/lib/validations/cliente.schema.ts`.

**Cobro aplicado a una factura** (`facturaImputadaId`): la factura tiene que ser del comercio, de un tipo que suma al debe, con deuda de este cliente y algo pendiente; si no, 400 ("La factura elegida no existe", "…no es una factura que sume a la cuenta corriente", "…no tiene deuda en la cuenta corriente de este cliente" o "…ya está pagada"). Un cobro mayor que lo pendiente de la factura baja la factura y el resto va a lo más viejo. El POST rechaza además cobrar con cuenta corriente (400) y exige la caja abierta de la sucursal.

## 5. Pantallas y componentes

| Ruta | Componente |
|---|---|
| `/clientes` | `components/clientes/ClienteCRUD.tsx` (`GenericCrud`, exportación CSV/XLS, acciones masivas) |
| `/clientes/new` y `/clientes/[id]` | `ClienteForm.tsx` |
| `/clientes/cuentas-corrientes` | `CuentasCorrientesCRUD.tsx` |

Hook de cuenta corriente: `useCtaCte` (`useMovimientosCliente` y `useEstadoCliente` comparten una sola consulta).

- **Ficha del cliente**: en la sección de cuenta corriente, "Plazo de pago (días)" (vacío = sin plazo, 0 = contado, de 0 a 365); deshabilitado y vacío si la cuenta corriente no está activada.
- **Cuentas corrientes**: tarjetas **Saldo**, **Vencido** y **Días de atraso** (las dos últimas en rojo si hay algo vencido); debajo, "A cuenta de pedidos sin facturar: $X" si hay cobros en espera; en los movimientos, las columnas **Vence** y **Estado** (Pagada, Pago parcial: faltan $X o Pendiente, más la marca "Vencida"; el cobro en espera dice "Espera la factura"). El modal "Nuevo Pago" tiene el selector opcional **"Aplicar a la factura"** (número, día en hora Argentina, pendiente y vencimiento) y avisa cuando el cobro supera lo pendiente.
- **Alta desde la calle** (SPEC-CALLE-004): quien vende por autoventa puede dar de alta un cliente. Queda para revisar en Preventa › Clientes nuevos y compra solo al contado hasta entonces. Ver [preventa](preventa.md#10-autoventa).
- **Cobrado en la calle** (SPEC-CALLE-003): el recibo baja la deuda en el momento y se marca "Cobrado por Pedro · a rendir" hasta que la caja recibe la rendición. Si se anula, o la transferencia no se acreditó, la deuda vuelve. Ver [caja](caja.md).
- **Listado de clientes**: los que tienen deuda vencida llevan la marca roja "Vencida" con el monto y los días de atraso (también sin la cuenta corriente activa). El botón de cuenta corriente es rojo con cualquier deuda (componente compartido con proveedores); lo vencido se distingue por la marca.
- **POS**: al elegir un cliente con saldo, `VentaFooter` muestra "Saldo en cuenta corriente: $X" (y "a favor" si es negativo) y, si hay deuda vencida, "Tiene $X vencidos hace N días". **Solo informa: no bloquea la venta.** La forma de pago cuenta corriente se ofrece únicamente a clientes con la cuenta corriente activa.
- **Resumen diario** (email, [notificaciones.md](notificaciones.md)): la sección "Clientes con deuda vencida" (nombre, vencido y días de atraso, los más atrasados primero, con el tope de filas de las otras secciones) y la de límite de crédito usan el saldo único.

## 6. Tests

- **Unitarios**: `src/app/api/{clientes,CtaCteCliente,ventas/clientes,condiciones-iva}/route.test.ts` (más `CtaCteCliente/route.post.test.ts`, `cobros/[id]/route.test.ts` y `comprobantes/nota-debito/route.test.ts`), `src/lib/cuentaCorriente/*.test.ts` (`estado`, `movimientos`, caracterización, `vencimiento`, `cobrosEnEspera`), `src/lib/resumen/{diario,r1.pantallas}.test.ts`, `src/lib/ventas/crearVenta.test.ts`, `src/lib/validations/{cliente,pagoCtaCte}.schema.test.ts`, `src/lib/utils/rangoFechas.test.ts`, `src/components/clientes/{ClienteCRUD,ClienteForm,CuentasCorrientesCRUD}.test.tsx`, `src/components/ventas/{ClienteSearch,VentaFooter}.test.tsx`, `src/lib/adapters/cliente.adapter.test.ts`, `src/lib/validations/documento.test.ts`, `src/test/validation/` (cliente y cuenta corriente), hook `useCtaCte`.
- **E2E**: Fase 5 — `e2e/journey/04-clientes.spec.ts` (alta, búsqueda, edición, validaciones de CUIT y email, desactivar; 5.12 a 5.14: plazo de pago y tarjetas de cuentas corrientes). Fase 8 — `07-ventas.spec.ts` (8.21 a 8.23: venta a cuenta corriente con vencimiento y cobro aplicado a la factura, con "Cliente CtaCte E2E"). El aviso del POS "vencidos hace N días" no tiene E2E: necesita deuda vencida real; lo cubren los tests de componente.

## 7. Limitaciones conocidas

- La notificación in-app del resumen diario no menciona la deuda vencida: solo el email.
- El límite de crédito sigue sin bloquear: el cobro diferido compara cada pago con el monto máximo sin restar la deuda actual (ver el [ROADMAP](../ROADMAP.md)).
