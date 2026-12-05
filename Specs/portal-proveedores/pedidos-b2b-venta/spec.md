# 🧾 Especificación Técnica (SDD): Generar la venta desde el pedido y vencimiento de reservas

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-006` |
| **Versión** | `1.3.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD) |
| **Fecha de actualización** | 2026-12-05 |
| **Módulos relacionados** | Portal del proveedor, Ventas (POS), Facturación (ARCA), Stock, Cuenta corriente, Comprobantes (link para compartir), Tareas programadas, Notificaciones, E2E |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 9, cierre de la etapa 1 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.4, §3.3 ("Vencimiento de la reserva"), §3.7 (`FACTURADO`), §8.2 (`PedidoB2B`: venta y reserva), §8.3 (reglas 6 y 7), §10.1 · `PROV-D6`, `PROV-D7` (el descuento al facturar), `PROV-N1` |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearVenta()` con `alConfirmar`), [SPEC-FISC-001](../percepciones-venta/spec.md) (tributos en la factura), [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) (pedidos, reserva y `disponibleParaVenta()`), [SPEC-COMP-002](../../link-compartir-comprobante/spec.md) (link de la factura) |
| **Habilita** | Entregas (spec 11), preventa (spec 18) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q5. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario** con dos cambios: al facturar **se pueden agregar artículos** y subir cantidades; lo agregado se suma al pedido como renglón marcado (Q1, D2, D5, R3). La venta **contra entrega** va a cuenta corriente **sin vencimiento**, y si no se paga queda así en la cuenta corriente, sin que la spec 11 le ponga vencimiento (Q2, D3). El resto, como se propuso. |
| 1.2.0 | 2026-12-05 | **Decisión del usuario: la calle no factura**; los pedidos los factura y cobra quien tiene la caja abierta. Se suman D14 (los pedidos pendientes aparecen en Caja › Cobros) y D15 (el pedido que el preventista entregó en el momento, spec 19 1.3.0, se factura con lo entregado y pasa directo a `ENTREGADO`). Cambian D5, las rutas, la interfaz, §6 y §7; Q6 y Q7 para revisar. |
| 1.3.0 | 2026-12-05 | **Aprobada por el usuario** con Q6 y Q7 como se propusieron. Por el V1 de la spec 19 (1.4.0): el pedido entregado en la calle ya tiene su **remito de entrega**, que no movió stock; la factura lo referencia y el stock baja una sola vez, al facturar (D15). |

---

## 1. Objetivo

Que el proveedor **facture un pedido en un clic**: "Generar venta" abre el POS con el cliente, los artículos, las cantidades y los precios del pedido. El proveedor ajusta lo que falte, emite la factura y, en la misma operación, se descuenta el stock real, se libera la reserva y el pedido queda **facturado**. La tienda recibe el aviso con el link a su factura.

Además, que la reserva **no quede para siempre**: vence a los días que configure el proveedor, una tarea diaria la libera y el proveedor puede **volver a reservar**.

Con esta spec se cierra la **etapa 1** (`PROV-D18`): la distribuidora invita a sus clientes, publica, recibe pedidos que reservan stock y los factura en un clic. Suma la **fase E2E** de la etapa.

**Para quién:**
- El **proveedor**, que deja de tipear el pedido en el sistema para facturarlo.
- La **tienda**, que se entera de que su pedido se facturó y ve la factura.

**Éxito:** en la bandeja, el PED-000123 de "Almacén Don Pepe" (5 cajas de Coca-Cola, 2 de Sprite, a cuenta corriente) está pendiente. El vendedor toca "Generar venta". Se abre el POS con todo cargado y la forma de pago a cuenta corriente. Como hay 1 caja menos de Sprite, baja esa cantidad a 1 y emite la Factura A, con la percepción. En la misma operación:
- el stock baja 5 y 1;
- se liberan las 7 cajas reservadas;
- la cuenta del cliente queda con la deuda y su vencimiento;
- el pedido pasa a `FACTURADO`.

Al almacén le llega "Tu pedido PED-000123 fue facturado: 6 de 7 cajas", con el link a la factura.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Con la spec 1, la venta se arma en `crearVenta({ …, sucursalId, datos, alConfirmar? })`: `alConfirmar` corre dentro de la transacción y, si falla, no queda nada; ARCA y el aviso de stock bajo corren después. Las rutas usan la sucursal del header `x-sucursal-id`. | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) D3, D4, R9 |
| E2 | Con **puesto de caja separado** (`Configuracion.PuestoCajaSeparado`), una Factura A, B o C queda **diferida**: sin formas de pago, para cobrarla en la caja. | `api/comprobantes/route.ts:282-311` |
| E3 | El backend **no controla** que el cliente tenga la cuenta corriente activa: el POS solo ofrece cuenta corriente si `ActivarCtaCte` (`VentaFooter.tsx:454`). | `services/comprobantes.ts:308`, `VentaFooter.tsx` |
| E4 | Con la spec 3, la venta a cuenta corriente guarda `FechaVencimientoPago` según el plazo del cliente; sin vencimiento, no vence. | [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) R2 |
| E5 | Si ARCA rechaza una factura, el comprobante queda con la factura electrónica rechazada y se corrige con el `PATCH` de hoy. | `api/comprobantes/route.ts:731` |
| E6 | Tareas programadas en `src/app/api/cron/*` con `CRON_SECRET`; Vercel (plan Hobby) las corre **una vez por día** (`vercel.json`). | `src/app/api/cron/suscripciones/route.ts`, `vercel.json` |
| E7 | SPEC-COMP-002: link público del comprobante (`EnlaceComprobante`) y PDF A4. | `src/app/c/[token]` |
| E8 | E2E: fases 0 a 13 en `e2e/journey/` sobre el comercio de prueba (una tienda). | `docs/TESTING.md` |
| E9 | Con la spec 8: `PedidoB2B` (`EN_REVISION`, `PENDIENTE`, `CANCELADO`, `RECHAZADO`), `FechaReserva`, renglones con `CantidadReservada`, `disponibleParaVenta()` y la bandeja. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) |

---

## 3. Alcance

**Incluye:**
- **"Generar venta"** desde el detalle del pedido: el POS en **modo pedido**.
- La venta con `crearVenta()` y un `alConfirmar` que factura el pedido.
- El estado **`FACTURADO`** y lo que guarda el pedido de su venta.
- La **forma de pago según la condición** del pedido.
- El aviso a la tienda con el link a la factura, y la factura en "Mis pedidos".
- El **vencimiento de la reserva**: configuración, tarea diaria, avisos y "volver a reservar".
- La **fase E2E 14** del portal (etapa 1) y el segundo comercio de prueba (el proveedor).

**No incluye:**
- La fecha estimada de entrega (spec 10).
- Entregas, entrega parcial, no entregado y anular el pedido con NC (spec 11).
- El cobro de lo entregado, incluido el contra entrega (spec 11; nota del usuario en el mapa).
- Facturar **varios pedidos en una factura** (Q3).
- Pedidos del preventista (spec 19).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Dónde se factura | En el detalle de un pedido `PENDIENTE` o `EN_REVISION`, **"Generar venta"** abre `/ventas?pedido={id}`: el POS en **modo pedido**, con el cliente, los renglones del pedido (con sus precios) y la forma de pago de su condición. La **sucursal activa tiene que ser el depósito del pedido**; si no, el POS lo dice ("Este pedido se factura desde Depósito Central. Cambiá de sucursal") y no deja seguir. | ✅ Aprobada |
| D2 | Qué se puede cambiar | Bajar cantidades (hasta 0, que deja el renglón sin facturar), quitar renglones, **subir cantidades** y **agregar artículos** con el buscador del POS (Q1). Lo agregado o lo que supera lo pedido no tiene reserva: se controla contra el disponible, como cualquier venta. Precios y descuentos, con los permisos de siempre del POS; el artículo agregado toma el precio de la lista del cliente. El tipo de comprobante, como en cualquier venta: factura A, B o C según el cliente, o presupuesto o remito. El cliente no se cambia. | ✅ Aprobada |
| D3 | Forma de pago | Se precarga según la condición y se puede cambiar, con aviso: **`CTA_CTE`**: cuenta corriente por el total, con el vencimiento del plazo del cliente (spec 3). **`CONTRA_ENTREGA`**: cuenta corriente **sin vencimiento**, aunque el cliente no tenga la cuenta corriente activa. El cobro se registra al entregar (spec 11); **si no paga, la deuda queda en la cuenta corriente, sin vencimiento** (Q2). **`ANTICIPADO`**: se cobra en la venta con las formas de pago de siempre. | ✅ Aprobada |
| D4 | La venta | `POST /api/comprobantes` recibe `pedidoB2BId`. La ruta valida que el pedido es del comercio de la sesión, que el usuario tiene `pedidos_b2b:set` además de `ventas:set`, el cliente, la sucursal (D1) y los renglones (D2), y llama a `crearVenta()` con el `alConfirmar` de `facturarPedido()`. `crearVenta()` no sabe que viene de un pedido (R7 de la spec 1). | ✅ Aprobada |
| D5 | Qué hace `alConfirmar` | Dentro de la transacción de la venta: pasa el pedido a **`FACTURADO`** (o a `ENTREGADO` si ya se entregó en la calle, D15) solo si está `PENDIENTE` o `EN_REVISION` (actualización condicional; si no, falla y no queda nada: "Este pedido ya fue facturado"); guarda `ComprobanteVentaId`, `FechaFacturacion` y la `CantidadFacturada` de cada renglón; **suma al pedido los artículos agregados** como renglones nuevos (pedido 0, facturado lo vendido, marcados `AgregadoAlFacturar`, con su foto y su precio), para que la tienda vea y reciba lo que se le facturó (spec 12); **libera toda la reserva** del pedido; si estaba en revisión, cuenta como aceptado (`FechaAceptacion`). | ✅ Aprobada |
| D6 | Stock | El control de `crearVenta()` usa `disponibleParaVenta()` **contando la reserva del propio pedido** (spec 8): el pedido no se bloquea con su propia reserva. El descuento real es el de siempre. | ✅ Aprobada |
| D7 | Lo no facturado | Se libera y **el pedido se cierra**: no queda un saldo pendiente para otra factura (Q3). La tienda lo ve en el detalle (pedido, facturado) y en el aviso. | ✅ Aprobada |
| D8 | Venta diferida | Una venta desde un pedido **nunca es diferida**, aunque el comercio use puesto de caja separado (E2): su forma de pago sale de la condición del pedido (Q4). `crearVenta()` suma la opción `permitirDiferido` (por defecto sí, como hoy). | ✅ Aprobada |
| D9 | Tributos y ARCA | Como en cualquier venta: percepciones e impuestos internos de la spec 4, y la autorización en ARCA después de la transacción. Si ARCA la rechaza, el pedido queda `FACTURADO` igual y el comprobante se corrige con el flujo de hoy (E5). | ✅ Aprobada |
| D10 | Lo que ve la tienda | Al facturar se crea el **link público** de la factura (SPEC-COMP-002) y se avisa a la tienda: "Tu pedido PED-000123 fue facturado", con lo facturado frente a lo pedido y el link. En "Mis pedidos", el pedido muestra la factura (número, total y link). Solo si el cliente usa PuntoX. | ✅ Aprobada |
| D11 | Vencimiento de la reserva | `PerfilProveedor.DiasVigenciaReserva` (por defecto 3; 0 = no vence). Al reservar (al enviar, al aceptar o al volver a reservar), el pedido guarda `ReservaVenceEn`: **las 23:59 (hora Argentina) del día** `FechaReserva` + días. Al vencer, se libera la reserva y el pedido **sigue `PENDIENTE`**, con `ReservaVencida` y la leyenda "Reserva vencida". Se puede facturar igual, con el stock que haya, o rechazar (`PROV-N1`). | ✅ Aprobada |
| D12 | Tarea diaria | `/api/cron/reservas-pedidos`, una vez por día a las 6:00 (hora Argentina), con `CRON_SECRET`: libera las reservas vencidas, de forma **idempotente** (solo pedidos con `ReservaVencida = false` y vencimiento cumplido, marcándolos en la misma transacción), y avisa a proveedor y tienda. En la misma corrida avisa al proveedor de las reservas que **vencen ese día**. Como Vercel corre una vez por día, se mide en días, no en horas (Q5). | ✅ Aprobada |
| D13 | Volver a reservar | En un pedido `PENDIENTE` con la reserva vencida, "Volver a reservar" reserva lo disponible de cada renglón (lo que falta queda "a reponer", como al aceptar en la spec 8) y calcula un nuevo vencimiento. | ✅ Aprobada |
| D14 | Facturar desde la caja | **Caja › Cobros** suma **"Pedidos para facturar"**: los pedidos `PENDIENTE` cuyo depósito es la sucursal de la caja, con cliente, origen (Marketplace, interno o preventista), total, condición de pago y las marcas **"Entregado"** y **"Cobró Juan: $24.000 en efectivo"** (spec 19, D9). **"Facturar"** abre el POS en modo pedido (D1) y sigue D2 a D10. Desde la caja alcanza con `ventas:set` y la caja abierta, sin `pedidos_b2b:set` (D4). La bandeja de pedidos sigue igual. Así, lo que toma la calle lo factura y cobra quien tiene la caja abierta (decisión del usuario, 05/12/2026). | ✅ Confirmada (05/12/2026) |
| D15 | Pedido entregado en la calle | Si el pedido tiene `EntregadoEnCalle` (spec 19, D9):<br>• se factura **con las cantidades entregadas**: no se agregan artículos ni se cambian cantidades (excepción a D2);<br>• la forma de pago se precarga con los **cobros anotados** (contado por esos medios) y el resto según la condición (D3); quien factura confirma cuando recibe la plata;<br>• `alConfirmar` pasa el pedido directo a **`ENTREGADO`**, no a `FACTURADO`, así no aparece en "Para entregar" (spec 11);<br>• el pedido ya tiene su **remito de entrega** (spec 19, D14), que no movió stock: el stock baja acá, una sola vez, y el detalle del pedido muestra el remito y la factura juntos. | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoPedidoB2B {
  // ...estados de la spec 8
  FACTURADO
}

model PerfilProveedor {
  // ...campos de las specs 2 y 8
  DiasVigenciaReserva Int @default(3) // 0 = no vence
}

model PedidoB2B {
  // ...campos de la spec 8
  ReservaVenceEn     DateTime?
  ReservaVencida     Boolean   @default(false)
  ComprobanteVentaId BigInt?   @unique
  FechaFacturacion   DateTime?

  @@index([Estado, ReservaVencida, ReservaVenceEn])
}

model DetallePedidoB2B {
  // ...campos de la spec 8
  CantidadFacturada  Decimal @default(0) @db.Decimal(18, 2)
  /// Renglón que no estaba en el pedido y se sumó al facturar (D2, D5)
  AgregadoAlFacturar Boolean @default(false)
}
```

Relación de `PedidoB2B` con `Comprobante`. La migración no toca datos.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `POST /api/comprobantes` (existente) | — | `ventas:set` + `pedidos_b2b:set` si trae `pedidoB2BId` | Recibe `pedidoB2BId` opcional (D4). Sin él, todo igual que hoy. |
| `/api/portal-proveedor/pedidos` (spec 8) | GET · PATCH | `pedidos_b2b:get` / `:set` | El detalle suma la venta y la reserva; `?paraVenta=true` devuelve lo que el POS precarga. `PATCH` suma la acción `VOLVER_A_RESERVAR` (D13). |
| `/api/marketplace/pedidos` (spec 8) | GET | `marketplace:get` | Suma la factura del pedido: número, total, link y cantidades facturadas (D10). |
| `/api/cron/reservas-pedidos` | GET | `CRON_SECRET` | La tarea diaria (D12). Se suma a `vercel.json` a las `0 9 * * *` (6:00 en Argentina). |
| `/api/portal-proveedor/perfil` (spec 2) | — | Administrador | Suma `DiasVigenciaReserva`. |
| `/api/caja/pedidos-para-facturar` | GET | `caja:get` | Pedidos `PENDIENTE` del depósito de la sucursal activa, con las marcas de la calle (D14). |
| `POST /api/comprobantes` (desde la caja) | — | `ventas:set` con la caja abierta | Con `pedidoB2BId`, cuando se factura desde Caja › Cobros (D14). |

Los cambios van a [docs/API.md](../../../docs/API.md). La ruta del cron se suma a `permisos-rutas.test.ts` como pública con secreto, igual que las otras tareas.

### 5.3 Reglas

1. **R1 — Una sola transacción:** la factura, el descuento de stock, la liberación de la reserva y el paso a `FACTURADO` se confirman juntos o no se confirma nada (regla 6 de §8.3).
2. **R2 — Una venta por pedido:** `ComprobanteVentaId` es único y la transición es condicional; dos usuarios que facturan el mismo pedido a la vez generan una sola venta.
3. **R3 — Pedido y venta coinciden:** el cliente de la venta es el del pedido y la sucursal, su depósito. Todo artículo vendido queda en un renglón del pedido (los agregados, marcados), con su `CantidadFacturada` igual a lo vendido; un renglón del pedido que no se vendió queda con 0.
4. **R4 — Reserva en cero al facturar:** después de facturar, el pedido no tiene nada reservado y `CantidadReservada` del depósito bajó exactamente lo que el pedido tenía.
5. **R5 — Vencimiento idempotente:** la tarea no libera dos veces el mismo pedido aunque corra dos veces (regla 7 de §8.3).
6. **R6 — Cada lado lo suyo:** el proveedor factura solo sus pedidos; la tienda ve solo la factura de sus pedidos, por su link público.
7. **R7 — El POS sin pedido no cambia:** una venta sin `pedidoB2BId` se comporta exactamente como hoy, incluida la venta diferida.
8. **R8 — Fechas en hora Argentina:** el vencimiento y la tarea usan `rangoFechas.ts`.

### 5.4 Interfaz

**Proveedor**
- **Detalle del pedido:** botón **"Generar venta"** (en `PENDIENTE` y `EN_REVISION`); en `FACTURADO`, la factura con su link, lo pedido frente a lo facturado y quién facturó. Con la reserva vencida: la leyenda "Reserva vencida el 05/12" y **"Volver a reservar"**.
- **Bandeja:** pestaña "Facturados"; en "Pendientes", la columna "Reserva vence" y un filtro "Por vencer hoy".
- **POS en modo pedido:** franja arriba "Facturando el pedido PED-000123 de Almacén Don Pepe · Cuenta corriente", renglones con "pedido: 2" al lado de la cantidad, los agregados marcados "Agregado", el buscador de artículos de siempre, cliente fijo y "Salir del pedido" (vuelve al detalle sin facturar).
- **Perfil comercial:** "Días de vigencia de la reserva".

**Caja (1.2.0)**
- **Caja › Cobros**, pestaña **"Pedidos para facturar"** (D14): los pedidos del depósito con las marcas "Entregado" y lo cobrado en la calle, y "Facturar". En un pedido entregado, el POS muestra "Entregado por Juan el 05/12: se factura lo entregado" y las cantidades fijas (D15).

**Tienda**
- **Mis pedidos:** estado "Facturado", la factura con su link, lo facturado frente a lo pedido y los artículos agregados por el proveedor; "Reserva vencida" cuando corresponda.

---

## 6. Criterios de aceptación

```gherkin
Feature: Generar la venta desde el pedido

  Scenario: Facturar un pedido
    Given el pedido PED-000123 PENDIENTE de 5 cajas de Coca-Cola y 2 de Sprite, a cuenta corriente, con todo reservado
    When el vendedor toca "Generar venta", baja Sprite a 1 y emite la Factura A
    Then el stock del depósito baja 5 y 1
    And la reserva del pedido queda en 0 y CantidadReservada baja 7
    And el pedido queda FACTURADO con la factura y las cantidades facturadas
    And la cuenta del cliente se debita con el total, con el vencimiento de su plazo
    And la tienda recibe "Tu pedido PED-000123 fue facturado" con el link a la factura

  Scenario: Si la venta falla, nada cambia
    Given un pedido PENDIENTE
    When la venta falla dentro de la transacción
    Then el pedido sigue PENDIENTE con su reserva, y no hay factura ni movimiento de stock

  Scenario: Facturar dos veces
    When dos usuarios generan la venta del mismo pedido a la vez
    Then se crea una sola venta y el otro ve "Este pedido ya fue facturado"

  Scenario: Otra sucursal activa
    Given el depósito del pedido es "Depósito Central" y la sucursal activa es "Local Centro"
    Then el POS muestra "Este pedido se factura desde Depósito Central. Cambiá de sucursal" y no deja facturar

  Scenario: Agregar un artículo al facturar
    Given el pedido de 5 cajas de Coca-Cola, todas reservadas
    When el vendedor agrega 2 cajas de Fanta y sube la Coca-Cola a 6
    Then la venta controla la Fanta y la sexta caja contra el disponible
    And el pedido suma el renglón de Fanta marcado "Agregado", con pedido 0 y facturado 2
    And la Coca-Cola queda con pedido 5 y facturado 6
    And la tienda ve los dos cambios en el aviso y en "Mis pedidos"

  Scenario: El pedido cuenta con su propia reserva
    Given 5 cajas en stock, todas reservadas por este pedido
    When se factura
    Then el control de stock pasa

  Scenario: Contra entrega
    Given un pedido CONTRA_ENTREGA de un cliente sin cuenta corriente activa
    When se factura
    Then la venta va a cuenta corriente sin fecha de vencimiento
    And no suma a la deuda vencida del cliente
    And si no la paga al entregar, sigue en la cuenta corriente sin vencimiento

  Scenario: Anticipado
    Given un pedido ANTICIPADO
    Then el POS pide las formas de pago de siempre y la caja registra el cobro

  Scenario: Puesto de caja separado
    Given el comercio usa puesto de caja separado
    When factura un pedido
    Then la venta no queda diferida
    And una venta del POS sin pedido sigue quedando diferida

  Scenario: Pedido en revisión
    When se genera la venta de un pedido EN_REVISION
    Then queda FACTURADO y cuenta como aceptado

  Scenario: Vence la reserva
    Given vigencia de 3 días y un pedido que reservó el 02/12
    When corre la tarea del 06/12 a las 6:00
    Then se libera la reserva, el pedido sigue PENDIENTE con "Reserva vencida"
    And el proveedor y la tienda reciben el aviso

  Scenario: La tarea corre dos veces
    When la tarea corre dos veces el mismo día
    Then la reserva se libera una sola vez

  Scenario: Aviso del día
    Given una reserva que vence hoy a las 23:59
    When corre la tarea de hoy
    Then el proveedor recibe "1 pedido con la reserva por vencer hoy"

  Scenario: Volver a reservar
    Given un pedido con la reserva vencida y 3 de 5 cajas disponibles
    When el proveedor toca "Volver a reservar"
    Then se reservan 3, 2 quedan a reponer, y hay un nuevo vencimiento

  Scenario: Sin vencimiento
    Given vigencia 0
    Then las reservas no vencen

  Scenario: El POS sin pedido
    When se hace una venta común en el POS
    Then todo funciona igual que hoy

  Scenario: Facturar desde la caja
    Given un pedido PENDIENTE del Depósito Central
    And la cajera tiene la caja abierta en el Depósito Central, con ventas:set y sin pedidos_b2b:set
    Then lo ve en Caja › Cobros, "Pedidos para facturar", y lo factura

  Scenario: Pedido entregado en la calle
    Given un pedido entregado en el momento por Juan, con $24.000 en efectivo anotados
    When la cajera lo factura desde Caja › Cobros
    Then la forma de pago viene en efectivo por $24.000 y las cantidades no se pueden cambiar
    And el pedido queda ENTREGADO y no aparece en "Para entregar"
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/pedidos/facturarPedido.test.ts`) | `alConfirmar`: transición condicional, cantidades facturadas, renglones agregados y cantidades mayores a lo pedido, liberación de la reserva (R4), coincidencia de pedido y venta (R3). |
| Unitario (`src/lib/pedidos/vencimiento.test.ts`) | `ReservaVenceEn` en hora Argentina, vigencia 0, selección de vencidas y por vencer, cambio de mes. |
| Integración (base de prueba) | Una venta por pedido con dos intentos simultáneos (R2); la tarea idempotente (R5); si la venta falla, nada cambia (R1). |
| API (`comprobantes/route.test.ts`, se amplía) | Con `pedidoB2BId`: permisos, pedido de otro comercio, sucursal distinta, cantidades, forma de pago por condición, sin diferido. Sin él, igual que hoy (R7). |
| API (`caja/pedidos-para-facturar`, 1.2.0) | Solo los pedidos del depósito de la caja, de su comercio; permisos; facturar desde la caja sin `pedidos_b2b:set`; un pedido entregado en la calle pasa a `ENTREGADO` con las cantidades fijas (D14, D15). |
| API (`portal-proveedor/pedidos`, `marketplace/pedidos`, `cron/reservas-pedidos`) | Detalle con la venta, "volver a reservar", la factura en la tienda, el secreto del cron. |
| Componente | POS en modo pedido (franja, "pedido: N" al lado de la cantidad, renglones agregados marcados, aviso de sucursal); detalle con la factura y la reserva vencida. |
| **E2E — fase 14 "Portal de proveedores, etapa 1"** (`e2e/journey/13-portal-proveedores.spec.ts`, nuevo) | Con un **segundo comercio de prueba de tipo proveedor**, creado por el superadmin en la fase 0: invitar a un cliente → la tienda de prueba acepta → publicar dos artículos → la tienda arma el carrito, llega al mínimo y envía → la reserva se ve en el POS del proveedor → "Generar venta" con un renglón reducido y un artículo agregado → la tienda ve el pedido facturado y el link. El comprobante es el mismo tipo que usa la fase 8. Toca el POS: corre la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/pedidos src/lib/ventas src/app/api/comprobantes src/app/api/portal-proveedor src/app/api/marketplace src/app/api/cron
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # FACTURADO, vencimiento y venta del pedido (la aplica el líder)
npx playwright test e2e/journey --workers=1   # las 15 fases
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_pedidos_venta` | §5.1. |
| `src/lib/pedidos/facturarPedido.ts` (nuevo) | Validación de la venta del pedido y su `alConfirmar` (D4, D5, D7). |
| `src/lib/pedidos/vencimiento.ts` (nuevo) | Vencimiento, selección y volver a reservar (D11 a D13). |
| `src/lib/ventas/crearVenta.ts` | Opción `permitirDiferido` (D8) y el disponible con la reserva propia (D6). |
| `src/app/api/comprobantes/route.ts` | `pedidoB2BId` (D4). |
| `src/app/api/cron/reservas-pedidos/route.ts` (nuevo), `vercel.json` | D12. |
| POS (`VentasScreen.tsx`, `VentaFooter.tsx`, `VentaGrid.tsx` y su store) | Modo pedido. |
| Detalle y bandeja de pedidos del proveedor, "Mis pedidos" de la tienda, perfil | Interfaz. |
| `e2e/global-setup.ts`, `e2e/journey/13-portal-proveedores.spec.ts`, `e2e/journey/README-fase-14.md` (nuevos o ampliados) | Fase E2E 14. |
| `docs/TESTING.md`, `e2e/journey/README.md`, `docs/API.md`, `docs/modules/ventas.md`, documento del portal | Documentación (las 14 fases pasan a 15). |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Lo propio del pedido vive en `src/lib/pedidos/` y entra a la venta solo por `alConfirmar` y la validación de la ruta (R7 de la spec 1). Textos en lenguaje simple ("Facturando el pedido…", "Reserva vencida", "Volver a reservar").

---

## 11. Límites

- **Siempre:** la factura y el pedido en la misma transacción (R1); el test de dos facturaciones simultáneas; la fase E2E 14 y la suite completa al cerrar; probar que el POS sin pedido no cambia (R7).
- **Preguntar antes:** facturar varios pedidos juntos; cambiar el horario de la tarea o pasarla a varias veces por día.
- **Nunca:** marcar un pedido `FACTURADO` fuera de la transacción de la venta; dejar reserva en un pedido facturado; que la tarea libere dos veces.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | En el POS en modo pedido, ¿se pueden **agregar** artículos que no estaban en el pedido? | **Sí** (decisión del usuario): se pueden agregar artículos y subir cantidades. Lo agregado no tiene reserva y se suma al pedido como renglón marcado, para que la tienda lo vea y lo reciba (D2, D5). |
| Q2 | La venta **contra entrega**, ¿cómo queda hasta que se cobra? | **A cuenta corriente, sin vencimiento**, aunque el cliente no tenga la cuenta corriente activa (decisión del usuario). Si no paga al entregar, **queda en la cuenta corriente** como deuda, sin vencimiento: no aparece como vencida ni bloquea pedidos (D3). |
| Q3 | Si se factura menos de lo pedido, ¿queda el resto pendiente para otra factura? | **No: el pedido se cierra** y lo que no se facturó se libera. Es lo que pasa en el rubro (la tienda vuelve a pedir lo que falte) y evita pedidos a medio facturar. Facturar varios pedidos juntos o partir un pedido en dos facturas queda para después. |
| Q4 | Si el proveedor usa **puesto de caja separado**, ¿la venta del pedido queda diferida para cobrarla en caja? | **No**: la forma de pago ya la define la condición del pedido (cuenta corriente, contra entrega o anticipado). Diferirla obligaría a pasar por la caja una venta que no se cobra ahí. |
| Q5 | La reserva vence "a los N días": ¿se mide en horas o en días? | **En días**: vence a las 23:59 del último día, y la tarea de las 6:00 la libera. Vercel corre las tareas una vez por día en el plan actual, y "vence el jueves" es más claro para todos que "vence en 72 horas". |

### 12.2 Decididas con el usuario (05/12/2026)

Q6 y Q7 se aprobaron como se propusieron.

| # | Pregunta | Decisión |
|---|---|---|
| Q6 | ¿Qué pedidos aparecen en **Caja › Cobros**? | **Todos los pendientes del depósito de esa caja**, del Marketplace, internos o del preventista, porque los factura y cobra quien tiene la caja abierta. La bandeja de pedidos sigue para la administración. |
| Q7 | Un pedido **entregado en la calle**, ¿se puede corregir al facturarlo? | **No**: se factura lo entregado. Si el preventista se equivocó, se corrige con una NC o una venta aparte, como cualquier factura. |
