# 📱 Especificación Técnica (SDD): El preventista en la calle

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-002` |
| **Versión** | `1.4.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD; el plan y las tareas se escriben al empezar a implementarla) |
| **Fecha de actualización** | 2026-12-05 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Cartera y ruta, Pedidos B2B, Ventas (factura desde el pedido), Devoluciones, Comunicados, Cuenta corriente |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 19, etapa 4 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §5.3 (ruta del día, comunicado `VISITA`, pedido previo), §5.4 (visitas), §5.5 (pedidos y ventas en la calle; conectividad, primera fase), §3.9 (devolución desde el preventista), §2.6.5 (`/calle`, `/calle/clientes/[id]`), §8.2 (`Visita`), §9.3 (día de un preventista) · `PROV-D3` (primero online) |
| **Depende de** | [SPEC-CALLE-001](../preventa-cartera/spec.md) (módulo, permisos, cartera y ruta); usa [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) y [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (pedido y factura), [SPEC-PROV-010](../devoluciones-cambios/spec.md) (devoluciones), [SPEC-PROV-012](../seguir-comunicados/spec.md) (comunicado `VISITA`), [SPEC-PROV-013](../promociones-proveedor/spec.md) (promociones) y [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (deuda) |
| **Habilita** | Repartidor y cobros a rendir (spec 20), trabajo sin señal (spec 24) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (factura desde el teléfono con permiso de ventas y caja abierta, sin cobro; devoluciones pendientes salvo permiso; la distancia avisa y no bloquea; solo su cartera; aviso de visita opcional; sin seguimiento de ubicación). Se anota el origen `PREVENTISTA` en las specs 8 (1.2.0) y 13 (1.2.0). |
| 1.2.0 | 2026-12-05 | Por la spec 20 (D2, aprobada): la factura desde el teléfono usa la **caja abierta del depósito** del pedido, la haya abierto quien la haya abierto, con el preventista como usuario del movimiento; sin caja abierta en el depósito no se factura. Cambian D9, R5, el escenario de §6 y Q1. |
| 1.3.0 | 2026-12-05 | **Decisión del usuario: el preventista no factura**, solo toma pedidos. La autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron. D9 pasa a ser **"Entregado en el momento"**: si lleva mercadería, entrega el pedido y anota lo que cobró; la caja lo factura y cobra (spec 9, 1.2.0), y el pedido queda entregado sin pasar por el reparto. Cambian el objetivo, el alcance, D9, el modelo, las rutas, R5, la interfaz, §6, §7 y Q1; se suman Q7, Q8 y V1 para revisar. |
| 1.4.0 | 2026-12-05 | **Aprobada por el usuario** con Q7 y Q8 como se propusieron. **V1 resuelto por el usuario:** la entrega en el momento lleva **remito de entrega**, y después la factura; los dos se mandan **por link** al cliente, y si hace falta el papel se lleva en la misma vuelta, otro día o en la próxima visita. Se suma D14 (remito de entrega) y D15 (papeles para entregar). |

---

## 1. Objetivo

Que el preventista haga su día **desde el teléfono**:
- ve su **ruta**;
- en cada cliente consulta la **ficha** (deuda, último pedido, promociones);
- registra la **visita**;
- **toma el pedido** con las mismas reglas que el Marketplace;
- si el comercio lo permite y lleva la mercadería, la **entrega en el momento** (la factura la emite la caja);
- carga las **devoluciones** que encuentra en la góndola.

La víspera, los clientes que usan PuntoX pueden recibir el aviso "Mañana pasa Juan". Esta primera versión **necesita conexión** (`PROV-D3`); el trabajo sin señal es de la spec 24.

**Para quién:**
- El **preventista**, que hoy anota en un talonario o en el WhatsApp y después lo pasa (o lo pasa otro).
- La **administración**, que recibe los pedidos al instante y ve cómo va la ruta.
- La **tienda** con PuntoX, que ve el pedido en "Mis pedidos" como cualquier otro.

**Éxito:** el lunes, Juan abre `/calle` y ve sus 41 clientes del día.
1. En "Almacén Don Pepe" registra la visita (la ubicación queda guardada). En la ficha ve que debe $85.000, vencidos hace 12 días, y que la yerba está en promoción.
2. Toca "Repetir último pedido", agrega 2 cajas de yerba y envía. Como el cliente está pasado de su crédito, el pedido queda **en revisión** para la administración.
3. En "Kiosco Sur" anota "Sin pedido: tiene stock" y carga 6 yogures vencidos para devolver.
4. Al mediodía, la administración ve en el panel: 18 de 41 visitados, 11 pedidos, $1.120.000.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Con la spec 18:<br>• el módulo de preventa;<br>• los permisos `calle_preventa` y `calle_reparto`;<br>• el perfil "Preventista";<br>• la cartera y `rutaDelDia()`;<br>• el panel con cartera, ventas y deuda. | [SPEC-CALLE-001](../preventa-cartera/spec.md) |
| E2 | Con la spec 8:<br>• el pedido (`OrigenPedidoB2B`: `MARKETPLACE` o `INTERNO`) con reserva atómica;<br>• monto mínimo;<br>• motivos de revisión (crédito, deuda vencida);<br>• el pedido `INTERNO`, que usa cualquier artículo activo por unidad, con aviso antes de guardar. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) D7, D10 |
| E3 | Con la spec 9: la factura desde el pedido con `crearVenta()` y `facturarPedido()`, en la sucursal del depósito del pedido. Con la spec 1, la caja abierta es obligatoria para cualquier venta. | specs 1 y 9 |
| E4 | Con la spec 13: la solicitud de devolución, con origen `TIENDA` o `PROVEEDOR`. | [SPEC-PROV-010](../devoluciones-cambios/spec.md) D1 |
| E5 | Con la spec 15: el tipo de comunicado `VISITA` ya existe, sin uso, y la tarea diaria de comunicados corre a las 8:00. | [SPEC-PROV-012](../seguir-comunicados/spec.md) |
| E6 | El dashboard (`(dashboard)`) está pensado para escritorio, con menú lateral. No hay pantallas móviles propias. El link público de la factura (SPEC-COMP-002) se comparte por WhatsApp. | `src/app/(dashboard)/layout.tsx`, SPEC-COMP-002 |

---

## 3. Alcance

**Incluye:**
- La vista móvil **`/calle`** con su propio diseño (sin menú lateral): ruta del día, búsqueda en la cartera y ficha del cliente.
- **Visitas** (`Visita`): check-in con ubicación, resultado, motivo, notas, foto y "fuera de ruta".
- **Pedido del preventista** (origen `PREVENTISTA`), con "Repetir último pedido".
- **Entregar en el momento** el pedido, con lo que cobró anotado; la factura la emite la caja (spec 9).
- **Devolución desde la calle** (origen `PREVENTISTA`).
- **"Guardar ubicación"** del cliente y "Invitar a PuntoX".
- El **aviso de visita** (comunicado `VISITA`) la víspera, opcional.
- El **pedido previo**: lo que la tienda pidió por el Marketplace desde la última visita.
- Lo que el panel de preventa suma: visitas, no visitados, pedidos tomados.

**No incluye:**
- Cobros, recibos y rendición (spec 20).
- El repartidor en el teléfono (spec 20).
- **Facturar desde el teléfono**: se sacó en 1.3.0; la factura la emite la caja.
- Trabajar sin señal (spec 24).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | La vista `/calle` | Una sección con diseño **para teléfono**: botones grandes, una columna y la barra de abajo con "Ruta", "Clientes" y "Más". Entra quien tenga `calle_preventa` (o `calle_reparto`, spec 20) con el módulo activo. La **sucursal activa es el depósito de pedidos** del proveedor, sin elegirla. Un usuario solo de calle entra directo a `/calle` al iniciar sesión. | ✅ Confirmada (05/12/2026) |
| D2 | Ruta del día | `rutaDelDia()` (spec 18) del preventista para hoy. Cada cliente aparece con:<br>• su estado: **por visitar**, **con pedido**, **sin pedido**, **cerrado** o **no atendió**;<br>• la marca **"Pedido previo"** si la tienda pidió por el Marketplace desde la última visita;<br>• "Deuda vencida" si la tiene.<br>Arriba, el avance: "18 de 41". "Fuera de ruta" busca en **toda su cartera**. | ✅ Confirmada (05/12/2026) |
| D3 | Solo su cartera | El preventista ve y opera **solo los clientes de su cartera** (spec 18, D12). Un cliente de otro preventista o sin cartera no aparece y sus rutas responden 404 (Q4). | ✅ Confirmada (05/12/2026) |
| D4 | Ficha del cliente | Muestra:<br>• **datos:** nombre, dirección (con "Abrir en Google Maps"), teléfono (con "Llamar" y "WhatsApp"), horario y observaciones;<br>• **cuenta:** saldo, **vencido** y días de atraso, **crédito disponible** (límite − saldo) y condiciones de pago;<br>• **historial:** último pedido con su estado, las últimas 5 visitas y los pedidos previos;<br>• **promociones vigentes** para ese cliente.<br>Acciones: **Registrar visita**, **Tomar pedido**, **Devolución**, **Guardar ubicación** e **Invitar a PuntoX** (si no usa PuntoX). | ✅ Confirmada (05/12/2026) |
| D5 | La visita | `Visita` con:<br>• fecha y hora;<br>• **ubicación del teléfono** (si el preventista da permiso) y su **distancia** a la del cliente;<br>• **resultado**: `CON_PEDIDO`, `SIN_PEDIDO` (motivo: `TIENE_STOCK`, `SIN_DINERO`, `COMPRA_A_OTRO`, `PRECIO`, `OTRO`), `CERRADO` o `NO_ATENDIO`;<br>• notas y una foto opcional (bucket privado, como en la spec 13);<br>• "fuera de ruta".<br>Una visita por cliente, preventista y día: registrar de nuevo la actualiza. Enviar un pedido en la ficha la crea o la pasa a `CON_PEDIDO` sola. | ✅ Confirmada (05/12/2026) |
| D6 | Lejos del cliente | Si el cliente tiene ubicación y el teléfono está a **más de 300 m**, se avisa ("Estás a 1,2 km de Almacén Don Pepe") pero **no se bloquea**; la distancia queda guardada y el panel la muestra. Sin permiso de ubicación, la visita se guarda "sin ubicación" (Q3). | ✅ Confirmada (05/12/2026) |
| D7 | El pedido | Origen nuevo **`PREVENTISTA`**, con el **preventista** que lo tomó. Se arma como el pedido `INTERNO` (spec 8):<br>• artículos activos por unidad, publicados o no (los publicados respetan mínimo y múltiplo);<br>• la **lista del cliente** y las **promociones** (spec 16);<br>• **disponible** de cada artículo;<br>• **monto mínimo** (sin llegar, no se envía);<br>• condición de pago entre las habilitadas para el cliente.<br>Diferencia con el `INTERNO`: el preventista **no decide la revisión**. Si hay un motivo (crédito, deuda vencida), el pedido queda **`EN_REVISION`** y decide la administración. La tienda con PuntoX recibe el aviso. | ✅ Confirmada (05/12/2026) |
| D8 | Repetir último pedido | Copia los artículos y cantidades del último pedido facturado del cliente, con los **precios de hoy**. Los artículos inactivos o sin stock se marcan para revisar. El borrador del pedido se guarda en el teléfono (como el carrito, spec 8) para no perderlo si se corta la señal. | ✅ Confirmada (05/12/2026) |
| D9 | Entregar en el momento | Con **"Los preventistas pueden entregar en el momento"** prendido (`PerfilProveedor.EntregaEnCalle`, apagado por defecto), en un pedido `PENDIENTE` de su cartera el preventista que lleva la mercadería toca **"Entregado en el momento"**:<br>• confirma las cantidades entregadas (puede bajarlas antes; lo que baja libera la reserva);<br>• **anota lo que cobró**, si cobró: medio y monto (efectivo, transferencia o cheque con sus datos). Es una **anotación**, no un recibo;<br>• manda por WhatsApp el **link del remito** (D14).<br>**No factura** (decisión del usuario, 05/12/2026): el pedido queda **para facturar en la caja** (spec 9, 1.2.0) con la marca "Entregado", y al facturarlo pasa directo a `ENTREGADO`, sin quedar pendiente de entrega. Hasta entonces la reserva sigue, y el stock baja al facturar. Un pedido `EN_REVISION` no se puede entregar (Q7, Q8). Al entregar se emite el **remito de entrega** (D14). | ✅ Confirmada (05/12/2026) |
| D10 | Devolución desde la calle | Origen nuevo **`PREVENTISTA`** en la solicitud (spec 13). Se carga en la ficha, con los artículos que se le facturaron, la cantidad, el motivo y la foto. Nace **`PENDIENTE`** para que la administración la apruebe; si el preventista tiene `devoluciones:set`, nace **`APROBADA`** (Q2). | ✅ Confirmada (05/12/2026) |
| D11 | Aviso de visita | `PerfilProveedor.AvisarVisita` (apagado por defecto). Con él prendido, la tarea de comunicados de las 8:00 (spec 15) manda a los clientes con PuntoX que están en la **ruta de mañana** un comunicado `VISITA`: "Mañana pasa Juan de Distribuidora Norte. Si querés, dejá tu pedido armado", con link al catálogo. Es automático: no cuenta para el límite. Se puede silenciar como cualquier tipo (Q5). | ✅ Confirmada (05/12/2026) |
| D12 | Pedido previo | Un pedido del Marketplace del cliente, enviado desde la última visita y sin facturar, aparece en la ruta y en la ficha. El preventista puede **"Agregar a este pedido"**: suma artículos o cantidades antes de que se facture, con las mismas reglas de reserva. | ✅ Confirmada (05/12/2026) |
| D13 | Panel | El panel de la spec 18 suma, por preventista y día:<br>• visitados sobre previstos;<br>• visitas por resultado y motivo;<br>• pedidos tomados y su monto;<br>• **no visitados** (en ruta y sin visita al terminar el día);<br>• clientes **sin pedido en las últimas 3 visitas**;<br>• visitas lejos del cliente (D6). | ✅ Confirmada (05/12/2026) |
| D14 | Remito de entrega | Decisión del usuario (V1): "Entregado en el momento" emite en la misma transacción un **Remito** (el comprobante tipo 5 que ya existe, con su numeración) del cliente, con lo entregado y a los precios del pedido, en el depósito del pedido:<br>• **sin caja** y **sin mover stock**, aunque el comercio tenga "El remito descuenta stock": el stock baja una sola vez, al facturar (spec 9);<br>• el pedido guarda el remito (`RemitoComprobanteId`);<br>• **"Compartir remito"** por WhatsApp con el link público (SPEC-COMP-002), que lo muestra con "Documento no válido como factura".<br>Cuando la caja factura el pedido, el preventista recibe el aviso "La factura del pedido N.º 123 está lista" y la comparte desde la ficha con **"Compartir factura"**. | ✅ Confirmada (05/12/2026) |
| D15 | Papeles para entregar | Al entregar, **"El cliente quiere los papeles impresos"** (apagado por defecto) marca el pedido. Hasta que se entreguen, la ficha del cliente muestra **"Llevar en papel: remito N.º 45 y factura A 0003-00001234"** (la factura, cuando exista), con el PDF A4 para imprimir. Se llevan en la misma vuelta, otro día o en la próxima visita, y el preventista toca **"Papeles entregados"**. El panel muestra los papeles pendientes por preventista. | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum OrigenPedidoB2B {
  MARKETPLACE
  INTERNO
  PREVENTISTA       // SPEC-CALLE-002
}

enum OrigenDevolucion {
  TIENDA
  PROVEEDOR
  PREVENTISTA       // SPEC-CALLE-002
}

enum ResultadoVisita {
  CON_PEDIDO
  SIN_PEDIDO
  CERRADO
  NO_ATENDIO
}

enum MotivoSinPedido {
  TIENE_STOCK
  SIN_DINERO
  COMPRA_A_OTRO
  PRECIO
  OTRO
}

/// SPEC-CALLE-002 D5
model Visita {
  Id                   BigInt           @id @default(autoincrement())
  TenantId             BigInt
  PersonaClienteId     BigInt
  PreventistaUsuarioId BigInt
  Fecha                DateTime         @db.Date   // día en hora Argentina
  FechaHora            DateTime         @default(now())
  Latitud              Decimal?         @db.Decimal(9, 6)
  Longitud             Decimal?         @db.Decimal(9, 6)
  DistanciaMetros      Int?
  Resultado            ResultadoVisita
  MotivoSinPedido      MotivoSinPedido?
  Notas                String?          @db.VarChar(500)
  FotoPath             String?          @db.VarChar(300)
  FueraDeRuta          Boolean          @default(false)
  PedidoId             BigInt?

  @@unique([TenantId, PersonaClienteId, PreventistaUsuarioId, Fecha])
  @@index([TenantId, PreventistaUsuarioId, Fecha])
}

model PedidoB2B {
  // ...campos anteriores
  PreventistaUsuarioId  BigInt?   // con origen PREVENTISTA
  EntregadoEnCalle      Boolean   @default(false)   // D9 (1.3.0)
  FechaEntregaCalle     DateTime?
  EntregadoPorUsuarioId BigInt?
  RemitoComprobanteId   BigInt?   // remito de entrega (D14)
  PapelesPendientes     Boolean   @default(false)   // D15
  FechaPapelesEntregados DateTime?
}

/// Lo que el preventista anotó que cobró al entregar (D9): una anotación, no un recibo
model CobroAnotadoPedido {
  Id          BigInt  @id @default(autoincrement())
  TenantId    BigInt
  PedidoId    BigInt
  Medio       String  @db.VarChar(20)   // EFECTIVO | TRANSFERENCIA | CHEQUE
  Monto       Decimal @db.Decimal(18, 2)
  DatosCheque Json?                      // banco, número y fecha de pago
}

model SolicitudDevolucion {
  // ...campos de la spec 13
  PreventistaUsuarioId BigInt?
}

model PerfilProveedor {
  // ...campos anteriores
  AvisarVisita   Boolean @default(false)
  EntregaEnCalle Boolean @default(false)   // D9 (1.3.0)
}
```

### 5.2 Rutas

Todas bajo `/api/calle/*`, con `calle_preventa` y el módulo activo. Cada una filtra por **la cartera del usuario** (R1).

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/ruta` | GET | `calle_preventa:get` | Ruta de hoy con estados, pedidos previos y avance (D2). |
| `/api/calle/clientes` | GET | `calle_preventa:get` | Buscar en su cartera (fuera de ruta). |
| `/api/calle/clientes/[id]` | GET | `calle_preventa:get` | Ficha (D4). |
| `/api/calle/clientes/[id]/ubicacion` | PUT | `calle_preventa:set` | Guardar ubicación (spec 18, D9). |
| `/api/calle/visitas` | POST | `calle_preventa:set` | Registrar o actualizar la visita del día (D5, D6), con la foto comprimida. |
| `/api/calle/pedidos` | POST | `calle_preventa:set` | Pedido `PREVENTISTA` (D7) con el núcleo de pedidos de la spec 8; `?validar=true` devuelve precios, disponible, mínimo y motivos sin guardar. |
| `/api/calle/pedidos/[id]` | GET · PATCH | `calle_preventa:get` / `:set` | Ver; `accion: AGREGAR` sobre un pedido previo (D12). |
| `/api/calle/pedidos/[id]` (`accion: ENTREGAR`) | PATCH | `calle_preventa:set` | D9 y D14: cantidades entregadas, cobros anotados y papeles; emite el remito. |
| `/api/calle/pedidos/[id]` (`accion: PAPELES_ENTREGADOS`) | PATCH | `calle_preventa:set` | D15. |
| `/api/calle/devoluciones` | POST | `calle_preventa:set` | D10, con el núcleo de la spec 13. |
| `/api/portal-proveedor/preventa/panel` (spec 18) | GET | `preventa:get` | Suma D13. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Solo su cartera:** toda ruta de `/api/calle/*` verifica que el cliente esté en la cartera del usuario (`PreventistaUsuarioId = usuario`); si no, 404. La administración usa sus propias pantallas.
2. **R2 — Las mismas reglas que el Marketplace:** el pedido del preventista usa el mismo código de precios, promociones, mínimo, disponible y reserva que la spec 8; nunca toma precios del body.
3. **R3 — Revisión sin atajos:** con un motivo de revisión, el pedido queda `EN_REVISION`; el preventista no lo puede aceptar.
4. **R4 — Una visita por día:** `@@unique` por cliente, preventista y día (hora Argentina).
5. **R5 — La calle no factura:** el pedido entregado en el momento se factura en la caja (spec 9), con las cantidades entregadas; los cobros anotados no son recibos (1.3.0).
6. **R6 — Ubicación opcional:** no tener ubicación nunca impide registrar una visita o un pedido.
7. **R7 — Módulo activo:** con el módulo apagado, `/calle` y `/api/calle/*` responden 403 (spec 18, R1).
8. **R8 — Online:** sin conexión, la pantalla lo dice y no envía; el borrador del pedido queda guardado en el teléfono (D8).

### 5.4 Interfaz

**`/calle` (teléfono)**
- **Ruta**: el avance arriba, la lista de clientes con su estado y marcas, y "Fuera de ruta".
- **Ficha** (`/calle/clientes/[id]`): datos con Llamar, WhatsApp y Maps; la tarjeta de cuenta (saldo, vencido en rojo, crédito disponible); el último pedido, las visitas y las promociones; los botones de D4.
- **Registrar visita**: resultado con botones grandes, motivo si es "sin pedido", notas y foto.
- **Pedido** (`/calle/clientes/[id]/pedido`):
  - buscador con código de barras (cámara, si el teléfono lo permite) y "Repetir último pedido";
  - renglones con precio, promoción y disponible;
  - abajo, total, mínimo y lo que falta;
  - condición de pago y "Enviar";
  - si queda en revisión, el aviso "Queda en revisión: supera el crédito".
- **Pedido enviado**: estado, **"Entregado en el momento"** (D9), "Compartir remito" (D14) y, cuando la caja lo facturó, "Compartir factura".
- **Ficha**: "Llevar en papel" con los PDF y "Papeles entregados" (D15).
- **Devolución**: artículos facturados, cantidad, motivo y foto.

**Oficina**
- Panel de preventa con lo de D13.
- En **Pedidos** (spec 8), el origen "Preventista: Juan" y el filtro por preventista.
- En **Caja › Cobros** (spec 9), los pedidos entregados en la calle, con lo que el preventista anotó que cobró.
- En el perfil, "Los preventistas pueden entregar en el momento".
- En **Devoluciones** (spec 13), el origen "Preventista".
- En el perfil, "Avisar a los clientes la víspera de la visita".

---

## 6. Criterios de aceptación

```gherkin
Feature: El preventista en la calle

  Scenario: Ruta del día
    Given Juan con 41 clientes para visitar el lunes 07/12
    When abre /calle ese día
    Then ve los 41 en orden, con "0 de 41"

  Scenario: Registrar una visita con ubicación
    Given "Almacén Don Pepe" con ubicación guardada
    When Juan registra la visita a 40 m
    Then la visita queda con la ubicación, la distancia y la hora

  Scenario: Visita lejos del cliente
    When Juan registra la visita a 1,2 km
    Then ve "Estás a 1,2 km de Almacén Don Pepe"
    And la visita se guarda igual con la distancia

  Scenario: Sin pedido
    When registra "Sin pedido" con motivo TIENE_STOCK
    Then el cliente queda "sin pedido" en la ruta

  Scenario: Pedido dentro de sus condiciones
    Given un cliente sin deuda vencida y con crédito disponible
    When Juan envía un pedido de $150.000
    Then el pedido queda PENDIENTE con origen PREVENTISTA y reserva el stock
    And la visita pasa a CON_PEDIDO

  Scenario: Pedido en revisión
    Given un cliente pasado de su crédito
    When Juan envía un pedido
    Then queda EN_REVISION con el motivo y Juan no lo puede aceptar

  Scenario: Repetir último pedido
    When Juan toca "Repetir último pedido"
    Then se cargan los artículos del último pedido facturado con los precios de hoy
    And los que no tienen stock aparecen marcados

  Scenario: Cliente de otro preventista
    When Juan pide la ficha de un cliente de la cartera de Ana
    Then responde 404

  Scenario: Entregar en el momento
    Given "Los preventistas pueden entregar en el momento" prendido
    And un pedido PENDIENTE de Juan por 12 gaseosas
    When Juan lo marca "Entregado en el momento" y anota $24.000 en efectivo
    Then se emite el remito de entrega sin mover stock y Juan puede compartir su link
    And el pedido aparece en Caja › Cobros como entregado, con el cobro anotado
    When la cajera lo factura de contado al recibir la plata
    Then el pedido queda ENTREGADO y no aparece en "Para entregar"

  Scenario: Entregar sin el permiso del comercio
    Given "Los preventistas pueden entregar en el momento" apagado
    Then Juan no ve "Entregado en el momento" y la ruta responde 403

  Scenario: Pedido en revisión
    Given un pedido EN_REVISION
    Then Juan no lo puede marcar "Entregado en el momento"

  Scenario: Papeles impresos en la próxima visita
    Given Juan entregó en el momento y marcó "El cliente quiere los papeles impresos"
    And la caja ya facturó el pedido
    When Juan abre la ficha en la próxima visita
    Then ve "Llevar en papel" con el remito y la factura
    When toca "Papeles entregados"
    Then el pedido deja de tener papeles pendientes

  Scenario: Devolución desde la calle
    When Juan carga 6 yogures vencidos para devolver
    Then se crea una solicitud PENDIENTE con origen PREVENTISTA

  Scenario: Aviso de visita
    Given el aviso de visita prendido y "Kiosco Central" con PuntoX en la ruta de Juan del martes
    When el lunes a las 8:00 corre la tarea de comunicados
    Then "Kiosco Central" recibe "Mañana pasa Juan de Distribuidora Norte"

  Scenario: Pedido previo
    Given "Kiosco Central" envió un pedido por el Marketplace el domingo
    When Juan abre la ruta el lunes
    Then el cliente aparece con "Pedido previo"
    And Juan puede agregarle artículos antes de que se facture

  Scenario: Sin señal
    Given Juan está armando un pedido y se corta la conexión
    Then la pantalla dice "Sin conexión: no se puede enviar" y el pedido queda guardado en el teléfono
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/*.test.ts`) | Estados de la ruta (D2), distancia (D6, fórmula de Haversine), repetir último pedido (D8), pedido previo (D12), panel (D13). |
| API (`calle/**`) | Cada camino de §6; R1 con dos preventistas; R3; R4; R7; permisos (`calle_preventa`) y "Entregado en el momento". El pedido usa el núcleo de la spec 8: los tests de precios y reserva de esa spec siguen pasando. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Ruta, ficha, registrar visita, pedido (repetir, promo, mínimo, revisión), devolución, con tamaño de teléfono. |
| E2E | La fase de preventa (spec 18) suma, con un viewport de teléfono: el preventista ve la ruta, registra una visita, envía un pedido y la administración lo ve; marca otro "Entregado en el momento" y la caja lo factura. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/lib/preventa src/lib/marketplace src/app/api/calle src/app/api/portal-proveedor
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # visitas y orígenes PREVENTISTA (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_calle_preventista` | §5.1, con el bucket privado para fotos de visitas. |
| `src/lib/calle/` (nuevo): `ruta.ts`, `ficha.ts`, `visita.ts`, `pedido.ts` | D2 a D8, D12. |
| `src/lib/marketplace/pedido.ts` (spec 8), `src/lib/devoluciones/solicitud.ts` (spec 13), `src/lib/comunicados/automaticos.ts` (spec 15) | Origen `PREVENTISTA` y aviso de visita. |
| `src/app/api/calle/**` (nuevo) | §5.2. |
| `src/app/calle/` (nuevo, con su propio `layout.tsx` móvil): `page.tsx`, `clientes/[id]`, `clientes/[id]/pedido`, `clientes/[id]/devolucion` | Pantallas. |
| `src/middleware.ts` o el inicio de sesión | Usuario solo de calle → `/calle` (D1). |
| `src/lib/preventa/panel.ts` (spec 18) | D13. |
| `docs/API.md`, `docs/modules/` (preventa), documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las pantallas de `/calle` usan HeroUI con tamaños para el dedo (mínimo 44 px) y la paleta de [DESIGN.md](../../../DESIGN.md). El pedido y la factura usan el núcleo; lo propio de la calle vive en `src/lib/calle/`. Textos en lenguaje simple ("Por visitar", "Sin pedido: tiene stock", "Repetir último pedido", "Queda en revisión").

---

## 11. Límites

- **Siempre:** filtrar por cartera en cada ruta (R1); usar el núcleo de pedidos y ventas (R2, R5); probar con viewport de teléfono; la suite completa de E2E al cerrar.
- **Preguntar antes:** dejar que el preventista acepte pedidos en revisión; cobrar desde esta spec; bloquear visitas por distancia; guardar la ubicación del preventista fuera de las visitas.
- **Nunca:** mostrar clientes fuera de su cartera; tomar precios del teléfono; seguir la ubicación del preventista durante el día.

---

## 12. Preguntas resueltas (05/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿El preventista puede **facturar** desde el teléfono? | **No** (decisión del usuario, 05/12/2026, 1.3.0): solo toma pedidos y, si lleva la mercadería, los entrega en el momento; la factura la emite la caja. Antes (1.1.0 y 1.2.0) podía facturar con permiso de ventas. |
| Q2 | Una **devolución** que carga el preventista, ¿necesita aprobación? | **Sí**, nace pendiente para la administración. Si el preventista tiene permiso de devoluciones, nace aprobada y entra directo en el próximo reparto. |
| Q3 | Si registra la visita **lejos del cliente**, ¿se bloquea? | **No**: se avisa y se guarda la distancia, para verla en el panel. Bloquear trae problemas con el GPS de los teléfonos y con clientes mal ubicados. |
| Q4 | ¿Puede tomar pedidos de clientes **fuera de su cartera**? | **No**: si hace falta, la administración pasa el cliente a su cartera. Así cada uno ve solo lo suyo. |
| Q5 | ¿Mandamos el **aviso de visita** la víspera? | **Opcional, apagado por defecto**: a las 8:00 del día anterior, a los clientes con PuntoX que están en la ruta de mañana. El cliente lo puede silenciar. |
| Q6 | ¿Se **sigue la ubicación** del preventista durante el día? | **No**: solo se guarda la ubicación en cada visita. Seguirlo todo el día es invasivo y gasta batería. |

### 12.1 Resueltas en 1.3.0 y 1.4.0 (05/12/2026)

El usuario aprobó Q7 y Q8 como se propusieron.

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿Quién decide si el preventista puede **entregar en el momento**? | El comercio, con **"Los preventistas pueden entregar en el momento"**, apagado por defecto. Un pedido en revisión no se entrega: primero lo aprueba la administración. |
| Q8 | Lo que el preventista cobra al entregar, ¿es un recibo? | **No, es una anotación** en el pedido. Al volver entrega la plata, y la caja factura de contado con esos medios ya cargados. Si no cobró, la caja factura según la condición del pedido. El panel muestra "entregados sin facturar" y "cobrado sin facturar" por preventista. |

### 12.2 Validación fiscal

| # | Pregunta | Decisión |
|---|---|---|
| V1 | Entregar la mercadería sin factura y facturarla en la caja el mismo día, al volver: ¿alcanza con el detalle de lo entregado o hace falta un **remito**? (ARCA pide comprobante para trasladar mercadería y factura al entregar). | **Decisión del usuario:** hace falta **remito de entrega y factura**; los dos se mandan por link al cliente y, si hace falta, el papel se lleva en la misma vuelta, otro día o en la próxima visita (D14, D15). Queda para confirmar con el contador si alcanza el remito de PuntoX ("no válido como factura") o hace falta un remito "R" con CAI; si hace falta, se suma después. |
