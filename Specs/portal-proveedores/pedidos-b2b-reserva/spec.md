# 🛒 Especificación Técnica (SDD): Pedidos B2B con reserva de stock

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-005` |
| **Versión** | `1.2.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD) |
| **Fecha de actualización** | 2026-12-04 |
| **Módulos relacionados** | Marketplace (tienda), Portal del proveedor, Stock por sucursal, Ventas (POS), Clientes y cuenta corriente, Notificaciones, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 8, etapa 1 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.2 (carrito y checkout), §3.2.1, §3.3 (salvo el vencimiento), §3.7 (hasta `PENDIENTE`), §3.8 ("En el portal"), §2.6.3, §2.6.4, §8.1 (`CantidadReservada`), §8.2 (`PedidoB2B`, `DetallePedidoB2B`), §8.3 (reglas 6 y 8), §10.1 y §10.3 · `PROV-D7` (la reserva), `PROV-D10`, `PROV-D11`, `PROV-D13` (la parte del portal), `PROV-D19` |
| **Depende de** | [SPEC-PROV-004](../publicaciones-proveedor/spec.md) (publicaciones y catálogo), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (saldo y deuda vencida), [SPEC-PROV-003](../vinculos-comerciales/spec.md) (vínculos), [SPEC-FISC-001](../percepciones-venta/spec.md) (percepción estimada, Q5) |
| **Habilita** | Generar la venta desde el pedido y vencimiento de reservas (spec 9), fecha de entrega (spec 10) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D14 y Q1 a Q6 tal como se propusieron. |
| 1.2.0 | 2026-12-05 | Cambio aprobado con la [SPEC-CALLE-002](../calle-preventista/spec.md) (su D7): `OrigenPedidoB2B` suma `PREVENTISTA` y el pedido guarda `PreventistaUsuarioId`. Se arma como el `INTERNO`, pero con un motivo de revisión queda `EN_REVISION` (el preventista no decide). |

---

## 1. Objetivo

Que la **tienda vinculada** arme un **carrito por proveedor** desde el catálogo y **envíe el pedido**, y que el pedido **reserve el stock** en el depósito del proveedor para que nadie más se lo lleve, ni otra tienda ni el mostrador del propio proveedor.

La reserva es **mixta** (`PROV-D7`): el pedido de un cliente de confianza reserva al enviarse; el que necesita una decisión (vínculo suspendido, deuda vencida, supera el crédito) entra **en revisión** y reserva cuando el proveedor lo acepta.

Al enviar, la tienda elige la **condición de pago**: cuenta corriente, contra entrega o anticipado. El pago en sí ocurre después: en la venta (spec 9) o al entregar (spec 11).

**Para quién:**
- La **tienda**, que pide a sus proveedores sin llamar ni mandar mensajes, y ve el estado de cada pedido.
- El **proveedor**, que recibe los pedidos en una bandeja, con el stock ya apartado, y carga los pedidos que le llegan por teléfono.

**Éxito:** "Almacén Don Pepe" agrega 4 cajas de Coca-Cola y 2 de Sprite al carrito de "Distribuidora Norte" (mínimo $100.000). El carrito dice "Te faltan $12.400 para el mínimo"; suma una caja más y envía a cuenta corriente. El pedido PED-000123 queda `PENDIENTE`, con 5 y 2 cajas reservadas en el depósito de pedidos. Otra tienda ve 5 cajas menos disponibles, y el cajero de la distribuidora no puede venderlas en el mostrador.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El POS controla el stock **antes** de la transacción, contra `ArticuloStock.Stock` de la sucursal, salvo que el artículo permita stock negativo. Los combos controlan a sus componentes. El descuento real se hace en la transacción con `decrement`. | `api/comprobantes/route.ts:193-247`, `services/comprobantes.ts:240-271` (pasa a `crearVenta()` con la spec 1) |
| E2 | `ArticuloStock` tiene `Stock` y `StockMinimo` por sucursal; no hay nada reservado. | `prisma/schema.prisma` (`ArticuloStock`) |
| E3 | `Persona_Cliente`: `ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte`; con la spec 3, `DiasPlazoPago` y el estado de la cuenta (`estadoCuentaCorriente()`: saldo, vencido y días de atraso). | `prisma/schema.prisma`, `src/lib/cuentaCorriente/estado.ts` |
| E4 | La numeración de comprobantes usa `Contador` por sucursal y tipo. Un pedido no es un comprobante. | `prisma/schema.prisma` (`Contador`) |
| E5 | El carrito del POS vive en el navegador (Zustand). | `src/store/` |
| E6 | Con la spec 7: publicaciones (unidad, mínimo, múltiplo, stock, pedir sin stock) y el catálogo de la tienda por `catalogo.ts`. Con la spec 2: `PerfilProveedor` (descripción y depósito de pedidos). Con la spec 6: vínculos y sucursal de entrega. | specs 2, 6 y 7 |

---

## 3. Alcance

**Incluye:**
- `ArticuloStock.CantidadReservada` y el **disponible** (`Stock − CantidadReservada`) en el catálogo, en el POS y en la pantalla de stock.
- El **carrito por proveedor** de la tienda, con mínimo y múltiplo por artículo, **monto mínimo** del proveedor, condición de pago, sucursal de entrega y notas.
- `PedidoB2B` y `DetallePedidoB2B`, con los estados `EN_REVISION`, `PENDIENTE`, `CANCELADO` y `RECHAZADO`.
- La **reserva mixta** y sus motivos de revisión.
- La **bandeja** y el detalle del pedido en el proveedor: aceptar y rechazar.
- El **pedido `INTERNO`** que carga el proveedor (teléfono, WhatsApp), también para clientes que no usan PuntoX.
- **Mis pedidos** de la tienda, con cancelación, y lo que le debe a cada proveedor.
- La configuración de pedidos en el perfil del proveedor.
- El módulo de permisos `pedidos_b2b`.

**No incluye:**
- **Generar la venta** desde el pedido, el vencimiento de las reservas y "volver a reservar" (spec 9). Los estados `FACTURADO` en adelante los suman las specs 9 y 11.
- La fecha estimada de entrega (spec 10) y las promociones (spec 16).
- Pedidos de tiendas sin vínculo, con el motivo `SIN_VINCULO` (spec 14).
- Pedidos del preventista (spec 19).
- El pedido sugerido según el stock mínimo (posterior).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Reserva | `ArticuloStock.CantidadReservada` en el **depósito de pedidos**. **Disponible = Stock − CantidadReservada.** El stock físico no cambia al reservar. Reservar es una actualización **condicional y atómica** ("sumá la reserva solo si el disponible alcanza"), dentro de la transacción del pedido; si no alcanza, nada se reserva y se informa lo que queda (regla 6 de §8.3 del borrador). Los artículos que no descuentan stock no reservan. | ✅ Aprobada |
| D2 | El POS no vende lo reservado | `PROV-D19`: la venta del POS controla contra el **disponible**, no contra el stock. El buscador del POS muestra el disponible y "(N reservadas)" si hay. Con un artículo que permite stock negativo, la venta sigue pasando, como hoy, pero avisa (Q2). El control queda en una función del núcleo, `disponibleParaVenta()`, que la spec 9 usa para que el pedido que se factura cuente con su propia reserva. | ✅ Aprobada |
| D3 | Carrito | Un carrito **por proveedor**, guardado en el navegador del usuario de la tienda (Q4). Cada cambio se valida en el servidor con `POST /api/marketplace/carrito/validar`, que devuelve precios vigentes, disponible, errores por renglón (mínimo, múltiplo, sin stock), total, monto mínimo y lo que falta, y la **percepción estimada** (Q5). | ✅ Aprobada |
| D4 | Cantidades | En la unidad de venta del proveedor (cajas). Cada renglón respeta el **mínimo** y el **múltiplo** de la publicación. Si el pedido supera el disponible, se rechaza el renglón, salvo que la publicación permita pedir sin stock: en ese caso se reserva lo disponible y el resto queda **sin reserva**, marcado "a reponer". | ✅ Aprobada |
| D5 | Monto mínimo | `PerfilProveedor.MontoMinimoPedido` (0 = sin mínimo), uno solo para todas las tiendas (`PROV-D11`). Se compara con el **total del pedido con IVA y sin percepciones**, recalculado en el servidor con los precios del momento del envío. Si no llega, el pedido **no se envía**, sea cual sea su origen (`PROV-D10`), con el código `MONTO_MINIMO_NO_ALCANZADO`, el mínimo y lo que falta. El pedido guarda el mínimo aplicado. | ✅ Aprobada |
| D6 | Condición de pago | `CTA_CTE` (si el cliente tiene la cuenta corriente activa), `CONTRA_ENTREGA` (si el proveedor la acepta, por defecto sí) o `ANTICIPADO` (si el proveedor la acepta, por defecto no). Lo que acepta el proveedor va en su perfil; lo del cliente, en su ficha (como decidió la spec 6). El pedido guarda la elegida (Q1). | ✅ Aprobada |
| D7 | Cuándo entra en revisión | El pedido de una tienda con vínculo `APROBADO` queda `PENDIENTE` y reserva al enviarse, salvo que se cumpla alguno de estos motivos, que lo dejan `EN_REVISION` sin reserva: `VINCULO_SUSPENDIDO`; `DEUDA_VENCIDA` (días de atraso mayores a `PerfilProveedor.DiasToleranciaDeudaVencida`, por defecto 0, con el cálculo de la spec 3); `SUPERA_CREDITO` (solo en cuenta corriente y si el cliente tiene límite: total mayor a límite − saldo − pedidos en curso a cuenta corriente); `REVISION_MANUAL` (el proveedor activó "Revisar todos los pedidos"). Se guarda el primero según ese orden y un detalle con todos ("Debe $85.000 vencidos hace 12 días"). Con vínculo `BLOQUEADO`, `PENDIENTE`, `RECHAZADO` o `CANCELADO` no se puede pedir. | ✅ Aprobada |
| D8 | Aceptar y rechazar | El proveedor **acepta** un pedido `EN_REVISION`: reserva lo disponible de cada renglón y lo que falta queda sin reserva y marcado (Q6); el pedido pasa a `PENDIENTE`. **Rechaza** un pedido `EN_REVISION` o `PENDIENTE` con motivo, y libera lo reservado. | ✅ Aprobada |
| D9 | Cancelar | La tienda cancela un pedido `EN_REVISION` o `PENDIENTE`, y se libera lo reservado. No puede editar un pedido enviado. | ✅ Aprobada |
| D10 | Pedido interno | El proveedor carga un pedido `INTERNO` para **cualquier cliente suyo**, use o no PuntoX (si está vinculado, la tienda lo ve en "Mis pedidos"). Puede usar cualquier artículo activo por unidad, publicado o no; los publicados respetan su mínimo y múltiplo. Respeta el monto mínimo (D5). Queda `PENDIENTE` y reserva al guardarse; si hay un motivo de D7, la pantalla lo **avisa antes de guardar** y el proveedor decide (Q3). | ✅ Aprobada |
| D11 | Precios y renglones | Cada renglón guarda una **foto** del artículo (código, descripción, código de barras, unidad de venta y unidades por bulto) y el **precio unitario con IVA** de la lista del cliente en el momento del envío. El total nunca se toma del navegador (R2). | ✅ Aprobada |
| D12 | Número | Numeración propia por proveedor (`PED-000123`), con `PerfilProveedor.UltimoNumeroPedido` incrementado en la misma transacción. | ✅ Aprobada |
| D13 | Lo que debe la tienda | En la página del proveedor y en el carrito, la tienda ve su **saldo y lo vencido** con ese proveedor (la cuenta de su cliente en el proveedor, con el cálculo de la spec 3). Es un dato de la propia tienda; no ve nada más de la cuenta del proveedor. | ✅ Aprobada |
| D14 | Avisos y permisos | Avisos con `notificarAdministradores()`: al proveedor, pedido nuevo (en revisión, con el motivo) y pedido cancelado; a la tienda, pedido aceptado (y lo que quedó sin reserva), rechazado (con el motivo) y pedido interno cargado a su nombre. Módulo `pedidos_b2b` (proveedor): `:page`, `:get`, `:set`. La tienda pide y cancela con `marketplace:set`. | ✅ Aprobada |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  EN_REVISION
  PENDIENTE
  CANCELADO
  RECHAZADO
  // FACTURADO: spec 9 · EN_REPARTO, ENTREGADO, ENTREGADO_PARCIAL, NO_ENTREGADO, ANULADO: spec 11
}

enum OrigenPedidoB2B {
  MARKETPLACE
  INTERNO
  PREVENTISTA       // 1.2.0, SPEC-CALLE-002
  // PREVENTISTA: spec 19
}

enum CondicionPagoPedido {
  CTA_CTE
  CONTRA_ENTREGA
  ANTICIPADO
}

enum MotivoRevisionPedido {
  VINCULO_SUSPENDIDO
  DEUDA_VENCIDA
  SUPERA_CREDITO
  REVISION_MANUAL
  // SIN_VINCULO: spec 14
}

model ArticuloStock {
  // ...campos actuales
  /// Comprometido por pedidos B2B pendientes de facturar (SPEC-PROV-005 D1).
  /// Disponible = Stock - CantidadReservada
  CantidadReservada Decimal @default(0) @db.Decimal(18, 2)
}

model PerfilProveedor {
  // ...campos de la spec 2
  MontoMinimoPedido          Decimal @default(0) @db.Decimal(18, 2)
  AceptaContraEntrega        Boolean @default(true)
  AceptaAnticipado           Boolean @default(false)
  DiasToleranciaDeudaVencida Int     @default(0)
  RevisarTodosLosPedidos     Boolean @default(false)
  UltimoNumeroPedido         Int     @default(0)
}

/// Pedido de una tienda a un proveedor (SPEC-PROV-005)
model PedidoB2B {
  Id                  BigInt                @id @default(autoincrement())
  ProveedorTenantId   BigInt
  PersonaClienteId    BigInt                // cliente en el proveedor (siempre)
  TiendaTenantId      BigInt?               // vacío si el cliente no usa PuntoX
  SucursalEntregaId   BigInt?               // sucursal de la tienda
  NumeroPedido        Int
  Origen              OrigenPedidoB2B
  Estado              EstadoPedidoB2B
  DepositoId          BigInt                // donde reserva (y factura, spec 9)
  CondicionPago       CondicionPagoPedido
  Total               Decimal               @db.Decimal(18, 2) // con IVA, sin percepciones
  MontoMinimoAplicado Decimal               @db.Decimal(18, 2)
  NotasTienda         String?               @db.VarChar(500)
  NotasProveedor      String?               @db.VarChar(500)
  MotivoRevision      MotivoRevisionPedido?
  DetalleRevision     String?               @db.VarChar(500)
  MotivoRechazo       String?               @db.VarChar(500)
  FechaReserva        DateTime?
  FechaAceptacion     DateTime?
  UsuarioAceptacionId BigInt?
  UsuarioCreadorId    BigInt                // de la tienda o del proveedor, según el origen
  FechaCreacion       DateTime              @default(now())
  FechaActualizacion  DateTime              @updatedAt

  @@unique([ProveedorTenantId, NumeroPedido])
  @@index([ProveedorTenantId, Estado])
  @@index([TiendaTenantId, Estado])
  @@index([PersonaClienteId])
}

model DetallePedidoB2B {
  Id                        BigInt  @id @default(autoincrement())
  PedidoId                  BigInt
  ArticuloId                BigInt  // del proveedor
  CodigoSnapshot            Int
  DescripcionSnapshot       String  @db.VarChar(250)
  CodigoBarraSnapshot       String  @db.VarChar(100)
  NombreUnidadVentaSnapshot String  @db.VarChar(30)
  UnidadesPorBultoSnapshot  Int
  CantidadPedida            Decimal @db.Decimal(18, 2) // en la unidad de venta
  CantidadReservada         Decimal @default(0) @db.Decimal(18, 2)
  PrecioUnitario            Decimal @db.Decimal(18, 2) // con IVA
  Subtotal                  Decimal @db.Decimal(18, 2)

  @@index([PedidoId])
}
```

Relaciones con `Tenant` (las dos), `Persona_Cliente`, `Sucursal` y `Articulo`. La migración deja `CantidadReservada` en 0: nada cambia hasta el primer pedido.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Tipo | Para qué |
|---|---|---|---|---|
| `/api/marketplace/carrito/validar` | POST | `marketplace:get` | Tienda | `{ proveedorId, renglones: [{ articuloId, cantidad }] }` → precios, disponible, errores, total, mínimo, percepción estimada y lo que debe (D3, D13). No guarda nada. |
| `/api/marketplace/pedidos` | GET · POST | `marketplace:get` / `marketplace:set` | Tienda | Mis pedidos (paginado, `?estado=&proveedorId=`, `?Id=` el detalle). `POST { proveedorId, renglones, condicionPago, sucursalEntregaId, notas }` envía (D4 a D7, D11). |
| `/api/marketplace/pedidos` | PATCH | `marketplace:set` | Tienda | `{ id, accion: CANCELAR }` (D9). |
| `/api/portal-proveedor/pedidos` | GET | `pedidos_b2b:get` | Proveedor | Bandeja paginada (`?estado=&origen=&q=&clienteId=`); `?Id=` el detalle con renglones, reservas y motivo. |
| `/api/portal-proveedor/pedidos` | POST | `pedidos_b2b:set` | Proveedor | Pedido `INTERNO` (D10). `?validar=true` devuelve los avisos sin guardar. |
| `/api/portal-proveedor/pedidos` | PATCH | `pedidos_b2b:set` | Proveedor | `{ id, accion: ACEPTAR \| RECHAZAR, motivo? }` (D8). |
| `/api/portal-proveedor/perfil` (de la spec 2) | — | Administrador | Proveedor | Suma los campos de pedidos de `PerfilProveedor`. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Reserva atómica:** reservar y liberar son actualizaciones condicionales dentro de la transacción que cambia el pedido. La reserva nunca queda desfasada del pedido; `CantidadReservada` nunca baja de 0.
2. **R2 — El servidor calcula:** precios, total, mínimo, motivos de revisión y disponible se calculan en el servidor al enviar; nunca se toman del body.
3. **R3 — Transiciones válidas:** solo las de §3.7 del borrador hasta `PENDIENTE`, `CANCELADO` y `RECHAZADO`; otra responde 409 con el estado actual.
4. **R4 — Cada lado filtra por su tenant:** la tienda ve y cancela solo sus pedidos (`TiendaTenantId = sesión`); el proveedor, solo los suyos (`ProveedorTenantId = sesión`). La tienda solo pide a un proveedor con el que tiene un vínculo que lo permite (D7).
5. **R5 — El crédito se calcula en la transacción:** el saldo, lo vencido y los pedidos en curso se leen dentro de la misma transacción que crea el pedido (regla 8 de §8.3).
6. **R6 — Disponible único:** el catálogo, el carrito, el POS y la pantalla de stock usan la misma definición (D1). El catálogo de la spec 7 pasa a restar lo reservado.
7. **R7 — El POS no vende lo reservado:** `disponibleParaVenta()` en `crearVenta()` (D2).
8. **R8 — Fotos inmutables:** los datos guardados en el renglón no cambian si después cambian el artículo, el precio o la publicación.
9. **R9 — Lo que no participa no cambia:** sin pedidos, el POS, el stock y las ventas se comportan igual que hoy.

### 5.4 Interfaz

**Tienda**
- **Catálogo y página del proveedor (spec 7):** en cada tarjeta, cantidad (de a múltiplo, desde el mínimo) y "Agregar". Un ícono de carrito con el total de renglones.
- **`/compras/marketplace/carrito`**: una sección por proveedor con sus renglones, errores por renglón, total, la **barra hacia el mínimo** ("Te faltan $12.400 para el mínimo de $100.000"), la percepción estimada ("más $3.630 de percepción estimada, se calcula en la factura"), lo que debe y lo vencido; condición de pago, sucursal de entrega y notas; **"Enviar pedido"**, deshabilitado con el motivo mientras no llegue al mínimo o haya errores.
- **`/compras/marketplace/pedidos`** y **`/[id]`**: estado ("En revisión del proveedor", "Pendiente", "Rechazado: …"), renglones con lo reservado y lo que quedó "a reponer", y "Cancelar pedido".

**Proveedor**
- **Menú Proveedor → "Pedidos"**, con un número de pedidos en revisión.
- **`/portal-proveedor/pedidos`**: pestañas En revisión (destacada, con el motivo), Pendientes, Rechazados y Cancelados; filtros por origen y cliente.
- **`/portal-proveedor/pedidos/[id]`**: cliente, tienda y sucursal de entrega, condición de pago, renglones (pedido, reservado, a reponer), motivo y detalle de la revisión; "Aceptar" y "Rechazar". El botón "Generar venta" llega con la spec 9.
- **`/portal-proveedor/pedidos/new`**: elegir cliente y artículos, con los mismos controles que el carrito y los avisos de D7 antes de guardar.
- **Perfil comercial:** sección "Pedidos": monto mínimo, condiciones aceptadas, tolerancia de deuda vencida y "Revisar todos los pedidos".

**Núcleo**
- **POS:** el buscador muestra el disponible y "(N reservadas)"; el mensaje de stock insuficiente habla del disponible.
- **Stock por sucursal:** columna "Reservado" cuando hay algo reservado.

---

## 6. Criterios de aceptación

```gherkin
Feature: Pedidos B2B con reserva

  Scenario: Pedido de un cliente aprobado
    Given "Almacén Don Pepe" con vínculo APROBADO, cuenta corriente sin límite y sin deuda vencida
    When envía un pedido de 5 cajas de Coca-Cola a cuenta corriente
    Then el pedido queda PENDIENTE con número PED-000123
    And se reservan 5 cajas en el depósito de pedidos
    And el proveedor recibe el aviso

  Scenario: Monto mínimo
    Given un mínimo de $100.000
    When el carrito suma $87.600
    Then ve "Te faltan $12.400 para el mínimo de $100.000" y no puede enviar
    And si lo envía igual por la API, recibe MONTO_MINIMO_NO_ALCANZADO con el mínimo y el faltante

  Scenario: El mínimo no cuenta las percepciones
    Given un mínimo de $100.000
    When el carrito suma $99.000 más $3.000 de percepción estimada
    Then el botón "Enviar pedido" sigue deshabilitado

  Scenario: Mínimo y múltiplo
    Given una publicación con mínimo 2 y múltiplo 2
    When pide 3 cajas
    Then el renglón muestra "Se vende de a 2 cajas"

  Scenario: El último stock
    Given quedan 5 cajas disponibles
    When dos tiendas envían a la vez pedidos de 5 cajas
    Then una reserva las 5
    And la otra recibe "Quedan 0 cajas de Coca-Cola" y su pedido no se crea

  Scenario: Pedir sin stock
    Given una publicación que permite pedir sin stock y 3 cajas disponibles
    When pide 5
    Then se reservan 3 y 2 quedan "a reponer"

  Scenario: Deuda vencida
    Given la tolerancia es 0 y el cliente debe $85.000 vencidos hace 12 días
    When envía un pedido
    Then queda EN_REVISION con el motivo DEUDA_VENCIDA y "Debe $85.000 vencidos hace 12 días"
    And no reserva stock

  Scenario: Supera el crédito
    Given límite $500.000, saldo $420.000 y un pedido en curso a cuenta corriente de $50.000
    When envía $60.000 a cuenta corriente
    Then queda EN_REVISION con SUPERA_CREDITO
    And el mismo pedido contra entrega queda PENDIENTE

  Scenario: Vínculo suspendido o bloqueado
    Given el vínculo está SUSPENDIDO
    Then su pedido queda EN_REVISION con VINCULO_SUSPENDIDO
    And con el vínculo BLOQUEADO no puede enviar

  Scenario: Aceptar con menos stock
    Given un pedido EN_REVISION de 10 cajas y 6 disponibles
    When el proveedor lo acepta
    Then pasa a PENDIENTE con 6 reservadas y 4 a reponer
    And la tienda recibe el aviso con lo que quedó sin reserva

  Scenario: Rechazar
    When el proveedor rechaza un pedido PENDIENTE con el motivo "Sin reparto esa semana"
    Then se libera lo reservado y la tienda ve el motivo

  Scenario: Cancelar
    When la tienda cancela un pedido PENDIENTE
    Then se libera lo reservado y el proveedor recibe el aviso

  Scenario: El POS no vende lo reservado
    Given 10 cajas en el depósito de pedidos y 8 reservadas
    When el cajero vende 3 en esa sucursal
    Then la venta se rechaza con "Stock insuficiente para Coca-Cola. Requerido: 3, Disponible: 2"
    And en otra sucursal sin reservas, el control es el de hoy

  Scenario: Pedido interno
    Given un cliente sin PuntoX con deuda vencida
    When el proveedor carga un pedido interno
    Then antes de guardar ve "Debe $85.000 vencidos hace 12 días"
    And al confirmar, el pedido queda PENDIENTE y reserva

  Scenario: La tienda ve el pedido interno
    Given un pedido interno para un cliente vinculado
    Then aparece en "Mis pedidos" de esa tienda

  Scenario: Precios del momento del envío
    Given el precio cambió mientras la tienda armaba el carrito
    When envía
    Then el pedido se guarda con el precio nuevo, y si no llega al mínimo, ve el nuevo faltante

  Scenario: Multi-tenant
    Given otra tienda y otro proveedor con pedidos
    Then ninguno ve ni cancela pedidos que no son suyos

  Scenario: Sin pedidos, nada cambia
    Given un comercio sin pedidos B2B
    Then el POS y el stock funcionan igual que hoy
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/pedidos/revision.test.ts`) | D7: cada motivo, el orden, el detalle, crédito con pedidos en curso, contra entrega sin control de crédito. |
| Unitario (`src/lib/pedidos/carrito.test.ts`) | Mínimo y múltiplo, monto mínimo y faltante, pedir sin stock, total sin percepciones. |
| Unitario (`src/lib/stock/disponible.test.ts`) | Disponible, `disponibleParaVenta()` con y sin pedido propio, stock negativo permitido (D2). |
| Integración (base de prueba) | Reserva condicional con dos pedidos concurrentes por el último stock; liberar en cancelar y rechazar; `CantidadReservada` nunca negativa (R1). |
| API (`marketplace/carrito/validar`, `marketplace/pedidos`, `portal-proveedor/pedidos`) | Cada camino de §6, 409 de R3, multi-tenant (R4), permisos y tipo de comercio. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| API (`comprobantes/route.test.ts`, se amplía) | El POS controla contra el disponible (R7) y, sin reservas, igual que hoy (R9). |
| Componente | Carrito con barra de mínimo y errores; Mis pedidos; bandeja y detalle; pedido interno con avisos; POS con reservadas. |
| E2E | La fase de la etapa 1 llega con la spec 9; esta spec suma el recorrido pedir → reserva → cancelar. Toca el schema y el POS: suite completa al cerrar (fases 7 y 8 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/pedidos src/lib/stock src/lib/ventas src/app/api/marketplace src/app/api/portal-proveedor src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # CantidadReservada, PerfilProveedor y pedidos (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_pedidos_b2b` | §5.1. |
| `src/lib/stock/disponible.ts` (nuevo) | Disponible, reservar y liberar (D1), `disponibleParaVenta()` (D2). |
| `src/lib/pedidos/carrito.ts`, `revision.ts`, `crearPedido.ts`, `numero.ts` (nuevos) | D3 a D12. |
| `src/lib/ventas/crearVenta.ts` | Control contra el disponible (R7). |
| `src/lib/marketplace/catalogo.ts` | Resta lo reservado (R6). |
| `src/lib/validations/pedido.schema.ts` (nuevo) | Zod. |
| `src/app/api/marketplace/carrito/validar`, `.../pedidos`, `src/app/api/portal-proveedor/pedidos` (nuevos) | §5.2. |
| `src/store/useCarritoB2BStore.ts` (nuevo) | Carrito por proveedor en el navegador (D3). |
| `src/app/(dashboard)/compras/marketplace/carrito`, `.../pedidos`, `src/app/(dashboard)/portal-proveedor/pedidos` (lista, `[id]` y `new`) (nuevos) | Pantallas. |
| Buscador del POS, pantalla de stock por sucursal, perfil del proveedor | Disponible, reservadas y configuración. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `pedidos_b2b` y menús. |
| `docs/API.md`, `docs/modules/ventas.md`, `docs/modules/productos.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La reserva condicional se escribe como una sola sentencia atómica (el plan define si es `$executeRaw` o una función de la base). Importes con `Number()` antes de sumar. Los textos en lenguaje simple ("Te faltan $12.400 para el mínimo", "a reponer", "En revisión del proveedor").

---

## 11. Límites

- **Siempre:** la reserva dentro de la transacción del pedido (R1); el test de concurrencia por el último stock; tests de que sin pedidos el POS no cambia (R9); la suite completa de E2E al cerrar.
- **Preguntar antes:** bloquear la venta del POS con stock negativo permitido; dejar enviar un pedido debajo del mínimo; mostrarle a la tienda algo de la cuenta del proveedor que no sea su propio saldo.
- **Nunca:** tomar precios, totales o el disponible del body; reservar fuera de la transacción; dejar `CantidadReservada` negativa o desfasada.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Qué condiciones de pago hay y quién las habilita? | **Cuenta corriente** si el cliente la tiene activa (ficha del cliente, con su límite); **contra entrega** y **anticipado** según lo que acepte el proveedor en su perfil (contra entrega sí y anticipado no, por defecto). No se configuran por tienda: si hace falta, se suma después. |
| Q2 | Con un artículo que **permite stock negativo**, ¿el POS puede vender lo reservado? | **Sí, como hoy, pero con aviso** ("Hay 8 reservadas para pedidos"). El stock negativo es una decisión explícita del comercio de vender sin stock; bloquearlo cambiaría el POS de las tiendas que lo usan. `PROV-D19` vale para todos los demás artículos. |
| Q3 | El pedido **interno** de un cliente con deuda o sin crédito, ¿entra en revisión? | **No**: lo carga el mismo proveedor, así que la pantalla le **avisa antes de guardar** y él decide. Entrar en revisión para aceptarlo él mismo sería un paso de más. |
| Q4 | ¿El carrito se guarda en el navegador o en la base? | **En el navegador**, por usuario y proveedor, como el carrito del POS. Es más simple y alcanza para la etapa 1. Si las tiendas piden seguir el carrito en otro dispositivo, se pasa a la base. |
| Q5 | ¿El carrito muestra la **percepción**? | **Sí, estimada**, con el mismo cálculo de la spec 4 y los datos del proveedor, y aclarando que se calcula en la factura. No suma al mínimo. Así la tienda no se sorprende con el total de la factura. |
| Q6 | Al **aceptar** un pedido en revisión sin stock suficiente, ¿qué pasa? | **Reserva lo disponible** y lo que falta queda "a reponer", visible para los dos. Al facturar (spec 9) el proveedor factura lo que tenga. Es más simple que obligarlo a editar cantidades antes de aceptar. |
