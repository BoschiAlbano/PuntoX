# 📦 Especificación Técnica (SDD): Entregas, hoja de carga y cobro de lo entregado

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-008` |
| **Versión** | `1.2.1` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD; el plan y las tareas se escriben al empezar a implementarla) |
| **Fecha de actualización** | 2026-12-04 |
| **Módulos relacionados** | Portal del proveedor (entregas), Pedidos B2B, Notas de Crédito, Cuenta corriente y cobros, Caja, Bajas de artículos, Impresión, Notificaciones, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 11, etapa 2 · incluye la nota del usuario "Cobro de lo entregado" |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.5, §3.7 (de `FACTURADO` en adelante), §2.6.3 (`/portal-proveedor/entregas`), §8.2 (`Reparto`; `PedidoB2B` y `DetallePedidoB2B`: entrega), §10.1 · `PROV-D24` |
| **Depende de** | [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (pedido facturado), [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) (zona y fecha estimada), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (saldo e imputación; en su versión 1.2.0, con el cobro aplicado a una factura, D9) |
| **Habilita** | Recepción de la tienda (spec 12), retiros de devoluciones (spec 13), reparto desde el teléfono (spec 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D14 confirmadas y Q1 a Q6 resueltas con la propuesta. En Q1 el usuario agrega: si la tienda no paga en la entrega, la factura queda en la cuenta corriente (D8, cualquier condición de pago). La spec 3 sube a 1.2.0 con el cobro aplicado a una factura (su D8). |
| 1.2.0 | 2026-12-04 | Cambio aprobado con la [SPEC-PROV-010](../devoluciones-cambios/spec.md) (su D8): una parada puede ser un pedido **o** un retiro de devolución (`ParadaReparto.PedidoId` opcional y `SolicitudDevolucionId`); "Para entregar" suma la pestaña "Retiros" y la hoja de carga, lo que hay que retirar y lo que sale para los cambios. |
| 1.2.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |

---

## 1. Objetivo

Que el proveedor **organice el reparto** y **cierre cada entrega en el sistema**:

1. Elige los pedidos facturados que salen, por zona y fecha, y arma la **hoja de carga**. La hoja tiene el total por artículo para cargar el vehículo y la lista de paradas, con lo que hay que cobrar en cada una.
2. Al volver, marca cada parada: **entregado**, **entregado parcial** (la diferencia se corrige con una nota de crédito con motivo) o **no entregado**.
3. En el mismo paso **registra el cobro**: cuánto, con qué medio (efectivo, transferencia, cheque) y **a qué factura**, para que esa factura quede **pagada** (nota del usuario, 04/12/2026).

**Para quién:**
- El **proveedor** (administración y depósito), que hoy arma la carga en papel y después actualiza los cobros a mano.
- La **tienda**, que se entera de la entrega (y, en la spec 12, la confirma).

**Éxito:** el lunes, "Distribuidora Norte" filtra la zona "Centro" con entrega el martes y arma la carga N.º 15 con 8 pedidos. Imprime la hoja: 40 cajas de Coca-Cola y 16 de Sprite para cargar, y 8 paradas. "Almacén Don Pepe" es contra entrega, por $124.630.

El martes, al volver, la administración cierra la carga:
- 7 paradas entregadas;
- "Almacén Don Pepe" pagó $124.630 en efectivo, y su factura queda **Pagada**;
- "Kiosco Sur" rechazó 2 cajas rotas: se emite la NC con motivo "Rotura" y las cajas se dan de baja;
- "Maxikiosco Norte" estaba cerrado y vuelve a "Para entregar".

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El **cobro de cuenta corriente** es un comprobante tipo 7 con sus formas de pago (efectivo, tarjeta, transferencia, cheque con `chequeId`). Se registra con `registrarPagoCuentaCorriente()` desde `POST /api/CtaCteCliente`, con caja abierta, y mueve los totales de la caja. **No dice a qué factura se aplica.** | `services/comprobantes.ts:833`, `api/CtaCteCliente/route.ts` |
| E2 | Con la spec 3, el saldo y lo vencido se calculan imputando los cobros y las NC **del comprobante más viejo al más nuevo**. De cada comprobante queda una parte pendiente. | [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) D4 |
| E3 | La **Nota de Crédito** se emite desde una factura, por renglones (`calcularNotaCredito()`), devuelve el stock a la sucursal donde se hace y va a ARCA si corresponde. No tiene motivo. | `api/comprobantes/nota-credito/route.ts`, `src/lib/comprobantes/notaCredito.ts` |
| E4 | **Bajas de artículos** con motivo (`BajaArticulo` y `MotivoBajas`, por comercio): descuentan stock de una sucursal. | `prisma/schema.prisma` |
| E5 | Impresión de comprobantes en ticket y en PDF A4 (SPEC-COMP-002). | `TicketImpresion.tsx`, `src/lib/comprobantes/pdf/` |
| E6 | `/api/cobros` es otra cosa: el cobro en caja de las ventas **diferidas**. | `api/cobros/route.ts` |
| E7 | Con las specs 8 a 10: `PedidoB2B` (`FACTURADO`, condición de pago, sucursal de entrega, `FechaEntregaEstimada`, `ZonaRepartoId`), renglones con `CantidadFacturada` y `AgregadoAlFacturar`, y la venta contra entrega a cuenta corriente sin vencimiento. | specs 8, 9 y 10 |

---

## 3. Alcance

**Incluye:**
- La pantalla **`/portal-proveedor/entregas`**: pedidos para entregar, con filtros por fecha, zona, localidad y cliente.
- **`Reparto`** (hoja de carga) y sus **paradas**; armado, salida y cierre.
- **Impresión** de la hoja en A4 y en ticket.
- Marcar cada parada: entregado, parcial, no entregado; y, con un no entregado definitivo, **anular** el pedido con NC total.
- La **NC por diferencia** con motivo por renglón, y la baja de la mercadería rota o vencida.
- El **cobro al entregar**, aplicado a la factura del pedido, y el **estado de pago** de la factura.
- La **imputación de un cobro a una factura**, como cambio a la spec 3 (D9, Q1).
- "Enviar a entregas" desde una factura del POS (Q5).
- Avisos a la tienda y el módulo de permisos `entregas`.

**No incluye:**
- La confirmación de la tienda (spec 12) y los retiros de devoluciones en la carga (spec 13).
- El repartidor desde el teléfono, los cobros a rendir y la rendición (spec 20).
- Rutas optimizadas y mapas.
- Firma o foto de la entrega (spec 20).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Para entregar | Lista de pedidos `FACTURADO` y `NO_ENTREGADO` del comercio, con fecha estimada, zona, localidad, cliente, bultos, condición de pago y **monto a cobrar**: el saldo pendiente de su factura. Filtros por fecha estimada, zona, localidad y cliente, y selección masiva para armar la carga. | ✅ Confirmada (04/12/2026) |
| D2 | La carga | `Reparto` con número propio por comercio, fecha, depósito, zona (opcional), vehículo, chofer (un empleado o un nombre) y observaciones. Cada pedido es una **parada** (`ParadaReparto`) con su orden y su resultado. Los pedidos pasan a `EN_REPARTO`. Un pedido puede pasar por varias cargas: cada una guarda su parada. Desde 1.2.0, una parada también puede ser un **retiro** de devolución (spec 13). | ✅ Confirmada (04/12/2026) |
| D3 | Estados de la carga | `ARMADO` (se pueden sumar y quitar pedidos y cambiar el orden; quitar devuelve el pedido a "Para entregar") → `EN_CURSO` ("Salió") → `CERRADO`, que se pone solo cuando todas las paradas tienen resultado. | ✅ Confirmada (04/12/2026) |
| D4 | Hoja de carga | **Total por artículo** de todos los pedidos (lo facturado), ordenado por rubro o por ubicación en el depósito. **Paradas** en orden: cliente, dirección y teléfono de la entrega, factura, bultos, condición, **monto a cobrar** si no es anticipado, y notas. Impresión en A4 y en ticket. El orden inicial es por localidad y dirección, y se puede cambiar (Q4). | ✅ Confirmada (04/12/2026) |
| D5 | Entregado | La parada y el pedido pasan a `ENTREGADO` con la fecha y el usuario. Los renglones quedan con `CantidadEntregada = CantidadFacturada`. A la tienda le llega "Tu pedido PED-000123 fue entregado" (la confirmación es de la spec 12). | ✅ Confirmada (04/12/2026) |
| D6 | Entregado parcial | Se carga la cantidad entregada de cada renglón y un **motivo** (`FALTANTE`, `ROTURA`, `VENCIDO`, `RECHAZO`, `ERROR_PEDIDO`, `OTRO`). En el mismo paso se emite la **Nota de Crédito** por la diferencia, con el núcleo de NC de hoy (stock, cuenta corriente y ARCA), y queda asociada al pedido (`PROV-D24`). Con `ROTURA` o `VENCIDO` la mercadería no vuelve a la venta: después de la NC se registra una **baja** con el motivo "Rotura en reparto" o "Vencido en reparto" (Q3). El pedido pasa a `ENTREGADO_PARCIAL`. | ✅ Confirmada (04/12/2026) |
| D7 | No entregado | Motivo (`CERRADO`, `NO_ATENDIO`, `RECHAZO_TOTAL`, `SIN_TIEMPO`, `OTRO`) y detalle. El pedido pasa a `NO_ENTREGADO` y vuelve a "Para entregar" para otra carga. Si no se va a entregar, **"Anular pedido"** emite la NC por el total (la mercadería vuelve al depósito) y el pedido pasa a `ANULADO`. La tienda recibe el aviso en los dos casos. | ✅ Confirmada (04/12/2026) |
| D8 | Cobro al entregar | Al marcar entregado o parcial, el bloque **"Cobro"**: "No cobrado" o el monto (por defecto, el saldo pendiente de la factura) con uno o varios medios: efectivo, transferencia o cheque (con los datos del cheque, como hoy). Se registra con `registrarPagoCuentaCorriente()`: recibo, caja abierta del usuario que lo carga, y **aplicado a la factura del pedido** (D9). Con `ANTICIPADO` no se pide (ya está cobrado). **Si la tienda no paga en la entrega** ("No cobrado" o un pago parcial), lo que falta **queda en su cuenta corriente** y la factura figura "Pendiente" o "Pago parcial": con `CONTRA_ENTREGA`, sin vencimiento (spec 9); con `CTA_CTE`, con el vencimiento de la factura. Se cobra después desde la pantalla de cuentas corrientes, eligiendo la factura. | ✅ Confirmada (04/12/2026) |
| D9 | Cobro aplicado a una factura (cambio a SPEC-CTA-001) | Un cobro de cuenta corriente puede decir **a qué factura se aplica** (`Comprobante_CuentaCorriente.FacturaImputadaId`). El cálculo de la spec 3 aplica **primero** esos cobros a su factura (hasta su saldo) y el resto, como hoy, de lo más viejo a lo más nuevo. La pantalla de cobro de cuentas corrientes de hoy suma un selector opcional "Aplicar a la factura". Sin factura elegida, todo como hoy. Queda escrito en la spec 3, versión 1.2.0 (su D8). | ✅ Confirmada (04/12/2026) |
| D10 | Estado de pago de la factura | De la imputación sale el estado de cada factura: **Pagada**, **Pago parcial** (con lo que falta) o **Pendiente**. Se ve en el pedido (proveedor y tienda), en la parada y en la cuenta corriente del cliente. No se guarda: se calcula (R1 de la spec 3). | ✅ Confirmada (04/12/2026) |
| D11 | Cerrar la carga | La pantalla **"Cerrar carga"** muestra todas las paradas en una tabla, para marcarlas rápido (por defecto "Entregado" y, en contra entrega, "Cobrado en efectivo por el total"), y abajo los **totales por medio** ("Efectivo a rendir: $512.000 · Transferencias: $80.000 · Cheques: 1 por $150.000") y lo no cobrado. Cada fila se confirma por separado: una NC o un cobro que fallan no frenan al resto. | ✅ Confirmada (04/12/2026) |
| D12 | Corregir | Mientras la carga no esté cerrada, el resultado de una parada se puede cambiar si **no generó NC ni cobro**. Si los generó, se corrige con lo de siempre: anular el cobro o hacer una ND. | ✅ Confirmada (04/12/2026) |
| D13 | Ventas del POS | En el detalle de una factura del POS a un cliente, **"Enviar a entregas"** crea un pedido `INTERNO` ya `FACTURADO` con esa factura y sus renglones, para que entre en una carga (Q5). | ✅ Confirmada (04/12/2026) |
| D14 | Permisos y avisos | Módulo `entregas` (proveedor): `:page`, `:get`, `:set`. Emitir la NC y registrar el cobro piden, además, los permisos que hoy piden esas operaciones. Avisos a la tienda (si usa PuntoX): entregado, entregado parcial (con la NC) y no entregado (con el motivo). | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  // ...estados de las specs 8 y 9
  EN_REPARTO
  ENTREGADO
  ENTREGADO_PARCIAL
  NO_ENTREGADO
  ANULADO
}

enum EstadoReparto {
  ARMADO
  EN_CURSO
  CERRADO
}

enum ResultadoParada {
  PENDIENTE
  ENTREGADO
  ENTREGADO_PARCIAL
  NO_ENTREGADO
}

enum MotivoDiferencia {
  FALTANTE
  ROTURA
  VENCIDO
  RECHAZO
  ERROR_PEDIDO
  OTRO
}

enum MotivoNoEntrega {
  CERRADO
  NO_ATENDIO
  RECHAZO_TOTAL
  SIN_TIEMPO
  OTRO
}

/// Hoja de carga (SPEC-PROV-008 D2)
model Reparto {
  Id               BigInt        @id @default(autoincrement())
  TenantId         BigInt
  Numero           Int
  Fecha            DateTime      @db.Date
  DepositoId       BigInt
  ZonaRepartoId    BigInt?
  Vehiculo         String?       @db.VarChar(100)
  ChoferEmpleadoId BigInt?
  ChoferNombre     String?       @db.VarChar(150)
  Observaciones    String?       @db.VarChar(500)
  Estado           EstadoReparto @default(ARMADO)
  FechaSalida      DateTime?
  FechaCierre      DateTime?
  UsuarioCreadorId BigInt
  FechaCreacion    DateTime      @default(now())

  Paradas ParadaReparto[]

  @@unique([TenantId, Numero])
  @@index([TenantId, Estado, Fecha])
}

model ParadaReparto {
  Id                 BigInt           @id @default(autoincrement())
  TenantId           BigInt
  RepartoId          BigInt
  PedidoId           BigInt?          // 1.2.0: opcional
  SolicitudDevolucionId BigInt?       // 1.2.0: retiro (spec 13); exactamente uno de los dos
  Orden              Int
  Resultado          ResultadoParada  @default(PENDIENTE)
  MotivoNoEntrega    MotivoNoEntrega?
  Detalle            String?          @db.VarChar(500)
  NotaCreditoId      BigInt?
  CobroId            BigInt?          // comprobante tipo 7
  FechaResultado     DateTime?
  UsuarioResultadoId BigInt?

  @@unique([RepartoId, PedidoId])
  @@unique([RepartoId, SolicitudDevolucionId])
  @@index([PedidoId])
}

model PedidoB2B {
  // ...campos de las specs 8 a 10
  RepartoId        BigInt?   // carga actual
  FechaEntrega     DateTime?
  UsuarioEntregaId BigInt?
  NotaCreditoId    BigInt?   // la de la anulación
}

model DetallePedidoB2B {
  // ...campos de las specs 8 y 9
  CantidadEntregada Decimal?          @db.Decimal(18, 2)
  MotivoDiferencia  MotivoDiferencia?
}

model PerfilProveedor {
  // ...campos anteriores
  UltimoNumeroCarga Int @default(0)
}

/// Cambio a SPEC-CTA-001 (D9)
model Comprobante_CuentaCorriente {
  // ...campos actuales
  /// Factura a la que se aplica este cobro (opcional)
  FacturaImputadaId BigInt?
}
```

Relaciones con `Tenant`, `Sucursal`, `ZonaReparto`, `Persona_Empleado`, `PedidoB2B` y `Comprobante`. La migración no toca datos: los cobros existentes quedan sin factura imputada y se calculan como hoy.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/entregas` | GET | `entregas:get` | Pedidos para entregar (D1), paginado con filtros. |
| `/api/portal-proveedor/entregas/cargas` | GET · POST · PATCH | `entregas:get` / `entregas:set` | Listado y detalle (`?Id=`, con total por artículo y paradas); `POST { pedidoIds, fecha, zonaRepartoId?, vehiculo?, chofer? }` arma la carga; `PATCH { id, accion: AGREGAR \| QUITAR \| ORDENAR \| SALIR, ... }`. |
| `/api/portal-proveedor/entregas/paradas` | PATCH | `entregas:set` (+ los de NC y cobro) | `{ paradaId, resultado, renglones?: [{ detalleId, cantidadEntregada, motivo }], motivoNoEntrega?, detalle?, cobro?: { monto, formasPago } }`: marca una parada (D5 a D8), en una transacción por parada. `accion: CORREGIR` (D12). |
| `/api/portal-proveedor/pedidos` (spec 8) | PATCH | `pedidos_b2b:set` + `ventas:set` | Suma `accion: ANULAR` (D7). |
| `/api/portal-proveedor/pedidos/desde-factura` | POST | `entregas:set` | `{ comprobanteId }` (D13). |
| `POST /api/CtaCteCliente` (existente) | — | el de hoy | Suma `facturaImputadaId` opcional (D9), validado: factura del mismo cliente y comercio. |
| `/api/portal-proveedor/entregas/cargas/[id]/imprimir` | GET | `entregas:get` | Hoja en A4 o en ticket (`?formato=`). |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Cada parada en su transacción:** resultado, NC, baja, cobro y estado del pedido de una parada se confirman juntos o no se confirma nada; las otras paradas no se afectan.
2. **R2 — Transiciones válidas:** `FACTURADO`/`NO_ENTREGADO` → `EN_REPARTO` → `ENTREGADO` | `ENTREGADO_PARCIAL` | `NO_ENTREGADO`; `NO_ENTREGADO` → `EN_REPARTO` | `ANULADO`. Otra responde 409.
3. **R3 — Diferencia = NC:** en un parcial, la NC acredita exactamente lo facturado menos lo entregado de cada renglón, con los precios de la factura.
4. **R4 — El cobro no supera lo debido:** el monto aplicado a la factura no supera su saldo pendiente; un excedente se rechaza con el saldo ("La factura debe $124.630").
5. **R5 — Imputación estable:** los cobros con factura se aplican primero a ella; el resto, del más viejo al más nuevo. Con ningún cobro con factura, el resultado es idéntico al de la spec 3 (test de caracterización).
6. **R6 — Caja abierta:** un cobro se registra en la caja abierta del usuario (decisión de la spec 1); sin caja, la parada se puede marcar con "No cobrado" y el cobro se carga después.
7. **R7 — Una parada por pedido y carga:** un pedido (o una devolución, desde 1.2.0) no puede estar en dos cargas abiertas.
8. **R8 — Multi-tenant:** cargas, paradas y pedidos del comercio de la sesión; la tienda solo recibe avisos y ve el estado de sus pedidos.

### 5.4 Interfaz

**Proveedor, menú Proveedor → "Entregas"**
- **Para entregar**: tabla con filtros (fecha estimada, zona, localidad, cliente) y selección masiva → **"Armar carga"** (modal: fecha, zona, vehículo, chofer).
- **Cargas**: listado por estado. Detalle con dos pestañas: **Carga** (total por artículo, con orden por rubro o ubicación) y **Paradas** (orden con subir y bajar, quitar, agregar). Botones "Imprimir A4", "Imprimir ticket", "Salió" y "Cerrar carga".
- **Cerrar carga** (D11): una fila por parada con resultado, renglones (si es parcial), motivo y cobro; totales por medio abajo.
- **Detalle del pedido**: la carga, la parada, el resultado, la NC y el **estado de pago** de la factura ("Pagada", "Pago parcial: faltan $24.630", "Pendiente"). "Anular pedido" en `NO_ENTREGADO`.

**Núcleo**
- **Cobro de cuenta corriente** (pantalla de hoy): selector opcional "Aplicar a la factura", con las facturas pendientes del cliente.
- **Cuenta corriente del cliente**: estado de pago de cada factura.
- **Detalle de una factura del POS**: "Enviar a entregas" (solo proveedor).

**Tienda**
- **Mis pedidos**: "Entregado", "Entregado parcial" (con la NC), "No entregado: cerrado", y el estado de pago de la factura.

---

## 6. Criterios de aceptación

```gherkin
Feature: Entregas y cobro de lo entregado

  Scenario: Armar la carga
    Given 8 pedidos FACTURADO de la zona "Centro" con entrega el martes
    When el proveedor los elige y arma la carga N.º 15
    Then los 8 pasan a EN_REPARTO con su parada
    And la hoja suma 40 cajas de Coca-Cola y 16 de Sprite
    And la parada de "Almacén Don Pepe" dice "Contra entrega · Cobrar $124.630"

  Scenario: Entregado y cobrado
    Given la parada de "Almacén Don Pepe", contra entrega por $124.630
    When se marca "Entregado" con cobro en efectivo de $124.630
    Then el pedido queda ENTREGADO
    And se registra el cobro en la caja abierta del usuario, aplicado a esa factura
    And la factura queda "Pagada" aunque el cliente tenga una deuda anterior
    And la tienda recibe "Tu pedido PED-000123 fue entregado"

  Scenario: Pago parcial
    When cobra $100.000 de una factura de $124.630
    Then la factura queda "Pago parcial: faltan $24.630"

  Scenario: Cobro mayor que lo debido
    When intenta cobrar $130.000 de una factura que debe $124.630
    Then se rechaza con "La factura debe $124.630"

  Scenario: Contra entrega no cobrado
    When se marca "Entregado" y "No cobrado"
    Then la deuda sigue en la cuenta corriente, sin vencimiento
    And la factura figura "Pendiente"

  Scenario: Cuenta corriente no cobrada en la entrega
    Given un pedido CTA_CTE con su factura a 15 días
    When se marca "Entregado" y "No cobrado"
    Then la factura sigue en la cuenta corriente con su vencimiento

  Scenario: Cobrar después lo que quedó pendiente
    Given una factura que quedó "Pago parcial: faltan $24.630" en la entrega
    When se registra el cobro en la pantalla de cuentas corrientes aplicado a esa factura
    Then la factura queda "Pagada"

  Scenario: Entregado parcial por rotura
    Given un pedido con 6 cajas de Coca-Cola facturadas
    When se marcan 4 entregadas con motivo ROTURA
    Then se emite una NC por 2 cajas con los precios de la factura
    And las 2 cajas vuelven al stock por la NC y se dan de baja con "Rotura en reparto"
    And el pedido queda ENTREGADO_PARCIAL con el motivo en el renglón

  Scenario: Entregado parcial por faltante
    When se marcan 4 de 6 con motivo FALTANTE
    Then la NC devuelve 2 cajas al stock y no hay baja

  Scenario: No entregado y nueva carga
    When se marca "No entregado" con motivo CERRADO
    Then el pedido vuelve a "Para entregar" como NO_ENTREGADO
    And puede entrar en otra carga, que guarda su propia parada

  Scenario: Anular
    Given un pedido NO_ENTREGADO
    When el proveedor lo anula
    Then se emite la NC por el total y el pedido queda ANULADO

  Scenario: Cierre automático de la carga
    When todas las paradas tienen resultado
    Then la carga queda CERRADA con los totales por medio de pago

  Scenario: Una parada que falla no frena al resto
    Given ARCA rechaza la NC de una parada
    Then esa parada queda sin resultado y con el error, y las demás se confirman

  Scenario: Cobro aplicado a una factura desde la cuenta corriente
    Given un cliente con una factura de octubre y otra de noviembre
    When registra un cobro en la pantalla de cuentas corrientes y elige la de noviembre
    Then la de noviembre queda pagada y la de octubre sigue pendiente

  Scenario: Cobros sin factura, como hoy
    Given cobros sin factura elegida
    Then el saldo, lo vencido y la imputación son los mismos que en la spec 3

  Scenario: Enviar a entregas una factura del POS
    When el proveedor toca "Enviar a entregas" en una factura del POS
    Then aparece un pedido INTERNO FACTURADO en "Para entregar"

  Scenario: Corregir una parada
    Given una parada marcada "No entregado" sin NC ni cobro, en una carga sin cerrar
    Then se puede cambiar a "Entregado"
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/cuentaCorriente/estado.test.ts`, se amplía) | D9 y R5: cobros con factura primero, resto del más viejo al más nuevo, sin factura idéntico a hoy, excedente; estado de pago por factura (D10). |
| Unitario (`src/lib/entregas/*.test.ts`) | Total por artículo, orden de paradas, monto a cobrar, transiciones (R2), cálculo de la diferencia (R3), baja por rotura (D6), cierre automático. |
| Integración | Una parada por transacción (R1): si falla la NC o el cobro, no queda nada de esa parada y las demás siguen. |
| API (`portal-proveedor/entregas/**`, `pedidos` con `ANULAR`, `desde-factura`, `CtaCteCliente` con factura) | Cada camino de §6, permisos (entregas + NC + cobro), multi-tenant, R4, R6, R7. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Para entregar con selección, detalle de la carga, impresión, "Cerrar carga" con totales, selector de factura en el cobro, estado de pago. |
| E2E | La fase 14 suma: armar la carga, marcar entregado con cobro en efectivo y ver la factura "Pagada" en la tienda; y un parcial con NC. Toca la cuenta corriente, la caja y las NC: suite completa al cerrar (fases 5, 7 y 8 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/entregas src/lib/cuentaCorriente src/lib/comprobantes src/app/api/portal-proveedor src/app/api/CtaCteCliente src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # cargas, paradas, entrega en pedidos e imputación de cobros (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_entregas` | §5.1. |
| `src/lib/entregas/carga.ts`, `parada.ts`, `hoja.ts` (nuevos) | D1 a D8, D11 y D12. |
| `src/lib/cuentaCorriente/estado.ts` y `movimientos.ts` (spec 3) | Imputación con factura (D9) y estado de pago (D10). |
| `src/lib/services/comprobantes.ts` (`registrarPagoCuentaCorriente`), `src/app/api/CtaCteCliente/route.ts` | `facturaImputadaId`. |
| NC (`notaCredito.ts` y su ruta) | Emitir la NC desde la parada con su motivo, con el mismo núcleo. |
| `src/app/api/portal-proveedor/entregas/**`, `.../pedidos/desde-factura` (nuevos) | §5.2. |
| `src/app/(dashboard)/portal-proveedor/entregas` (lista, cargas, `[id]`, cerrar) (nuevos) y la impresión | Pantallas. |
| Pantalla de cobro de cuentas corrientes, cuenta corriente del cliente, detalle de factura, "Mis pedidos" | Interfaz del núcleo y de la tienda. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `entregas`. |
| `Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md` | Ya en 1.2.0 con el cobro aplicado a una factura (D8 de esa spec). |
| `docs/API.md`, `docs/modules/clientes.md`, `docs/modules/caja.md`, `docs/modules/ventas.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El cobro y la NC usan el código de siempre (`registrarPagoCuentaCorriente()` y el núcleo de NC); lo propio de la entrega vive en `src/lib/entregas/`. Importes con `Number()`. Textos en lenguaje simple ("Para entregar", "Armar carga", "Cobrar $124.630", "Pagada").

---

## 11. Límites

- **Siempre:** una transacción por parada (R1); el test de que, sin cobros con factura, la imputación es la de la spec 3 (R5); la suite completa de E2E al cerrar.
- **Preguntar antes:** registrar cobros sin caja abierta; cambiar cómo la NC devuelve el stock; borrar o reabrir una carga cerrada.
- **Nunca:** marcar entregado parcial sin NC por la diferencia; aplicar a una factura más que su saldo; aplicar un cobro a una factura de otro cliente o de otro comercio.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas; en Q1 agregó que, si la tienda no paga en la entrega, la factura queda en la cuenta corriente.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | Para que **una factura quede pagada** (tu nota), el cobro tiene que poder aplicarse a esa factura. Hoy, y en la spec 3, un cobro se aplica a lo más viejo. ¿Cambiamos la spec 3? | **Sí**: el cobro puede elegir su factura (opcional). Con factura, se aplica primero a ella; sin factura, todo como hoy, de lo más viejo a lo más nuevo. Lo usa el cobro al entregar y también la pantalla de cobros de cuentas corrientes. La spec 3 sube a 1.2.0. **Si la tienda no paga en la entrega, la factura queda en la cuenta corriente** (D8). |
| Q2 | ¿En qué **caja** entra lo cobrado en el reparto? | En la **caja abierta del usuario que registra la entrega** (por lo general, la administración al volver), como cualquier cobro. "Cerrar carga" muestra cuánto efectivo tiene que entregar el chofer. La caja propia del repartidor llega con la spec 20. |
| Q3 | Lo que vuelve **roto o vencido**, ¿vuelve al stock? | **No**: la NC lo devuelve (es como funciona hoy) y en el mismo paso se registra una **baja** con el motivo "Rotura en reparto" o "Vencido en reparto". El stock queda bien y la pérdida queda registrada. Con faltante o rechazo, la mercadería sí vuelve al depósito. |
| Q4 | ¿El orden de las paradas se puede cambiar? | **Sí**: empieza ordenado por localidad y dirección, y se cambia con subir y bajar antes de imprimir. Ordenar por mapa queda para después. |
| Q5 | Una venta del **mostrador o por teléfono** facturada en el POS, ¿puede salir en el reparto? | **Sí**, con "Enviar a entregas" en el detalle de la factura: crea un pedido interno ya facturado y entra en "Para entregar" como los demás. |
| Q6 | ¿Hace falta registrar **firma o foto** de la entrega? | **No en esta spec**: la carga la marca la administración al volver. La firma o la foto desde el teléfono llegan con el repartidor (spec 20). |
