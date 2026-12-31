# 🚐 Especificación Técnica (SDD): Autoventa desde la carga

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-004` |
| **Versión** | `1.1.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 30/12/2026. **Implementada y cerrada el 30/12/2026** |
| **Fecha de actualización** | 2026-12-30 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Carga del preventista, Pedidos B2B, Clientes, Cobros a rendir, Remito de entrega, Caja (factura) |
| **Mapa** | [Portal de Proveedores](../README.md): spec 22, etapa 4, después de la parte 2 de la spec 19 y antes de la 24 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CALLE-9`; comparte `CALLE-1`, `CALLE-4` y `CALLE-5`; usa `STOCK-8` y `STOCK-9` (spec 19), `CALLE-2` y `CAJA-7` (spec 20), `STOCK-3` y `STOCK-7` (spec 9), `CTA-3` y `CTA-7` |
| **Depende de** | [SPEC-CALLE-002](../calle-preventista/spec.md) (parte 2: carga, entrega en el momento, remito de entrega, deshacer), [SPEC-CALLE-003](../calle-reparto-caja/spec.md) (cobros a rendir y `OperacionCalle`), [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (facturar el pedido entregado en la calle), [SPEC-CALLE-001](../preventa-cartera/spec.md) (módulo, permisos y `CarteraCliente`) |
| **Habilita** | La autoventa sin señal, que suma la spec 24 (Q3) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.1.0 | 2026-12-30 | **Decisiones del usuario al aprobar el [plan](plan.md):** la deuda vencida respeta los **días de tolerancia** del perfil comercial, como los pedidos (PQ1); a una tienda con el **vínculo suspendido** se le vende solo al contado (PQ2); **no valen la cantidad mínima ni el múltiplo** de la publicación (PQ3). Se suman las 12 correcciones del plan, que cambian D3, D5 a D7, D10, D11, R4, R7, R8 y §5.2. |
| 1.0.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| — | 2026-12-05 | La primera idea (el camión como sucursal `VEHICULO`, que factura en la calle; `PROV-D21`) se **descartó**: la calle no factura. |
| 1.0.0 | 2026-12-06 | El usuario aprobó Q1 a Q5. **Reescrita a pedido del usuario: la autoventa vuelve**, sin camión como sucursal y sin facturar en la calle. Decisiones del usuario del 06/12/2026: **factura la caja** (en la calle queda el remito de entrega y el cobro a rendir), se vende a **cualquier cliente del comercio y a altas rápidas**, y a un cliente con **deuda vencida o sin crédito, solo al contado**. El resto son propuestas. Falta que el usuario apruebe el texto. |

---

## 1. Objetivo

Que el vendedor de la calle (preventista o repartidor) **venda lo que lleva en el vehículo** a un negocio que no había pedido nada, en el momento, con las mismas reglas de stock, plata y comprobantes del resto del portal:
- elige el cliente o lo da de alta en el momento;
- elige lo que vende **de su carga**, con los precios de la lista del cliente;
- deja el **remito de entrega** y, si cobra, el **recibo a rendir**;
- la venta entra al sistema como un **pedido ya entregado** que la caja factura cuando el cajero está de turno.

**Para quién:**
- El **vendedor de la calle**, que hoy vende "de arriba del camión" y lo anota en un talonario.
- La **administración**, que ve cada venta al instante, factura desde la caja y revisa los clientes nuevos.
- El **cliente**, que recibe el remito por link y después la factura.

**Éxito:** el martes, Pedro reparte la zona Sur con su hoja de carga y, además, lleva 20 cajas de gaseosa en su **carga**.
1. En "Kiosco Sur", que no había pedido, toca **"Vender"**, elige 3 cajas y ve el total: $36.000. Kiosco Sur tiene deuda vencida, así que el teléfono dice **"Solo al contado"**. Cobra los $36.000 en efectivo, deja el remito y el recibo por WhatsApp.
2. En la esquina, un kiosco nuevo le pide 2 cajas. Pedro toca **"Cliente nuevo"**, carga nombre, dirección y teléfono, y le vende al contado. El cliente queda **para revisar** por la administración.
3. Esa tarde, Laura, la cajera de turno, ve las dos ventas en **"Pedidos para facturar"** con la marca "Autoventa", las factura y recibe la rendición de Pedro.

---

## 2. Estado actual del código

Relevado el 06/12/2026, sobre lo que dejan las specs de las que depende (todavía sin implementar):

| # | Qué hay | Dónde |
|---|---|---|
| E1 | La **carga del preventista** (`CargaPreventista`): sale del disponible, no del stock (`ArticuloStock.CantidadEnCalle`), y a la vuelta lo que falta es una baja "Faltante en calle". Solo la tiene un usuario con `calle_preventa`. | [SPEC-CALLE-002](../calle-preventista/spec.md) D16, D17 |
| E2 | **"Entregado en el momento"**: un pedido `PENDIENTE` se entrega de la carga, lo entregado pasa a la reserva del pedido, sale el **remito de entrega** (tipo 12, no es venta) y el cobro a rendir espera la factura. La caja lo factura y pasa directo a `ENTREGADO`. | SPEC-CALLE-002 D9, D14, D18; [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) D14, D15 |
| E3 | El pedido tiene origen `MARKETPLACE`, `INTERNO` o `PREVENTISTA`, y con un motivo (deuda vencida, crédito) queda `EN_REVISION`. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) D7, D10 |
| E4 | El **cobro a rendir**, la rendición (la recibe solo el cajero de turno) y `OperacionCalle`, la clave por envío que evita duplicados. | [SPEC-CALLE-003](../calle-reparto-caja/spec.md) D3, D12, D17 |
| E5 | El cliente es `Persona` + `Persona_Cliente`: nombre, dirección y localidad obligatorios; DNI o CUIT, teléfono y lista de precios opcionales; condición de IVA obligatoria; cuenta corriente con límite. El proveedor le suma `CarteraCliente` (spec 18). | `prisma/schema.prisma`, [SPEC-CALLE-001](../preventa-cartera/spec.md) D6 |
| E6 | `/api/calle/*` muestra solo la cartera del preventista (R1 de la spec 19). | SPEC-CALLE-002 R1 |

---

## 3. Alcance

**Incluye:**
- La opción del comercio **"Se puede vender desde el vehículo (autoventa)"** y el permiso `calle_autoventa`.
- La **carga** de la spec 19 para cualquier usuario con autoventa, también un repartidor.
- **"Vender"** en `/calle`: cliente, artículos de la carga, condición de pago y cobro, en un solo paso.
- El **alta rápida** de un cliente nuevo, que la administración revisa.
- La venta como **pedido `AUTOVENTA` ya entregado**, con remito de entrega y cobro a rendir; la factura la emite la caja.
- **Deshacer** una autoventa sin facturar.
- Lo que el panel de preventa suma.

**No incluye:**
- **Facturar en la calle** (decisión del usuario, 06/12/2026): factura la caja.
- Vender a **consumidor final sin datos**: se vende a clientes del comercio o a un alta rápida.
- Vender **sin señal**: lo suma la spec 24 (Q3).
- Un camión como sucursal con stock propio: la mercadería sigue en el depósito, como "en calle".
- Cambios o devoluciones en el momento: siguen la spec 13 (devolución desde la calle).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Opción del comercio | `PerfilProveedor.Autoventa` (**apagada** por defecto): "Se puede vender desde el vehículo (autoventa)". Necesita el módulo de preventa activo. Apagarla esconde "Vender"; lo ya vendido sigue su curso (se factura y se rinde). | ✅ Aprobada (06/12/2026) |
| D2 | Quién vende | Un usuario con el permiso nuevo **`calle_autoventa`** (`:page`, `:get`, `:set`), visible con el módulo activo. Puede ser preventista, repartidor o los dos. **No** se suma a los perfiles predefinidos: el administrador elige quién vende (Q4). Trabaja en el depósito de pedidos, como toda la calle (`CALLE-8`). | ✅ Aprobada (06/12/2026) |
| D3 | La mercadería | Se vende **solo lo que hay en la carga** del usuario (`CALLE-4`): la `CargaPreventista` de la spec 19, que desde esta spec también se le registra a un usuario con `calle_autoventa` aunque no sea preventista. Un repartidor lleva dos cosas: la **hoja de carga** de la spec 11 (pedidos ya facturados) y su **carga** (mercadería del disponible para vender). Lo vendido cuenta como **entregado de la carga** (`CantidadEntregada`), así que la vuelta (spec 19, D17) lo descuenta de lo esperado. Los artículos que no descuentan stock (`STOCK-11`) se venden sin carga; los combos y los que van por peso no se venden (1.1.0). La carga se registra con "entregar en el momento" o con autoventa prendida, según lo que haga la persona; ninguna de las dos se apaga con cargas abiertas (1.1.0). | ✅ Aprobada (06/12/2026) |
| D4 | A quién | **Decisión del usuario (06/12/2026):** a **cualquier cliente activo del comercio**, no solo a su cartera (la búsqueda de "Vender" es la única excepción a R1 de la spec 19), y a un **alta rápida** (D5). La venta no cambia la cartera del cliente; el preventista del cliente ve la venta en la ficha (Q5). | ✅ Decisión del usuario |
| D5 | Alta rápida | **Decisión del usuario (06/12/2026).** "Cliente nuevo" pide **nombre, dirección y localidad** (obligatorios, como hoy), **teléfono**, **CUIT o DNI** (opcional) y **condición de IVA** (Consumidor Final por defecto; con CUIT, Responsable Inscripto o Monotributo). Se crea sin cuenta corriente y con la lista de precios por defecto del comercio, con `CarteraCliente.AltaDesdeCalleUsuarioId`, la fecha y **`AltaRevisada = false`**.<br>• **Antes de crear** busca parecidos: mismo CUIT o DNI (no deja crear: "Ya existe Kiosco Sur", y ofrece usarlo; si está dado de baja, pide que la oficina lo reactive) y mismo nombre en la misma localidad (avisa y deja seguir).<br>• La administración lo ve en **"Clientes nuevos de la calle"**: completa los datos, asigna la cartera, activa la cuenta corriente si corresponde y lo marca revisado.<br>• **Hasta que se revise, solo al contado** (D7). | ✅ Decisión del usuario · detalle: ✅ Aprobada (06/12/2026) |
| D6 | La venta | **"Vender"** en `/calle`, en una sola pantalla: cliente → artículos de la carga (con los **precios de la lista del cliente** y las **promociones** vigentes, spec 16) → condición y cobro → **"Confirmar venta"**. **Sin monto mínimo** (Q2) ni cantidad mínima o múltiplo (PQ3). En una transacción:<br>• crea el pedido con origen nuevo **`AUTOVENTA`**, el usuario que vendió en `PreventistaUsuarioId` (el campo de la spec 19: quién lo tomó en la calle) y la condición de D7;<br>• lo marca **entregado en el momento** con los mismos pasos de la spec 19 (D9): `CantidadEntregada` por renglón, lo vendido **sale de la carga** y pasa a la **reserva del pedido** (no había reserva en el depósito, así que no se libera nada; `STOCK-8`, `STOCK-9`), `EntregadoEnCalle`, `CargaPreventistaId`;<br>• emite el **remito de entrega** con `crearRemitoEntrega()` (spec 19, D14);<br>• si cobra, emite el **cobro a rendir** vinculado al pedido que **espera su factura** (spec 20, D14; `CALLE-2`).<br>**Nunca queda en revisión** (`CALLE-9`): las reglas de D7 deciden en el momento. Comparte por WhatsApp el remito y el recibo, y admite "El cliente quiere los papeles impresos" (spec 19, D15). El pedido nace con la acción `AUTOVENTA` de la tabla única de estados, que deja el historial (spec 8, D18 y D19; `SIS-5`). | ✅ factura la caja: decisión del usuario · resto: ✅ Aprobada (06/12/2026) |
| D7 | Condición de pago | **Decisión del usuario (06/12/2026): con deuda vencida o sin crédito, solo al contado.** En detalle:<br>• **Cuenta corriente**: solo si el cliente tiene la cuenta corriente activa, el vínculo sin suspender (PQ2), **no tiene deuda vencida** más allá de la tolerancia del perfil (PQ1) y el total **entra en su crédito disponible** (spec 3). Vence según su plazo. Puede cobrar una parte en el momento (cobro a rendir que espera la factura) y el resto queda en la cuenta.<br>• **Contado**: se cobra **el total** en el momento, con cobro a rendir (efectivo, transferencia o cheque). Si cobra menos, no se registra: "Faltan $6.000 para el total". Si cobra de más (por ejemplo, deuda vieja), lo de más es **otro cobro a rendir sin pedido** (`CTA-7`).<br>• Con **deuda vencida**, **sin crédito suficiente**, **sin cuenta corriente** o **alta sin revisar**: solo contado. El teléfono dice por qué: "Tiene $85.000 vencidos: solo al contado".<br>• Si el usuario no puede cobrar (preventista con "Los preventistas pueden cobrar" apagado, spec 20, D7; el repartidor y quien solo tiene autoventa cobran siempre), solo vende a cuenta corriente a quien cumple; a los demás, no puede venderles. | ✅ Decisión del usuario · detalle: ✅ Aprobada (06/12/2026) |
| D8 | Sin caja abierta | La autoventa **no necesita caja**: no factura ni ingresa plata (`CAJA-7`). Se vende aunque nadie haya abierto la caja; la venta espera en "Pedidos para facturar" y la plata, en la rendición, hasta que el cajero de turno abra la caja. La tarea de reservas no la libera (`STOCK-7`). | ✅ Aprobada (06/12/2026) |
| D9 | La factura | La emite la caja desde **Caja › Cobros › Pedidos para facturar** (spec 9, D14), donde la autoventa aparece con la marca **"Autoventa · Pedro"**. Se factura como el pedido entregado en la calle (spec 9, D15): con las cantidades vendidas, que no se cambian; los recibos a rendir se aplican a la factura en la misma transacción; el stock baja una sola vez (`STOCK-3`) y el pedido pasa directo a **`ENTREGADO`**. Un contado cobrado entero queda **pagado**. | ✅ Aprobada (06/12/2026) |
| D10 | Deshacer | Si la venta se cargó por error o el cliente no se quedó con la mercadería, la administración (`preventa:set`) la deshace con "Deshacer entrega" de la carga (spec 19, D19), solo **sin facturar** y con la **carga abierta**. A diferencia del pedido del preventista, **el pedido se cancela** (no había un pedido antes de la venta): lo vendido vuelve a la carga, el tope de la promoción se devuelve, se avisa a la tienda si usa PuntoX, el remito queda anulado y los cobros dejan de esperar (spec 20, D14). Si la plata se le devolvió al cliente, el cajero de turno anula el cobro (spec 20, D16). Facturada, se corrige con NC o devolución. | ✅ Aprobada (06/12/2026) |
| D11 | Panel | El panel de preventa (spec 18) suma, por usuario y día: **ventas por autoventa** (cantidad y monto, contado y cuenta corriente), **clientes nuevos sin revisar** y lo vendido de cada carga. Las autoventas no cuentan como pedidos tomados (1.1.0). Vender a un cliente de la cartera propia deja la visita del día "con pedido". | ✅ Aprobada (06/12/2026) |
| D12 | Nada dos veces | Cada "Confirmar venta" lleva una **clave generada en el teléfono** (`OperacionCalle`, spec 20, D17): un doble toque o un reintento devuelve la venta ya registrada (`CALLE-5`). | ✅ Aprobada (06/12/2026) |
| D13 | Orden | Se implementa **después de la parte 2 de la spec 19** (carga, entrega en el momento y remito) y de la spec 20 (cobros a rendir), y **antes de la 24**. | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum OrigenPedidoB2B {
  MARKETPLACE
  INTERNO
  PREVENTISTA       // SPEC-CALLE-002
  AUTOVENTA         // SPEC-CALLE-004 (D6)
}

model PerfilProveedor {
  // ...campos anteriores
  Autoventa Boolean @default(false)   // D1
}

model CarteraCliente {
  // ...campos de la spec 18
  AltaDesdeCalleUsuarioId BigInt?     // D5: quién lo dio de alta en la calle
  FechaAltaDesdeCalle     DateTime?
  AltaRevisada            Boolean  @default(true)   // false hasta que la administración lo revisa

  @@index([TenantId, AltaRevisada])
}
```

- La autoventa **no crea tablas**: es un `PedidoB2B` con origen `AUTOVENTA`, entregado en el momento con los campos de la spec 19 (`EntregadoEnCalle`, `CargaPreventistaId`, `RemitoComprobanteId`).
- La condición del pedido: `CTA_CTE` (cuenta corriente) o `CONTRA_ENTREGA` (contado, cobrado entero en el momento).
- El alta rápida crea `Persona` + `Persona_Cliente` + `CarteraCliente` en una transacción, con el código de clientes de hoy (sin duplicar validaciones).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/autoventa/clientes` | GET | `calle_autoventa:get` | Busca en **todos** los clientes activos (`?q=`), con lo que necesita la venta: deuda vencida, crédito disponible, condiciones posibles (D4, D7). |
| `/api/calle/autoventa/clientes` | POST | `calle_autoventa:set` | Alta rápida (D5), con `clave`. 409 si el CUIT o DNI ya existe, con el cliente existente; 409 si hay uno parecido, y se sigue con `confirmarParecido: true`. |
| `/api/calle/autoventa` | GET | `calle_autoventa:get` | `?clienteId=&q=`: lo que le queda en la carga y lo que no controla stock, con el precio de ese cliente. `carga: null` si no tiene una abierta. |
| `/api/calle/autoventa` | POST | `calle_autoventa:set` | `{ clienteId, renglones: [{ articuloId, cantidad }], condicion: CONTADO \| CTA_CTE, cobro?, quierePapeles, totalVisto, clave }`. Crea el pedido entregado, el remito y el recibo (D6). `?validar=true` devuelve precios, total, condiciones permitidas y lo que queda en la carga, sin guardar. |
| `/api/portal-proveedor/preventa/cargas` (spec 19) | POST · PATCH | `preventa:set` | La salida acepta también usuarios con `calle_autoventa` (D3); `DESHACER_ENTREGA` sobre una autoventa la cancela (D10). |
| `/api/portal-proveedor/preventa/altas` | GET · PATCH | `preventa:get` / `preventa:set` | Clientes nuevos de la calle (`AltaRevisada = false`); `PATCH { clienteId, accion: REVISADA }` (D5). |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Solo de su carga (`CALLE-4`):** cada renglón se descuenta de la carga abierta del usuario con una actualización condicional en la transacción; si no alcanza, 400 "Te quedan 3 en la carga" y no se registra nada. Sin carga abierta, 400 "No tenés una carga abierta".
2. **R2 — Precios del servidor:** lista del cliente y promociones vigentes; nunca precios del body.
3. **R3 — Condición validada en el servidor (`CALLE-9`):** pedir cuenta corriente para un cliente que no cumple D7 responde 400 con el motivo ("Solo al contado: tiene $85.000 vencidos").
4. **R4 — Contado es el total:** con `CONTADO`, el cobro tiene que cubrir el total; si no, 400. Lo que supera el total es otro cobro a rendir sin pedido (`CTA-7`).
5. **R5 — La calle no factura (`CALLE-1`):** la venta deja pedido, remito y, si cobra, recibo; nunca factura, NC ni movimiento de caja.
6. **R6 — Nunca en revisión:** una autoventa no queda `EN_REVISION`; si no cumple D7, no se registra.
7. **R7 — Una vez (`CALLE-5`):** la misma clave devuelve la misma venta. El alta rápida también lleva clave (1.1.0).
   Si el total cambió desde el que vio el vendedor, 409 y no se registra.
8. **R8 — Alta sin duplicar:** mismo CUIT o DNI en el comercio, 409 con el existente.
9. **R9 — Multi-tenant:** `clienteId` y cada `articuloId` se validan con `src/lib/tenant/pertenencia.ts`; el comercio sale de la sesión.
10. **R10 — Opción y módulo:** con el módulo de preventa o `Autoventa` apagados, las rutas de autoventa responden 403.

### 5.4 Interfaz

- **`/calle`**: con permiso y la opción prendida, la barra de abajo suma **"Vender"**. Sin carga abierta, la pantalla dice: "Pedí tu carga en el depósito para vender".
- **Paso 1, cliente:** búsqueda en todos los clientes; "Cliente nuevo" abre el alta rápida. Cada resultado muestra deuda vencida y "Solo al contado" si corresponde.
- **Paso 2, artículos:** lo que queda en "Mi carga", con precio de la lista del cliente, promociones y total.
- **Paso 3, cobro:** "Contado" o "Cuenta corriente" (desactivada con el motivo), medios y monto. A cuenta corriente puede cobrar una parte. "El cliente quiere los papeles impresos" y "Confirmar venta".
- **Hecho:** "Venta registrada · Remito N.º 52", con "Compartir remito" y "Compartir recibo".
- **Sin respuesta:** la venta enviada queda en el teléfono y solo se puede reintentar igual, también después de cerrar la pantalla (R7).
- **Administración:** en Calle › Cargas, cada carga muestra sus autoventas; en Preventa › Clientes nuevos, **"Clientes nuevos de la calle"**; en Caja › Cobros, la marca "Autoventa · Pedro" en el pedido para facturar.

---

## 6. Criterios de aceptación

```gherkin
Feature: Autoventa desde la carga

  Background:
    Given Distribuidora Norte tiene el módulo de preventa y "Autoventa" prendidos
    And Pedro tiene calle_autoventa y una carga abierta con 20 cajas de gaseosa a $12.000 en la lista general

  Scenario: Venta al contado a un cliente con deuda vencida
    Given Kiosco Sur tiene $85.000 vencidos
    When Pedro le vende 3 cajas
    Then el teléfono ofrece solo "Contado"
    And al cobrar $36.000 en efectivo se crea el pedido AUTOVENTA entregado, el remito de entrega y el recibo a rendir
    And en Casa Central la gaseosa queda con 17 en calle y 3 reservadas para el pedido, y el disponible no cambia

  Scenario: Cuenta corriente a un cliente al día
    Given Almacén Don Pepe tiene la cuenta corriente activa, sin deuda vencida y $200.000 de crédito disponible
    When Pedro le vende 5 cajas a cuenta corriente sin cobrar
    Then se crea el pedido AUTOVENTA con condición CTA_CTE, entregado, con su remito

  Scenario: Cuenta corriente rechazada
    Given Kiosco Sur tiene deuda vencida
    When se envía una autoventa a cuenta corriente para Kiosco Sur
    Then la ruta responde 400 con "Solo al contado: tiene $85.000 vencidos" y no se registra nada

  Scenario: Contado sin cobrar el total
    When Pedro vende 3 cajas al contado y cobra $30.000
    Then la ruta responde 400 con "Faltan $6.000 para el total"

  Scenario: Alta rápida
    When Pedro da de alta "Kiosco La Esquina" con nombre, dirección, localidad y teléfono
    And le vende 2 cajas al contado
    Then el cliente queda con AltaRevisada en false y aparece en "Clientes nuevos de la calle"
    And mientras no se revise, el teléfono ofrece solo "Contado"

  Scenario: Alta con un CUIT que ya existe
    When Pedro da de alta un cliente con el CUIT de Kiosco Sur
    Then la ruta responde 409 con "Ya existe Kiosco Sur" y ofrece usarlo

  Scenario: Sin carga suficiente
    When Pedro intenta vender 25 cajas
    Then la ruta responde 400 con "Te quedan 20 en la carga"

  Scenario: Sin caja abierta
    Given no hay caja abierta en Casa Central
    When Pedro vende 3 cajas al contado a Kiosco Sur
    Then la venta se registra y espera en "Pedidos para facturar"

  Scenario: La caja factura la autoventa
    Given Laura abrió la caja y la autoventa de Kiosco Sur espera con su recibo a rendir de $36.000
    When Laura la factura desde "Pedidos para facturar"
    Then la factura sale con las 3 cajas, el recibo se aplica a ella y queda pagada
    And el pedido pasa a ENTREGADO y el stock de Casa Central baja 3 una sola vez

  Scenario: Deshacer una autoventa sin facturar
    Given la autoventa de Kiosco Sur no está facturada y la carga de Pedro sigue abierta
    When la administración toca "Deshacer entrega"
    Then el pedido queda CANCELADO, las 3 cajas vuelven a la carga y el remito queda anulado

  Scenario: Doble toque
    When "Confirmar venta" llega dos veces con la misma clave
    Then hay una sola venta, un remito y un recibo

  Scenario: Opción apagada
    Given "Autoventa" está apagada
    Then "Vender" no aparece y las rutas de autoventa responden 403

  Scenario: Otro comercio
    When se envía una autoventa con un clienteId de otro comercio
    Then la ruta responde 404 y no se registra nada
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/autoventa.test.ts`) | Condiciones permitidas (D7): deuda vencida, crédito, sin cuenta corriente, alta sin revisar, usuario sin cobro; total y contado (R4); lo de más como cobro sin pedido. |
| Unitario (`src/lib/stock/disponible.test.ts`, se amplía) | La venta pasa de en calle a reservado sin cambiar el disponible; la factura baja stock y reserva; deshacer vuelve a la carga (R1, D10). |
| API (con el patrón de `marcas/route.test.ts`) | Las rutas de §5.2: permisos, opción apagada (R10), multi-tenant (R9), 409 de alta (R8), clave repetida (R7), carga insuficiente (R1). |
| Componente | Los tres pasos de "Vender", "Contado" forzado con su motivo y el alta rápida. |
| E2E | Una fase de calle (después de la de la spec 19): carga, autoventa al contado, alta rápida, factura desde la caja y rendición. Toca stock, pedidos y caja: suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/lib/stock src/app/api/calle src/app/api/portal-proveedor/preventa
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # AUTOVENTA, PerfilProveedor.Autoventa y CarteraCliente (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_autoventa` | §5.1. |
| `src/lib/calle/autoventa.ts` | `registrarAutoventa()` y `condicionesPermitidas()` (D6, D7). Reutiliza la entrega en el momento, el remito y el cobro a rendir de las specs 19 y 20; no los copia. |
| `src/lib/clientes/altaRapida.ts` | Alta rápida con el control de duplicados (D5). |
| `src/app/api/calle/autoventa/route.ts`, `src/app/api/calle/autoventa/clientes/route.ts` | §5.2. |
| `src/app/api/portal-proveedor/preventa/altas/route.ts` | Clientes nuevos de la calle. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts` | Permiso `calle_autoventa` (D2). |
| `src/app/calle/vender/*` | La pantalla "Vender" (§5.4). |
| `docs/modules/`, `docs/API.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La regla de qué condición se permite vive solo en `condicionesPermitidas()`; la pantalla la pide a `?validar=true` y nunca la repite. Textos simples: "Vender", "Solo al contado", "Cliente nuevo", "Te quedan 3 en la carga".

---

## 11. Límites

- **Siempre:** vender solo de la carga; validar condición y precios en el servidor; registrar todo en una transacción; la clave por envío.
- **Preguntar antes:** facturar en la calle; vender a consumidor final sin datos; vender sin carga; sumar el permiso a los perfiles predefinidos.
- **Nunca:** emitir factura, NC o movimiento de caja desde la calle; dejar una autoventa en revisión; dar cuenta corriente a quien no cumple D7; tomar el comercio o los precios del body.

---

## 12. Preguntas resueltas (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | El cliente dado de alta en la calle, ¿queda en la cartera de quien lo dio de alta? | **Sí, si es preventista**; si es repartidor, queda sin cartera. La administración la cambia al revisarlo. |
| Q2 | ¿La autoventa tiene monto mínimo? | **No**: el mínimo es del Marketplace; en el vehículo se vende lo que el cliente quiere. |
| Q3 | ¿Se puede vender sin señal? | **Más adelante, en la spec 24**, con las reglas de la entrega en el momento sin señal: contado siempre; cuenta corriente solo si el paquete del día dice que el cliente está al día; el alta rápida sin señal se crea al sincronizar y queda para revisar. |
| Q4 | ¿El permiso `calle_autoventa` viene en los perfiles "Preventista" y "Repartidor"? | **No**: vender mercadería es más delicado que tomar pedidos; el administrador elige quién vende. |
| Q5 | ¿Se puede vender a un cliente de la cartera de otro preventista? | **Sí** (D4: cualquier cliente del comercio), y el preventista de ese cliente ve la venta en la ficha. |
