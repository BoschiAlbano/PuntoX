# 🚚 Especificación Técnica (SDD): Repartidor y cobros a rendir

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-003` |
| **Versión** | `1.3.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD; el plan y las tareas se escriben al empezar a implementarla) |
| **Fecha de actualización** | 2026-12-05 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Entregas y cargas, Caja (la del local), Cobros de cuenta corriente, Cheques, Gastos, Notas de Crédito |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 20, etapa 4 · incluye la nota del usuario "Cobro de lo entregado" (cobro desde la calle) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §5.6 (repartidor, cobranza y rendición; la "caja de calle" del borrador se reemplaza por los cobros a rendir), §5.7 (panel: cobros y lo sin rendir), §2.6.5 (`/calle/carga`, rendición en caja), §7.2 (perfil Repartidor) |
| **Depende de** | [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (cargas, paradas, cobro al entregar), [SPEC-CALLE-002](../calle-preventista/spec.md) (vista `/calle`); usa [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) (cobro aplicado a una factura) y [SPEC-PROV-010](../devoluciones-cambios/spec.md) (retiros) |
| **Habilita** | El trabajo sin señal (spec 24) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Borrador con una "caja de calle" por usuario. |
| 1.1.0 | 2026-12-05 | **Reescrita a pedido del usuario: sin otra caja.** La caja sigue siendo **una por sucursal**. Lo cobrado en la calle es un **cobro a rendir**: el recibo sale en el momento (la factura queda pagada) y la plata entra en la caja del local cuando la administración **recibe la rendición**. Lo que la calle registra sin plata (factura, NC) usa la caja abierta del depósito. Decisiones D1 a D13 y preguntas Q1 a Q6 nuevas. |
| 1.2.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (factura y NC desde la calle con la caja del depósito; NC del parcial sin permiso de ventas; el preventista cobra salvo que se apague; faltante como salida a nombre del usuario; foto o firma opcional; cambio registrado). La spec 19 pasa a 1.2.0 por D2. Que varios empleados usen la misma caja abierta de la sucursal queda anotado en el ROADMAP como mejora aparte del núcleo de caja. |
| 1.3.0 | 2026-12-05 | **Decisión del usuario: la calle no emite comprobantes fiscales.** La factura del pedido la emite la caja (spec 19, 1.3.0; spec 9, 1.2.0) y la **NC de una entrega parcial** queda **por emitir** en Caja › Cobros, donde la emite quien tiene la caja abierta. La autoventa (spec 22) se descartó. Cambian D2, D5, D13, el modelo, las rutas, R6, la interfaz, §6, §7, §9, §11, Q1 y Q2. |

---

## 1. Objetivo

Que el **repartidor** haga su carga **desde el teléfono**:
- marca cada parada como entregada, parcial, no entregada o retirada;
- **cobra** en la puerta, con recibo, y la factura queda **pagada** al instante.

El **preventista** también puede cobrar deudas en sus visitas.

**Sin abrir otra caja:** lo cobrado queda **"en poder de"** quien lo cobró hasta que vuelve. Ahí la administración **recibe la rendición**, cuenta la plata y todo entra en la **caja del local**, la única de la sucursal. Las diferencias quedan registradas.

Es la nota del usuario del 04/12/2026, llevada a la calle: "el proveedor entrega los pedidos con su factura y los cobra… debe actualizar el sistema: factura pagada y el método de pago".

**Para quién:**
- El **repartidor** y el **preventista**, que hoy vuelven con un papel de cobros y la plata en una bolsa.
- La **administración**, que hoy reconstruye a mano quién cobró qué.
- La **tienda**, que ve su factura pagada en el momento.

**Éxito:**
1. El martes, Pedro (repartidor) ve la carga N.º 15 con 8 paradas. Antes de salir, la cajera le da $20.000 de cambio y lo registra.
2. En "Almacén Don Pepe" marca "Entregado", cobra $124.630 en efectivo y le manda el recibo por WhatsApp. La factura queda **Pagada** y la tienda lo ve enseguida.
3. En "Kiosco Sur" marca 2 cajas rotas; la NC queda para que la emita la caja.
4. Carga $8.000 de nafta.
5. A la tarde toca "Rendir": declara $636.630 en efectivo y un cheque.
6. La cajera cuenta $636.000 y recibe la rendición. Los cobros y la nafta entran en su caja; el faltante de $630 queda a nombre de Pedro.

---

## 2. Estado actual del código

Relevado el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | **La caja es de quien la abre**, y hay **una abierta por sucursal**. Ventas, NC, ND, cobros, gastos y compras buscan la caja abierta **del propio usuario** (`UsuarioAperturaId`); si no la tiene, "No tienes una caja abierta". A otro usuario que entra a Caja le llega el aviso "caja abierta por X". | `api/caja/route.ts`, `api/comprobantes/route.ts:312`, `nota-credito/route.ts:117`, `CtaCteCliente/route.ts:271`, `gastos/route.ts:151`, [docs/modules/caja.md](../../../docs/modules/caja.md) |
| E2 | Con **puesto de caja separado**, los vendedores facturan sin caja (la venta queda pendiente) y la cajera cobra en Caja › Cobros. Es la forma actual de que varios empleados vendan con una sola caja. | `Configuracion.PuestoCajaSeparado`, `api/cobros` |
| E3 | Cada `Movimiento` guarda el usuario que lo hizo (`UsuarioId`), aunque la caja sea de otro. | `prisma/schema.prisma` |
| E4 | El cobro de cuenta corriente (`registrarPagoCuentaCorriente()`) hace todo en un paso: emite el recibo (tipo 7) con sus formas de pago (y el `Cheque`) y lo **ingresa en la caja** (movimiento, totales, `DetalleCaja`). Con la spec 3 (1.2.0) se aplica a una factura. El saldo del cliente se calcula con los recibos, no con la caja. | `services/comprobantes.ts:833`, spec 3 |
| E5 | Con la spec 11: cargas con chofer (empleado), paradas, marcar entregado, parcial (NC y baja), no entregado y cobro; una transacción por parada. Con la spec 13, los retiros. | specs 11 y 13 |
| E6 | Con la spec 18: el perfil "Repartidor" y `calle_reparto`. Con la 19: `/calle`, el pedido del preventista y la entrega en el momento. | specs 18 y 19 |

---

## 3. Alcance

**Incluye:**
- **Cobros a rendir**: el recibo sale en la calle y la plata queda "en poder de" quien cobró, sin caja.
- **Rendición**: el usuario de la calle la entrega y la administración la **recibe** en la caja del local, con la diferencia.
- **Cambio** que la caja le da al repartidor al salir.
- **Gastos a rendir** (nafta, peajes).
- El **repartidor en `/calle`**: sus cargas, la hoja y cada parada (entregas y retiros) con el cobro, más el comprobante de entrega (foto o firma).
- **Cobro en la ficha** del cliente (preventista y repartidor) y recibo por WhatsApp.
- Las **NC de las entregas parciales**: las marca la calle y las emite la caja (D2).
- Lo que el panel de preventa suma: cobrado y sin rendir por persona.

**No incluye:**
- Una caja por usuario: la caja sigue siendo una por sucursal.
- Emitir facturas o NC desde la calle: los comprobantes fiscales los emite la caja (D2).
- Trabajar sin señal (spec 24).
- Topes de efectivo en la calle y comisiones.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Una caja por sucursal | No se crea ningún tipo de caja nuevo. La caja del local sigue siendo de quien la abre y **una por sucursal**, como hoy. | ✅ Confirmada (05/12/2026) |
| D2 | Comprobantes fiscales | La calle **no emite comprobantes fiscales** (decisión del usuario, 05/12/2026). La factura del pedido la emite la caja (spec 9, 1.2.0). En una **entrega parcial**, el repartidor carga cantidades y motivo, y la **NC queda por emitir** (`ParadaReparto.NotaCreditoPendiente`): aparece en **Caja › Cobros** y quien tiene la caja abierta (`ventas:set`) la emite con la función de la spec 11, que también registra la baja. Si cobró en la puerta, cobra lo entregado: la factura queda con pago parcial hasta que se emite la NC. Hasta 1.2.0, la factura y la NC se emitían desde la calle con la caja del depósito. | ✅ Decidida por el usuario (05/12/2026) |
| D3 | Cobro a rendir | El cobro en la calle **emite el recibo en el momento** (tipo 7, con sus formas de pago, cheque incluido) **aplicado a la factura** que corresponda (spec 3, D8). La deuda baja y la factura queda pagada, pero **no entra en ninguna caja**: queda en la **rendición abierta** del usuario. Para eso, `registrarPagoCuentaCorriente()` se separa en dos pasos: **emitir el recibo** e **ingresarlo en la caja**. La oficina sigue usando los dos juntos. | ✅ Confirmada (05/12/2026) |
| D4 | Rendición | `RendicionCalle`, una **abierta** por usuario de la calle. Se crea sola con su primer cobro, gasto o cambio, y junta todo lo suyo hasta que la entrega. Estados:<br>• `ABIERTA`: está en la calle;<br>• `ENTREGADA`: tocó "Rendir" y declaró el efectivo contado;<br>• `RECIBIDA`: la administración la recibió.<br>Al entregar una, la próxima cobranza abre otra. | ✅ Confirmada (05/12/2026) |
| D5 | Marcar una parada | Igual que en la spec 11 (D5 a D8; retiros, spec 13), con el mismo código y **una transacción por parada**:<br>• **Entregado:** con el cobro a rendir (D3).<br>• **Entregado parcial:** cantidades y motivo; la **NC queda por emitir** en la caja (D2).<br>• **No entregado:** con el motivo.<br>• **Retiro:** lo retirado y si vuelve a la venta.<br>La oficina sigue pudiendo marcar lo que falte, y las dos partes ven lo mismo al instante. | ✅ Confirmada (05/12/2026) |
| D6 | Comprobante de entrega | Opcional en cada entrega: una **foto** del remito o la factura firmados, o una **firma en pantalla**. Se guarda en un bucket privado y se ve en el pedido. `PerfilProveedor.PedirComprobanteEntrega` (apagado por defecto) lo hace obligatorio (Q5). | ✅ Confirmada (05/12/2026) |
| D7 | Cobro en la ficha | En la ficha del cliente (spec 19), **"Cobrar"** para clientes de su cartera (preventista) o de sus paradas del día (repartidor). Pide monto, medios y, opcionalmente, la factura a la que se aplica. Es un cobro a rendir (D3). El preventista cobra solo con **"Los preventistas pueden cobrar"** prendido (`PerfilProveedor.PreventistaCobra`, prendido por defecto) (Q3). | ✅ Confirmada (05/12/2026) |
| D8 | Recibo | **"Compartir recibo"** por WhatsApp con el link público del comprobante (SPEC-COMP-002). Si el link todavía no cubre el recibo (tipo 7), esta spec lo suma, con el diseño A4. | ✅ Confirmada (05/12/2026) |
| D9 | Gastos a rendir | **"Registrar gasto"** en `/calle`: concepto (los del comercio), monto, descripción y foto opcional del ticket. Queda en su rendición; se convierte en un **gasto de la caja del local** al recibirla. | ✅ Confirmada (05/12/2026) |
| D10 | Cambio | En Caja, quien tiene la caja abierta puede registrar **"Cambio para Pedro"**: sale de la caja del local y suma a lo que Pedro tiene que devolver en su rendición (Q6). | ✅ Confirmada (05/12/2026) |
| D11 | Rendir | **"Rendir"** en `/calle`:<br>• muestra lo que tiene que entregar, por medio: efectivo (cambio + cobros en efectivo − gastos), los cheques uno por uno y las transferencias (que ya están en el banco: solo se informan);<br>• pide el **efectivo contado**.<br>La rendición pasa a `ENTREGADA`. Avisa si quedan paradas sin marcar, pero deja seguir. | ✅ Confirmada (05/12/2026) |
| D12 | Recibir la rendición | En **Caja › Rendiciones**, quien tiene **la caja del local abierta** (`caja:set`) ve las entregadas y **"Recibir"**. Carga el **efectivo recibido** y marca los cheques recibidos. En una transacción:<br>• cada cobro **entra en su caja** (el segundo paso de D3: movimientos, totales, `DetalleCaja`), con el usuario de la calle;<br>• cada gasto se registra como gasto de su caja;<br>• el cambio vuelve;<br>• la **diferencia** (recibido − esperado) queda en la rendición y, para que el arqueo cuadre, como una salida "Faltante de rendición (Pedro)" o una entrada "Sobrante".<br>La rendición queda `RECIBIDA` (Q4). | ✅ Confirmada (05/12/2026) |
| D13 | Panel y permisos | **Panel** (specs 18 y 19), por persona: cobrado por medio, gastos, **lo que tiene sin rendir** y desde cuándo, diferencias del mes, paradas marcadas.<br>**Permisos:**<br>• `calle_reparto:set` marca paradas, cobra en ellas, registra gastos y rinde;<br>• `calle_preventa:set` cobra en la ficha (si `PreventistaCobra`) y rinde;<br>• la NC del parcial la emite la caja, con `ventas:set` (D2);<br>• recibir rendiciones y dar cambio piden `caja:set`.<br>La migración suma estos permisos a los perfiles predefinidos (spec 18, D3). | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoRendicion {
  ABIERTA
  ENTREGADA
  RECIBIDA
}

/// Lo que un usuario de la calle tiene para entregar (SPEC-CALLE-003 D4)
model RendicionCalle {
  Id                  BigInt          @id @default(autoincrement())
  TenantId            BigInt
  Numero              Int
  UsuarioId           BigInt          // repartidor o preventista
  SucursalId          BigInt          // depósito de pedidos
  Estado              EstadoRendicion @default(ABIERTA)
  CambioRecibido      Decimal         @default(0) @db.Decimal(18, 2)
  EfectivoDeclarado   Decimal?        @db.Decimal(18, 2)
  EfectivoRecibido    Decimal?        @db.Decimal(18, 2)
  Diferencia          Decimal?        @db.Decimal(18, 2) // recibido − esperado
  Observacion         String?         @db.VarChar(500)
  FechaApertura       DateTime        @default(now())
  FechaEntrega        DateTime?
  FechaRecepcion      DateTime?
  UsuarioRecepcionId  BigInt?
  CajaId              BigInt?         // caja del local donde entró

  Gastos GastoCalle[]

  @@unique([TenantId, Numero])
  @@index([TenantId, UsuarioId, Estado])
}

/// Gasto a rendir (D9); al recibir se crea el Gasto de la caja
model GastoCalle {
  Id             BigInt   @id @default(autoincrement())
  TenantId       BigInt
  RendicionId    BigInt
  ConceptoId     BigInt
  Monto          Decimal  @db.Decimal(18, 2)
  Descripcion    String?  @db.VarChar(300)
  FotoPath       String?  @db.VarChar(300)
  Fecha          DateTime @default(now())
  GastoId        BigInt?  // el gasto creado al recibir
}

model Comprobante_CuentaCorriente {
  // ...campos actuales y de la spec 3
  /// Cobro a rendir: el recibo existe y todavía no entró en una caja (D3)
  RendicionCalleId BigInt?
}

model ParadaReparto {        // spec 11
  // ...campos actuales
  ComprobanteEntregaPath String? @db.VarChar(300)  // foto o firma (D6)
  MarcadaDesdeCalle      Boolean @default(false)
  NotaCreditoPendiente   Boolean @default(false)  // parcial con NC por emitir en la caja (D2)
}

model PerfilProveedor {
  // ...campos anteriores
  PedirComprobanteEntrega Boolean @default(false)
  PreventistaCobra        Boolean @default(true)
}
```

- Un cobro a rendir tiene su recibo con sus formas de pago y su `Cheque`, pero todavía **sin** `Movimiento` de caja. Al recibir la rendición se crea el movimiento.
- El cambio (D10) es un movimiento de salida de la caja del local, con referencia a la rendición.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/cargas` | GET | `calle_reparto:get` | Sus cargas, con hoja y paradas. |
| `/api/calle/cargas/[id]` | PATCH | `calle_reparto:set` | `accion: SALIR`. |
| `/api/calle/paradas/[id]` | PATCH | `calle_reparto:set` | Marcar la parada (D5) con renglones, motivo, retiro, cobro a rendir y comprobante de entrega, con el código de la spec 11. |
| `/api/calle/cobros` | POST | `calle_reparto:set` o `calle_preventa:set` | Cobro en la ficha (D7), con `facturaImputadaId` opcional. |
| `/api/calle/gastos` | POST | `calle_reparto:set` o `calle_preventa:set` | D9. |
| `/api/calle/rendicion` | GET · PATCH | `calle_reparto:set` o `calle_preventa:set` | Su rendición abierta con lo esperado; `PATCH { accion: RENDIR, efectivoContado }` (D11). |
| `/api/rendiciones` | GET · PATCH | `caja:get` / `caja:set` | Listado por estado; `PATCH { id, accion: RECIBIR, efectivoRecibido, chequesRecibidos, observacion? }` (D12). |
| `/api/rendiciones/cambio` | POST | `caja:set` | `{ usuarioId, monto }` (D10). |
| `/api/entregas/paradas/[id]/nota-credito` | POST | `ventas:set` | Emitir la NC por emitir de una parada parcial, con la caja abierta (D2). |
| `/api/portal-proveedor/preventa/panel` (spec 18) | GET | `preventa:get` | D13. |

Las de `/api/calle/*` responden 403 con el módulo apagado (spec 18, R1). Todas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Una caja por sucursal, como hoy:** nada de esta spec abre cajas ni cambia la regla del local.
2. **R2 — El recibo en el momento, la plata al rendir:** un cobro a rendir baja la deuda al instante y no suma a ninguna caja hasta que se recibe la rendición.
3. **R3 — Todo se recibe una vez:** cada cobro y cada gasto entran en una sola caja, una sola vez; una rendición se recibe una vez (409 si no).
4. **R4 — El mismo código que la oficina:** las paradas usan las funciones de la spec 11; el ingreso en la caja, el mismo segundo paso de `registrarPagoCuentaCorriente()`.
5. **R5 — Solo lo suyo:** el repartidor solo ve y marca paradas de sus cargas; el cobro en la ficha, solo para clientes de su cartera o de sus paradas del día; cada uno ve solo su rendición.
6. **R6 — La calle no emite comprobantes fiscales:** ni facturas ni NC; los emite la caja (D2). El cobro a rendir **no** necesita caja.
7. **R7 — Nada se pierde:** un cobro a rendir sin recibir sigue en la rendición, y el panel lo muestra hasta que se reciba.
8. **R8 — Arqueo que cuadra:** al recibir, la caja del local suma lo esperado y registra la diferencia como faltante o sobrante; el efectivo contado al cierre de la caja coincide con lo recibido.

### 5.4 Interfaz

**`/calle` (teléfono)**
- **Mis cargas**: la hoja (total por artículo y paradas) y "Salí".
- **Parada**: cliente (Llamar, WhatsApp, Maps), factura y monto a cobrar. Botones Entregado, Parcial, No entregado o Retiro; el bloque Cobro; la foto o firma; "Compartir recibo".
- **Ficha del cliente**: "Cobrar", con la factura opcional.
- **Mi rendición**: lo cobrado por medio, los gastos, el cambio, "Registrar gasto" y **"Rendir"**.

**Oficina**
- **Caja › Rendiciones**: las entregadas, con "Recibir" (efectivo recibido, cheques, observación), y las abiertas, para ver quién tiene plata en la calle.
- **Caja**: el botón "Dar cambio" a un repartidor o preventista.
- **Caja › Cobros**: las **NC por emitir** de las entregas parciales, con "Emitir".
- **Pedido**: el comprobante de entrega y "Marcada por Pedro desde la calle".
- **Cuenta corriente del cliente**: el recibo con la marca "Cobrado por Pedro · a rendir" hasta que se recibe.
- **Panel de preventa**: lo de D13.
- **Perfil**: "Pedir foto o firma al entregar" y "Los preventistas pueden cobrar".

---

## 6. Criterios de aceptación

```gherkin
Feature: Repartidor y cobros a rendir

  Scenario: Cobrar en la puerta sin caja propia
    Given la caja del depósito está abierta por la cajera
    When Pedro marca "Entregado" en "Almacén Don Pepe" y cobra $124.630 en efectivo
    Then se emite el recibo aplicado a la factura y la factura queda "Pagada"
    And el cobro queda en la rendición abierta de Pedro
    And la caja de la cajera todavía no lo suma

  Scenario: Cobrar con el depósito cerrado
    Given el depósito no tiene caja abierta
    When Pedro cobra $50.000
    Then el cobro se registra igual como cobro a rendir

  Scenario: Parcial desde el teléfono
    When Pedro marca 4 de 6 cajas con motivo ROTURA
    Then la parada queda entregada parcial, con la NC por 2 cajas por emitir
    When la cajera la emite desde Caja › Cobros
    Then se emite la NC y se registra la baja

  Scenario: El preventista cobra una deuda
    Given "Los preventistas pueden cobrar" prendido
    When Juan cobra $50.000 a un cliente de su cartera aplicados a la factura de noviembre
    Then la factura de noviembre queda pagada y el cobro queda en la rendición de Juan

  Scenario: Preventista sin permiso para cobrar
    Given "Los preventistas pueden cobrar" apagado
    Then Juan no ve "Cobrar" y la ruta responde 403

  Scenario: Cambio, gasto y rendición con faltante
    Given la cajera le dio a Pedro $20.000 de cambio
    And Pedro cobró $624.630 en efectivo, un cheque de $150.000 y cargó $8.000 de nafta
    When Pedro toca "Rendir" y declara $636.630
    Then la rendición queda ENTREGADA con $636.630 esperados en efectivo y el cheque
    When la cajera la recibe con $636.000 y el cheque
    Then los cobros entran en su caja con Pedro como usuario
    And la nafta queda como gasto de su caja
    And se registra un faltante de $630 a nombre de Pedro
    And la rendición queda RECIBIDA

  Scenario: Recibir dos veces
    Given una rendición RECIBIDA
    When se intenta recibir de nuevo
    Then responde 409 y nada entra dos veces en la caja

  Scenario: Recibir sin caja abierta
    Given la cajera no tiene la caja abierta
    Then no ve "Recibir" y la ruta responde 400 con "Abrí la caja para recibir la rendición"

  Scenario: Comprobante de entrega obligatorio
    Given "Pedir foto o firma al entregar" prendido
    When Pedro marca "Entregado" sin foto ni firma
    Then responde 400 con "Sacá una foto del remito firmado o pedí la firma"

  Scenario: Paradas de otro repartidor
    When Pedro intenta marcar una parada de una carga de Luis
    Then responde 404

  Scenario: Lo sin rendir en el panel
    Given Pedro tiene una rendición ABIERTA desde ayer con $200.000
    Then el panel muestra "Pedro: $200.000 sin rendir desde el 04/12"

  Scenario: Las ventas del día no cambian
    When se recibe una rendición
    Then las ventas y la ganancia de la caja no cambian por los cobros recibidos
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/rendicion.test.ts`) | Lo esperado por medio (cambio, cobros, gastos), la diferencia, los estados (D4, D11, D12), R3. |
| Unitario (`services/comprobantes.test.ts`, se amplía) | `registrarPagoCuentaCorriente()` en dos pasos: emitir el recibo y entrar en la caja; juntos, el mismo resultado que hoy (test de caracterización). |
| Unitario (`src/lib/cuentaCorriente/estado.test.ts`) | Un recibo a rendir baja la deuda igual que uno con caja (R2). |
| API (`calle/cargas`, `paradas`, `cobros`, `gastos`, `rendicion`, `rendiciones/**`, `entregas/paradas/[id]/nota-credito`) | Cada camino de §6; permisos; R5, R6; multi-tenant; los tests de la spec 11 sobre paradas siguen pasando. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Hoja y parada en teléfono (cobro, foto o firma), cobrar en la ficha, gasto, rendir; Caja › Rendiciones y "Dar cambio". |
| E2E | La fase de preventa suma, en viewport de teléfono: el repartidor marca una entrega con cobro y rinde, y la cajera recibe la rendición. Toca la caja: se corre también la fase de Caja. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/lib/caja src/lib/entregas src/lib/services src/lib/cuentaCorriente src/app/api/calle src/app/api/rendiciones
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # rendiciones, gastos a rendir, comprobante de entrega y opciones del perfil (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_cobros_a_rendir` | §5.1, con el bucket privado para comprobantes de entrega. |
| `src/lib/services/comprobantes.ts` | `registrarPagoCuentaCorriente()` en dos pasos (D3). |
| `src/lib/calle/rendicion.ts`, `cobro.ts` (nuevos) | D3, D4, D7, D9 a D12. |
| `src/lib/entregas/parada.ts` (spec 11) | Usado desde la calle (D5), con el comprobante de entrega (D6) y la NC por emitir (D2). |
| `src/app/api/calle/**`, `src/app/api/rendiciones/**` (nuevos) | §5.2. |
| `src/app/calle/cargas`, `paradas/[id]`, `rendicion`, `gasto` (nuevos) y la ficha (spec 19) | Pantallas del teléfono. |
| `src/app/(dashboard)/caja/rendiciones` (nuevo), `CajaActual.tsx` ("Dar cambio") | Oficina. |
| Link público del comprobante (SPEC-COMP-002) | El recibo, si hace falta (D8). |
| `docs/modules/caja.md`, `docs/API.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las paradas, el recibo y el ingreso en la caja usan las mismas funciones que la oficina; lo propio de la calle vive en `src/lib/calle/`. Importes con `Number()`. Pantallas con tamaños para el dedo, como la spec 19. Textos en lenguaje simple ("Cobrado por Pedro · a rendir", "Rendir", "Recibir", "Faltante de $630", "Dar cambio").

---

## 11. Límites

- **Siempre:** la caja sigue siendo una por sucursal (R1); el test de caracterización del cobro en dos pasos; recibir una sola vez (R3); correr la fase E2E de Caja; la suite completa al cerrar.
- **Preguntar antes:** abrir cajas por usuario; emitir comprobantes fiscales desde la calle; topes de efectivo.
- **Nunca:** sumar un cobro a una caja antes de recibir la rendición, ni dos veces (R2, R3); duplicar ventas o ganancias al recibir; mostrar paradas, clientes o rendiciones que no son del usuario (R5).

---

## 12. Preguntas abiertas

### 12.1 Resueltas con el usuario (05/12/2026)

Todas se aprobaron con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | La **factura** y la **NC** de un parcial, ¿se emiten desde la calle? | **No** (decisión del usuario, 05/12/2026, 1.3.0): la calle no emite comprobantes fiscales. La factura la emite la caja desde el pedido (spec 9) y la NC del parcial queda por emitir en Caja › Cobros. En 1.2.0 se emitían desde la calle con la caja del depósito. |
| Q2 | ¿El repartidor puede emitir la **NC del parcial** sin permiso de ventas? | **No** (1.3.0): el repartidor la marca y la caja la emite, con `ventas:set`. |
| Q3 | ¿El **preventista** puede cobrar? | **Sí por defecto**, con un interruptor del comercio para apagarlo. |
| Q4 | Si al recibir la rendición **falta plata**, ¿cómo queda? | Los cobros entran completos en la caja (son la deuda que el cliente ya pagó) y el faltante queda como una **salida "Faltante de rendición (Pedro)"**, a su nombre. Así el arqueo cuadra y la diferencia se ve en el panel. Un sobrante queda como entrada. |
| Q5 | ¿Pedimos **foto o firma** al entregar? | **Opcional**, con un interruptor para hacerla obligatoria. |
| Q6 | ¿Registramos el **cambio** que se lleva el repartidor? | **Sí**, desde la caja ("Dar cambio a Pedro"). Sale de la caja y suma a lo que Pedro tiene que devolver al rendir. |
